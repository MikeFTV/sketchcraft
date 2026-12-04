"""Scoring: traced result vs ground truth, in plan metres. Tracer coordinates are px/S with y up from the image's top-left;
the truth sits at px = ox + S x, py = oy - S y, so truth = traced - (ox/S, -oy/S)."""
import numpy as np, math

WALL_TOL = 0.10   # m: a sampled point of one wall is 'covered' if within this of the other's centreline run
OPEN_TOL = 0.20   # m: opening centres closer than this (and same orientation) match
STAIR_TOL = 0.50


def to_truth_frame(res, meta):
    dx, dy = meta['ox'] / res['scale'], -meta['oy'] / res['scale']
    walls = [dict(x0=w['x0'] - dx, y0=w['y0'] - dy, x1=w['x1'] - dx, y1=w['y1'] - dy, t=w['t']) for w in res['walls']]
    ops = [dict(o, x=o['x'] - dx, y=o['y'] - dy) for o in res['openings']]
    st = [dict(s, rect=[s['rect'][0] - dx, s['rect'][1] - dy, s['rect'][2], s['rect'][3]]) for s in res['stairs']]
    return walls, ops, st


def seg_pts(x0, y0, x1, y1, step=0.05):
    n = max(2, int(math.hypot(x1 - x0, y1 - y0) / step) + 1)
    return np.stack([np.linspace(x0, x1, n), np.linspace(y0, y1, n)], 1)


def dist_to_segs(pts, segs):
    """min distance from each point to any of segs [(x0,y0,x1,y1)]"""
    best = np.full(len(pts), 1e9)
    for x0, y0, x1, y1 in segs:
        a = np.array([x0, y0]); d = np.array([x1 - x0, y1 - y0]); L2 = float(d @ d)
        t = np.clip(((pts - a) @ d) / L2, 0, 1) if L2 > 0 else np.zeros(len(pts))
        best = np.minimum(best, np.linalg.norm(pts - (a + np.outer(t, d)), axis=1))
    return best


def score_walls(truth, walls):
    ts = [(w['lo'], w['c'], w['hi'], w['c']) if w['h'] else (w['c'], w['lo'], w['c'], w['hi']) for w in truth['walls']]
    ws = [(w['x0'], w['y0'], w['x1'], w['y1']) for w in walls]
    tl = sum(math.hypot(a[2] - a[0], a[3] - a[1]) for a in ts); wl = sum(math.hypot(a[2] - a[0], a[3] - a[1]) for a in ws)
    rec_n = rec_d = 0.0; prec_n = prec_d = 0.0; errs = []
    for s in ts:
        p = seg_pts(*s); d = dist_to_segs(p, ws) if ws else np.full(len(p), 9)
        L = math.hypot(s[2] - s[0], s[3] - s[1]); rec_n += L * (d <= WALL_TOL).mean(); rec_d += L
    for s in ws:
        p = seg_pts(*s); d = dist_to_segs(p, ts)
        L = math.hypot(s[2] - s[0], s[3] - s[1]); prec_n += L * (d <= WALL_TOL).mean(); prec_d += L
        errs += list(d[d <= WALL_TOL])
    terr = []
    for w in walls:  # thickness error of traced walls that lie on a truth wall
        p = seg_pts(w['x0'], w['y0'], w['x1'], w['y1'])
        if dist_to_segs(p, ts).mean() <= WALL_TOL: terr.append(abs(w['t'] - truth['thickness']))
    return dict(tl=rec_d, wl=prec_d, rec_n=rec_n, prec_n=prec_n, err=errs, terr=terr)


def match(truth_items, found_items):
    """greedy nearest matching by centre distance, same orientation; returns (matches, d, width errs)"""
    pairs = []
    for i, t in enumerate(truth_items):
        for j, f in enumerate(found_items):
            if t['horiz'] != f['horiz']: continue
            d = math.hypot(t['x'] - f['x'], t['y'] - f['y'])
            if d <= OPEN_TOL: pairs.append((d, i, j))
    pairs.sort(); ui = set(); uj = set(); out = []
    for d, i, j in pairs:
        if i in ui or j in uj: continue
        ui.add(i); uj.add(j); out.append((i, j, d))
    return out


def score_openings(truth, ops):
    res = {}
    groups = {'door': (lambda k: k in ('door', 'opening')), 'window': (lambda k: k == 'window')}
    for name, sel in groups.items():
        T = [o for o in truth['openings'] if sel(o['kind'])]; F = [o for o in ops if sel(o['kind'])]
        m = match(T, F)
        res[name] = dict(truth=len(T), found=len(F), matched=len(m), err=[d for _, _, d in m], werr=[abs(T[i]['width'] - F[j]['width']) for i, j, _ in m])
    # door vs opening label (does the tracer see a swing?) on matched door-or-opening items
    T = [o for o in truth['openings'] if o['kind'] in ('door', 'opening')]; F = [o for o in ops if o['kind'] in ('door', 'opening')]
    m = match(T, F)
    res['swing'] = dict(n=len(m), ok=sum(1 for i, j, _ in m if (T[i]['kind'] == 'door' and T[i]['width'] <= 1.3) == (F[j]['kind'] == 'door')))
    return res


def score_stairs(truth, stairs):
    T = [s['rect'] for s in truth['stairs']]
    cen = lambda r: (r[0] + r[2] / 2, r[1] + r[3] / 2)
    used = set(); ok = 0; errs = []
    for t in T:
        best = None
        for j, s in enumerate(stairs):
            if j in used: continue
            d = math.hypot(cen(t)[0] - cen(s['rect'])[0], cen(t)[1] - cen(s['rect'])[1])
            if d <= STAIR_TOL and (best is None or d < best[0]): best = (d, j)
        if best: used.add(best[1]); ok += 1; errs.append(best[0])
    return dict(truth=len(T), found=len(stairs), matched=ok, err=errs)
