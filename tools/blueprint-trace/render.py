"""Renders each plan as blueprint images: solid, hollow, scan (own SVG-free cv2 renderer from ground truth) and engine
(SketchCraft's own plan sheet via layout_preset + sheet_render). Writes <out>/NN.truth.json, NN_<style>.png, NN_<style>.json (meta)."""
import json, sys, os, re, glob
import numpy as np, cv2
from common import run_engine, truth_for, T

S = 80.0       # px per metre for the cv2 styles
MARGIN = 2.0   # metres of paper round the plan
LW = 2         # thin line width px


def frame(truth):
    xs = [v for w in truth['walls'] for v in ((w['lo'], w['hi']) if w['h'] else (w['c'],))]
    ys = [v for w in truth['walls'] for v in ((w['c'],) if w['h'] else (w['lo'], w['hi']))]
    return min(xs), max(xs), min(ys), max(ys)


def render_symbolic(truth, style, idx):
    x0, x1, y0, y1 = frame(truth)
    W = int((x1 - x0 + 2 * MARGIN) * S); H = int((y1 - y0 + 2 * MARGIN) * S)
    ox = (MARGIN - x0) * S; oy = (MARGIN + y1) * S
    P = lambda x, y: (int(round(ox + S * x)), int(round(oy - S * y)))
    t2 = T / 2
    # wall mask from rectangles
    mask = np.zeros((H, W), np.uint8)
    for w in truth['walls']:
        if w['h']: a, b = P(w['lo'] - t2, w['c'] + t2), P(w['hi'] + t2, w['c'] - t2)
        else: a, b = P(w['c'] - t2, w['hi'] + t2), P(w['c'] + t2, w['lo'] - t2)
        cv2.rectangle(mask, a, (b[0] - 1, b[1] - 1), 255, -1)
    img = np.full((H, W), 255, np.uint8)
    if style == 'solid':
        img[mask > 0] = 20
    else:  # hollow: outline of the union
        edge = mask & ~cv2.erode(mask, np.ones((5, 5), np.uint8), iterations=1)
        edge = cv2.dilate(edge, np.ones((1, 1), np.uint8))
        img[edge > 0] = 20
    rng = np.random.default_rng(idx)
    for k, o in enumerate(truth['openings']):
        h = o['horiz']; wd = o['width']
        if h: a, b = P(o['x'] - wd / 2, o['y'] + t2 + 0.01), P(o['x'] + wd / 2, o['y'] - t2 - 0.01)
        else: a, b = P(o['x'] - t2 - 0.01, o['y'] + wd / 2), P(o['x'] + t2 + 0.01, o['y'] - wd / 2)
        isdoor = o['kind'] in ('door',); isopen = o['kind'] == 'opening'; iswin = o['kind'] == 'window'
        if not iswin or style == 'solid':
            cv2.rectangle(img, a, (b[0] - 1, b[1] - 1), 255, -1)
        # jambs
        def seg(p, q, v=20): cv2.line(img, P(*p), P(*q), v, LW, cv2.LINE_AA)
        if h:
            lo, hi, c = o['x'] - wd / 2, o['x'] + wd / 2, o['y']
            for xx in (lo, hi): seg((xx, c - t2), (xx, c + t2))
            if iswin:
                for yy in ((c - t2, c, c + t2) if style == 'solid' else (c,)): seg((lo, yy), (hi, yy))
        else:
            lo, hi, c = o['y'] - wd / 2, o['y'] + wd / 2, o['x']
            for yy in (lo, hi): seg((c - t2, yy), (c + t2, yy))
            if iswin:
                for xx in ((c - t2, c, c + t2) if style == 'solid' else (c,)): seg((xx, lo), (xx, hi))
        if isdoor and wd <= 1.3:
            # hinge at one jamb, leaf open 90 degrees into one side, arc from the leaf tip to the other jamb
            sgn = 1 if (k + idx) % 2 == 0 else -1; hs = 1 if (k // 2 + idx) % 2 == 0 else -1
            if h: hinge = ((lo if hs > 0 else hi), c); u = (hs, 0); v = (0, sgn)
            else: hinge = (c, (lo if hs > 0 else hi)); u = (0, hs); v = (sgn, 0)
            seg(hinge, (hinge[0] + v[0] * wd, hinge[1] + v[1] * wd))
            pts = [P(hinge[0] + wd * (np.cos(f) * u[0] + np.sin(f) * v[0]), hinge[1] + wd * (np.cos(f) * u[1] + np.sin(f) * v[1])) for f in np.linspace(0, np.pi / 2, 24)]
            cv2.polylines(img, [np.array(pts, np.int32)], False, 20, LW, cv2.LINE_AA)
    # stairs: outline, treads every 0.28 m, arrow
    for st in truth['stairs']:
        x, y, w, d = st['rect']
        cv2.rectangle(img, P(x, y + d), P(x + w, y), 20, 1, cv2.LINE_AA)
        n = int((d if st['dir'] == 'y' else w) / 0.28)
        for i in range(1, n):
            if st['dir'] == 'y': cv2.line(img, P(x, y + i * 0.28), P(x + w, y + i * 0.28), 20, 1, cv2.LINE_AA)
            else: cv2.line(img, P(x + i * 0.28, y), P(x + i * 0.28, y + d), 20, 1, cv2.LINE_AA)
        if st['dir'] == 'y': cv2.arrowedLine(img, P(x + w / 2, y + 0.1), P(x + w / 2, y + d - 0.1), 20, 1, cv2.LINE_AA, tipLength=0.04)
        else: cv2.arrowedLine(img, P(x + 0.1, y + d / 2), P(x + w - 0.1, y + d / 2), 20, 1, cv2.LINE_AA, tipLength=0.04)
    # room labels and a title, as on real plans
    for r in truth['rooms']:
        pts = [(p) for p in (r['polygon'] if 'polygon' in r else [(r['rect'][0], r['rect'][1]), (r['rect'][0] + r['rect'][2], r['rect'][1] + r['rect'][3])])]
        cx = sum(p[0] for p in pts) / len(pts); cy = sum(p[1] for p in pts) / len(pts)
        if 'rect' in r: cx, cy = r['rect'][0] + r['rect'][2] / 2, r['rect'][1] + r['rect'][3] / 2
        txt = r['name'].upper()[:14]
        (tw, th), _ = cv2.getTextSize(txt, cv2.FONT_HERSHEY_SIMPLEX, 0.45, 1)
        px, py = P(cx, cy)
        cv2.putText(img, txt, (px - tw // 2, py + th // 2 - 12), cv2.FONT_HERSHEY_SIMPLEX, 0.45, 60, 1, cv2.LINE_AA)
    cv2.putText(img, 'FLOOR PLAN  1:%d' % int(1000 / S * 6.0 * 0 + 50), (20, H - 14), cv2.FONT_HERSHEY_SIMPLEX, 0.6, 40, 1, cv2.LINE_AA)
    return img, dict(S=S, ox=ox, oy=oy)


def scan_effect(img, meta, idx):
    rng = np.random.default_rng(500 + idx)
    ang = [1.5, -1.0, 1.8, -1.6][idx % 4]
    H, W = img.shape
    M = cv2.getRotationMatrix2D((W / 2, H / 2), ang, 1.0)  # positive = counter-clockwise in image
    out = cv2.warpAffine(img, M, (W, H), flags=cv2.INTER_LINEAR, borderValue=255)
    out = cv2.GaussianBlur(out, (0, 0), 1.1).astype(np.float32)
    out = 235 + (out - 255) * 0.85 + 20 * 0  # greyish paper, slightly lighter ink
    yy, xx = np.mgrid[0:H, 0:W]
    out -= 14 * (((xx / W - 0.5) ** 2 + (yy / H - 0.5) ** 2) * 2) + 8 * (xx / W)  # vignette + shading gradient
    out += rng.normal(0, 7, out.shape)
    # specks
    for _ in range(int(W * H / 40000)):
        cv2.circle(out, (int(rng.integers(0, W)), int(rng.integers(0, H))), int(rng.integers(1, 3)), float(rng.integers(60, 140)), -1)
    out = np.clip(out, 0, 255).astype(np.uint8)
    ok, buf = cv2.imencode('.jpg', out, [cv2.IMWRITE_JPEG_QUALITY, 60])
    out = cv2.imdecode(buf, cv2.IMREAD_GRAYSCALE)
    meta = dict(meta, rotation_deg=ang)
    return out, meta


PNUM = re.compile(r'-?\d+(?:\.\d+)?')


def render_engine(plan, truth, out_png, tmp):
    """SketchCraft's own plan sheet. Returns meta (S, ox, oy in px) or None."""
    cmd = dict(plan['cmd'])
    r1 = run_engine([cmd, {'cmd': 'layout_preset', 'preset': 'permit'}], save=tmp)
    if len(r1) < 2 or not r1[1].get('ok'): return None
    sheet = next(s for s in r1[1]['sheets'] if s['plans'])['sheet']
    PX = 4000
    r2 = run_engine([{'cmd': 'sheet_render', 'sheet': sheet, 'path': out_png, 'px': PX}, {'cmd': 'sheet_ir', 'sheet': sheet, 'limit_kb': 200}, {'cmd': 'sheets_info'}], opened=tmp)
    ir, info = r2[1], r2[2]
    vpi = next(i for sh in info['sheets'] if sh['id'] == sheet for i in sh['items'] if i['kind'] == 'viewport')
    scale = vpi['scale']
    vp = next(i for i in ir['items'] if i.get('k') == 'vp' or 'items' in i)
    boxes = []
    for it in vp['items']:
        if it.get('k') == 'p' and it.get('f', {}).get('eo') is True:
            n = [float(v) for v in PNUM.findall(it['d'])]
            boxes.append((min(n[0::2]), min(n[1::2]), max(n[0::2]), max(n[1::2])))
    left = min(b[0] for b in boxes); top = min(b[1] for b in boxes)
    pxmm = PX / ir['w']
    Sx = pxmm * 1000.0 / scale
    x0, x1, y0, y1 = frame(truth)
    # a person would crop the sheet to the drawing: do that (frame, title block and notes are not part of the plan)
    rx, ry, rw, rh = [v * pxmm for v in vpi['rect_mm']]
    rx, ry = int(rx) + 4, int(ry) + 4
    im = cv2.imread(out_png, cv2.IMREAD_GRAYSCALE)
    cv2.imwrite(out_png, im[ry:int(ry + rh) - 8, rx:int(rx + rw) - 8])
    return dict(S=Sx, ox=left * pxmm - Sx * (x0 - T / 2) - rx, oy=top * pxmm + Sx * (y1 + T / 2) - ry, sheet_scale=scale, cropped=True)


def main(plans_dir, out_dir, styles=('solid', 'hollow', 'scan', 'engine')):
    os.makedirs(out_dir, exist_ok=True)
    for pf in sorted(glob.glob(plans_dir + '/*.json')):
        plan = json.load(open(pf)); pid = plan['id']; idx = int(pid)
        reply = run_engine([plan['cmd']])[0]
        if not reply.get('ok'): print(pid, 'BUILD FAILED', reply); continue
        truth = truth_for(plan, reply)
        json.dump(truth, open(f'{out_dir}/{pid}.truth.json', 'w'))
        for st in styles:
            png = f'{out_dir}/{pid}_{st}.png'
            if st == 'engine':
                meta = render_engine(plan, truth, png, f'{out_dir}/_tmp.sketchcraft')
                if not meta: print(pid, 'engine style failed'); continue
            else:
                base = 'solid' if st == 'scan' and idx % 2 == 0 else 'hollow' if st == 'scan' else st
                img, meta = render_symbolic(truth, base, idx)
                if st == 'scan':
                    img, meta = scan_effect(img, meta, idx); meta['base'] = base
                cv2.imwrite(png, img)
            meta['style'] = st
            json.dump(meta, open(f'{out_dir}/{pid}_{st}.json', 'w'))
        print(pid, 'ok', len(truth['walls']), 'walls', len(truth['openings']), 'openings')
    if os.path.exists(f'{out_dir}/_tmp.sketchcraft'): os.unlink(f'{out_dir}/_tmp.sketchcraft')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], tuple(sys.argv[3].split(',')) if len(sys.argv) > 3 else ('solid', 'hollow', 'scan', 'engine'))
