"""Plain-CV blueprint tracer (OpenCV + numpy, no ML). Input: a plan image and its scale (px per metre).
Output: JSON in metres, y up, origin at the image's top-left corner: walls (axis-aligned centrelines with thickness),
openings (door / window / opening with centre and width) and stairs.

Pipeline: threshold -> deskew (Hough, dominant angle) -> drop small blobs (text) -> find stairs (repeated parallel
short lines) and erase them -> 1-D closing (fills hollow double-line walls) -> opening by a thin-line kernel (kills arcs,
leaves, window lines) -> long horizontal / vertical runs = wall bands -> centreline + thickness per band ->
gaps along a wall's centreline = openings (door if a swing arc is next to it, window if there is ink inside it)
-> hollow-style windows = ink along the centreline of a hollow wall.
"""
import sys, json, math
import numpy as np, cv2


def K(w, h):
    return np.ones((max(1, int(h)), max(1, int(w))), np.uint8)


def deskew(gray, S):
    b = (gray < 128).astype(np.uint8) * 255
    lines = cv2.HoughLinesP(b, 1, np.pi / 720, threshold=int(0.5 * S), minLineLength=int(1.2 * S), maxLineGap=int(0.1 * S))
    if lines is None:
        return gray, 0.0
    devs = []
    for x1, y1, x2, y2 in lines.reshape(-1, 4):
        a = math.degrees(math.atan2(y2 - y1, x2 - x1))
        d = (a + 45) % 90 - 45
        if abs(d) < 6:
            devs.append((d, math.hypot(x2 - x1, y2 - y1)))
    if not devs:
        return gray, 0.0
    ds = np.array([d for d, _ in devs]); ws = np.array([w for _, w in devs])
    order = np.argsort(ds); cw = np.cumsum(ws[order]); delta = float(ds[order][np.searchsorted(cw, cw[-1] / 2)])
    if abs(delta) < 0.15:
        return gray, 0.0
    h, w = gray.shape
    M = cv2.getRotationMatrix2D((w / 2, h / 2), delta, 1.0)
    return cv2.warpAffine(gray, M, (w, h), flags=cv2.INTER_LINEAR, borderValue=255), delta


def drop_small(b, S):
    n, lab, st, _ = cv2.connectedComponentsWithStats(b, connectivity=8)
    w, h = st[:, cv2.CC_STAT_WIDTH], st[:, cv2.CC_STAT_HEIGHT]
    # letters, and whole words / labels that blur into one blob (a line of text is short and low); a wall network is never this small
    small = ((w < 0.5 * S) & (h < 0.5 * S)) | ((h < 0.4 * S) & (w < 2.5 * S) & (st[:, cv2.CC_STAT_AREA] < 0.3 * w * h))
    small[0] = False
    out = b.copy(); out[small[lab]] = 0
    return out


def find_stairs(b, S):
    """Repeated parallel short lines: pieces of thin horizontal (or vertical) lines 0.6-1.4 m long at a regular 0.2-0.4 m pitch."""
    thin = (b > 0) & ~(cv2.morphologyEx(b, cv2.MORPH_OPEN, K(max(0.1 * S, 5), max(0.1 * S, 5))) > 0)
    out = []
    for ori in ('h', 'v'):
        t = thin.astype(np.uint8) * 255
        if ori == 'v': t = t.T.copy()
        run = cv2.morphologyEx(t, cv2.MORPH_OPEN, K(0.55 * S, 1))
        cross = cv2.morphologyEx(t, cv2.MORPH_OPEN, K(1, 0.55 * S))
        run[cv2.dilate(cross, K(3, 3)) > 0] = 0
        n, lab, st, _ = cv2.connectedComponentsWithStats(run, connectivity=8)
        raw = sorted((int(st[i, 1]), int(st[i, 0]), int(st[i, 2]), int(st[i, 3])) for i in range(1, n) if st[i, 3] <= 4 and st[i, 2] >= 0.15 * S)
        merged = []  # pieces on one row split by a centre arrow / crossing line are joined
        for y, x, w, h in raw:
            for m in merged:
                if abs(m[1] - y) <= 1 and 0 <= x - (m[0] + m[2]) <= 6:
                    m[2] = x + w - m[0]; break
            else:
                merged.append([x, y, w, h])
        pieces = [tuple(m) for m in sorted(merged, key=lambda m: m[0]) if 0.6 * S <= m[2] <= 1.5 * S]
        used = set()
        for i, p in enumerate(pieces):
            if i in used: continue
            grp = [j for j, q in enumerate(pieces) if abs(q[0] - p[0]) <= 4 and abs(q[2] - p[2]) <= 5]
            ys = sorted(pieces[j][1] for j in grp)
            if len(ys) < 5: continue
            # a regular run: take the longest chain with pitch 0.2-0.4 m
            best = []; cur = [ys[0]]
            for y in ys[1:]:
                if 0.2 * S <= y - cur[-1] <= 0.4 * S: cur.append(y)
                else:
                    if len(cur) > len(best): best = cur
                    cur = [y]
            if len(cur) > len(best): best = cur
            if len(best) < 5: continue
            if np.std(np.diff(best)) > 0.04 * S: continue
            used.update(grp)
            x0, x1 = p[0], p[0] + p[2]; y0, y1 = best[0], best[-1]
            rect = (x0, y0, x1, y1 + 1) if ori == 'h' else (y0, x0, y1 + 1, x1)
            out.append(dict(rect_px=[int(v) for v in rect], dir='y' if ori == 'h' else 'x'))
    return out


def axis_pass(M, lbA, lbB, ccA, ccB, S):
    """Walls along the x axis of M (call with transposed arrays for the other axis).
    ccA/ccB: label -> (centre coordinate across the wall) for A runs and B (perpendicular) runs.
    Returns walls [(x0, x1, yc, t)] and openings [(xa, xb, yc)] in this frame (pixels)."""
    walls = {}
    for lab, (yc, t, x0, x1) in ccA.items():
        walls[lab] = dict(yc=yc, t=t, x0=float(x0), x1=float(x1), s0=None, s1=None, link=[])
    spans = []
    tol_row = int(0.08 * S)
    for lab, w in walls.items():
        yc = int(round(w['yc'])); tp = int(round(w['t']))
        for side in (0, 1):
            e = int(w['x0'] if side == 0 else w['x1'] - 1)
            sgn = -1 if side == 0 else 1
            # perpendicular wall touching this end?
            xs = range(e - tp, e + 3) if side == 0 else range(e - 2, e + tp + 1)
            v = lbB[max(0, yc - tp // 2):yc + tp // 2 + 1, max(0, xs.start):xs.stop]
            v = v[v > 0]
            if v.size:
                lv = np.bincount(v).argmax()
                w['s%d' % side] = ccB[lv][0]  # snap to the perpendicular wall's centreline
                continue
            # free end: scan along the centreline for the next dark pixel within 3 m
            band = M[max(0, yc - 1):yc + 2]
            x = e + sgn; found = None
            for _ in range(int(3.0 * S)):
                if x < 0 or x >= M.shape[1]: break
                if band[:, x].any(): found = x; break
                x += sgn
            if found is None:
                w['s%d' % side] = float(e + (1 if side == 1 else 0)); continue
            gap = abs(found - e)
            if gap < 0.4 * S:
                w['s%d' % side] = float(e); continue
            # what is there: another collinear run, or a perpendicular wall
            ahead = [found + sgn * k for k in range(0, int(0.12 * S)) if 0 <= found + sgn * k < M.shape[1]]
            la = next((lbA[yc, x] for x in ahead if lbA[yc, x] > 0), 0); lb = next((lbB[yc, x] for x in ahead if lbB[yc, x] > 0), 0)
            if la > 0 and la != lab and abs(ccA[la][0] - yc) <= tol_row:
                w['link'].append(la)
                a, b = sorted((e, found)); spans.append((a + (1 if side == 1 else 0) - (0 if side == 1 else 0), b, yc))
                w['s%d' % side] = float(e)
            elif lb > 0:
                w['s%d' % side] = ccB[lb][0]
                a, b = sorted((e + (1 if side == 1 else 0), found + (0 if side == 1 else 1)))
                spans.append((a, b, yc))
            else:
                w['s%d' % side] = float(e)
    # union linked runs
    parent = {l: l for l in walls}
    def f(a):
        while parent[a] != a: parent[a] = parent[parent[a]]; a = parent[a]
        return a
    for l, w in walls.items():
        for o in w['link']: parent[f(l)] = f(o)
    groups = {}
    for l in walls: groups.setdefault(f(l), []).append(l)
    out = []
    for g in groups.values():
        ws = [walls[l] for l in g]
        left = min(ws, key=lambda w: w['x0']); right = max(ws, key=lambda w: w['x1'])
        x0 = left['s0']; x1 = right['s1']
        yc = float(np.mean([w['yc'] for w in ws])); t = float(np.median([w['t'] for w in ws]))
        out.append((x0, x1, yc, t))
    # dedupe spans
    seen = []; sp = []
    for a, b, y in spans:
        if any(abs(a - a2) < 4 and abs(b - b2) < 4 and abs(y - y2) < 6 for a2, b2, y2 in seen): continue
        seen.append((a, b, y)); sp.append((a, b, y))
    return out, sp


def components(M, S, horizontal=True):
    """Wall bands along x: long horizontal runs of M. Returns label image and {label: (yc, thickness, x0, x1)}.
    Short stubs (0.25-0.45 m, e.g. beside a narrow stair opening) count only if as thick as the long walls."""
    R = cv2.morphologyEx(M, cv2.MORPH_OPEN, K(0.27 * S, 1))
    n, lab, st, _ = cv2.connectedComponentsWithStats(R, connectivity=8)
    raw = {}
    for i in range(1, n):
        x, y, w, h = st[i, :4]
        if w < 0.25 * S: continue
        sub = (lab[y:y + h, x:x + w] == i)
        cnt = sub.sum(0); nz = cnt[cnt > 0]
        t = float(np.median(nz))
        if t > 0.6 * S or t < 0.04 * S: continue
        cols = np.where((cnt > 0) & (cnt <= 1.25 * t))[0]
        ys = np.nonzero(sub[:, cols])[0]
        raw[i] = (float(ys.mean()) + y, t, x, x + w)
    longs = [v[1] for v in raw.values() if v[3] - v[2] >= 0.9 * S]
    tref = float(np.median(longs)) if longs else 0.2 * S
    cc = {i: v for i, v in raw.items() if (v[3] - v[2] >= 0.45 * S or abs(v[1] - tref) <= 0.25 * tref) and (len(longs) < 3 or v[1] >= 0.45 * tref)}
    keep = np.zeros_like(lab)
    for i in cc: keep[lab == i] = i
    return keep, cc


def trace(gray, S):
    gray, delta = deskew(gray, S)
    _, bw = cv2.threshold(cv2.GaussianBlur(gray, (3, 3), 0), 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    b = drop_small(bw, S)
    stairs = find_stairs(b, S)
    for st in stairs:
        x0, y0, x1, y1 = st['rect_px']
        b[max(0, y0 - 2):y1 + 2, max(0, x0 - 2):x1 + 2] = 0
    solid = cv2.morphologyEx(b, cv2.MORPH_OPEN, K(max(0.1 * S, 5), max(0.1 * S, 5)))
    hollow = solid.sum() < 0.5 * b.sum()  # walls are drawn as double lines: fill them (1-D closing)
    if hollow:
        g = int(0.40 * S)
        b2 = b | cv2.morphologyEx(b, cv2.MORPH_CLOSE, K(g, 1)) | cv2.morphologyEx(b, cv2.MORPH_CLOSE, K(1, g))
        M = cv2.morphologyEx(b2, cv2.MORPH_OPEN, K(max(0.1 * S, 5), max(0.1 * S, 5)))
    else:
        M = solid
    lbH, ccH = components(M, S)
    lbV_t, ccV_t = components(M.T.copy(), S)
    lbV = lbV_t.T.copy()
    ccV = ccV_t  # in the transposed frame: label -> (xc, t, y0, y1)
    # horizontal frame: A = H runs, B = V runs (their 'centre across' is x)
    wh, sph = axis_pass(M, lbH, lbV, ccH, {k: (v[0],) for k, v in ccV.items()}, S)
    wv, spv = axis_pass(M.T.copy(), lbV_t, lbH.T.copy(), ccV, {k: (v[0],) for k, v in ccH.items()}, S)
    walls = [dict(x0=a / S, y0=-c / S, x1=b / S, y1=-c / S, t=t / S, h=True) for a, b, c, t in wh]
    walls += [dict(x0=c / S, y0=-a / S, x1=c / S, y1=-b / S, t=t / S, h=False) for a, b, c, t in wv]
    t_med = float(np.median([w['t'] for w in walls])) if walls else 0.2
    ink = ((b > 0) & ~(cv2.dilate(M, K(5, 5)) > 0)).astype(np.uint8)
    inkraw = (b > 0)
    lite = gray < 190
    ops = []
    def classify(a, bb, c, horiz):
        # a..bb along the wall, c across (pixels); frame: horiz -> x along, y across
        wd = (bb - a) / S; mid = (a + bb) / 2
        tp = int(0.2 * S)
        # ink inside the gap (window glass lines), away from the jambs
        ia, ib = int(a + 3), int(bb - 3)
        win = 0.0
        for off in range(-tp // 2 - 2, tp // 2 + 3):
            row = lite[int(c) + off, ia:ib] if horiz else lite[ia:ib, int(c) + off]
            if row.size: win = max(win, row.mean())
        # swing arc: ink beside the gap, outside the wall mask
        r = int(wd * S) + 4
        best = 0
        for sgn in (-1, 1):
            if horiz:
                y0, y1 = (int(c) + tp // 2 + 2, int(c) + tp // 2 + 2 + r) if sgn > 0 else (int(c) - tp // 2 - 2 - r, int(c) - tp // 2 - 2)
                reg = ink[max(0, y0):y1, int(a) - 3:int(bb) + 3]
            else:
                x0, x1 = (int(c) + tp // 2 + 2, int(c) + tp // 2 + 2 + r) if sgn > 0 else (int(c) - tp // 2 - 2 - r, int(c) - tp // 2 - 2)
                reg = ink[int(a) - 3:int(bb) + 3, max(0, x0):x1]
            best = max(best, int(reg.sum()))
        arc = best >= 1.2 * wd * S
        kind = 'window' if win >= 0.6 else ('door' if arc else 'opening')
        return kind, wd
    for a, bb, y in sph:
        kind, wd = classify(a, bb, y, True)
        ops.append(dict(kind=kind, x=(a + bb) / 2 / S, y=-y / S, width=wd, horiz=True))
    for a, bb, x in spv:
        kind, wd = classify(a, bb, x, False)
        ops.append(dict(kind=kind, x=x / S, y=-(a + bb) / 2 / S, width=wd, horiz=False))
    # hollow-style windows: ink along the centreline of a wall whose centreline is otherwise empty
    for w in walls:
        horiz = w['h']
        if horiz: c = int(round(-w['y0'] * S)); lo, hi = sorted((int(w['x0'] * S), int(w['x1'] * S)))
        else: c = int(round(w['x0'] * S)); lo, hi = sorted((int(-w['y0'] * S), int(-w['y1'] * S)))
        lo2, hi2 = lo + int(0.15 * S), hi - int(0.15 * S)
        if hi2 - lo2 < 0.5 * S: continue
        prof = (inkraw[c - 1:c + 2, lo2:hi2].any(0) if horiz else inkraw[lo2:hi2, c - 1:c + 2].any(1))
        if prof.mean() > 0.5: continue  # solid wall (its centreline is dark): no hollow windows to find
        # runs
        d = np.diff(np.concatenate([[0], prof.astype(int), [0]]))
        for s, e in zip(np.where(d == 1)[0], np.where(d == -1)[0]):
            if e - s >= 0.4 * S:
                a, bb = lo2 + s, lo2 + e
                ops.append(dict(kind='window', x=(a + bb) / 2 / S if horiz else c / S, y=-c / S if horiz else -(a + bb) / 2 / S, width=(bb - a) / S, horiz=horiz))
    st_out = []
    for st in stairs:
        x0, y0, x1, y1 = st['rect_px']
        st_out.append(dict(rect=[x0 / S, -y1 / S, (x1 - x0) / S, (y1 - y0) / S], dir=st['dir']))
    return dict(scale=S, hollow=bool(hollow), deskew_deg=delta, thickness=t_med, walls=walls, openings=ops, stairs=st_out), M


if __name__ == '__main__':
    img = cv2.imread(sys.argv[1], cv2.IMREAD_GRAYSCALE)
    res, M = trace(img, float(sys.argv[2]))
    json.dump(res, open(sys.argv[3], 'w'), indent=1)
    print(len(res['walls']), 'walls', len(res['openings']), 'openings', len(res['stairs']), 'stairs')
