"""Close the loop: traced JSON -> rooms (regions between the traced walls) -> floorplan_build -> check.
usage: close_loop.py PLANS_DIR OUT_DIR   (reads OUT_DIR/NN_<style>.trace.json, writes OUT_DIR/loop.json, loop.md)"""
import sys, json, glob, os
import numpy as np, cv2
from common import run_engine

PPM = 100  # raster px per metre


def rooms_from_trace(tr):
    ws = tr['walls']
    if not ws: return None
    t = tr['thickness']
    xs = [v for w in ws for v in (w['x0'], w['x1'])]; ys = [v for w in ws for v in (w['y0'], w['y1'])]
    ox, oy = min(xs) - 1.0, max(ys) + 1.0  # local frame: x right, y up, origin at the plan's lower-left minus 1 m
    oy = min(ys) - 1.0
    W = int((max(xs) - ox + 1.0) * PPM); H = int((max(ys) - oy + 1.0) * PPM)
    P = lambda x, y: (int(round((x - ox) * PPM)), int(round(H - (y - oy) * PPM)))
    mask = np.zeros((H, W), np.uint8)
    for w in ws:
        h = int(round(t * PPM / 2))
        (ax, ay), (bx, by) = P(w['x0'], w['y0']), P(w['x1'], w['y1'])
        cv2.rectangle(mask, (min(ax, bx) - h, min(ay, by) - h), (max(ax, bx) + h, max(ay, by) + h), 255, -1)
    free = (mask == 0).astype(np.uint8)
    n, lab = cv2.connectedComponents(free, connectivity=4)
    ext = lab[0, 0]
    # snap coordinates to the walls' centrelines
    def cluster(vals, tol=0.05):
        vals = sorted(vals); groups = [[vals[0]]]
        for v in vals[1:]:
            if v - groups[-1][-1] <= tol: groups[-1].append(v)
            else: groups.append([v])
        return [round(sum(g) / len(g), 3) for g in groups]
    cx = cluster([w['x0'] for w in ws if not w['h']] + [w['x0'] for w in ws if w['h']] + [w['x1'] for w in ws if w['h']])
    cy = cluster([w['y0'] for w in ws if w['h']] + [w['y0'] for w in ws if not w['h']] + [w['y1'] for w in ws if not w['h']])
    snap = lambda v, c: min(c, key=lambda q: abs(q - v)) if c and min(abs(q - v) for q in c) < 0.15 else v
    rooms = []; labmap = {}
    for i in range(1, n):
        if i == ext: continue
        reg = (lab == i).astype(np.uint8) * 255
        if reg.sum() / 255 < 1.0 * PPM * PPM: continue
        k = int(round(t * PPM / 2)); reg = cv2.dilate(reg, np.ones((2 * k + 1, 2 * k + 1), np.uint8))
        cs, _ = cv2.findContours(reg, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        c = max(cs, key=cv2.contourArea)
        poly = cv2.approxPolyDP(c, 0.04 * PPM, True)[:, 0, :]
        pts = [(snap(ox + p[0] / PPM, cx), snap(oy + (H - p[1]) / PPM, cy)) for p in poly]
        # keep only axis-aligned corners
        clean = []
        for p in pts:
            if not clean or p != clean[-1]: clean.append(p)
        if len(clean) > 1 and clean[0] == clean[-1]: clean.pop()
        # drop in-line points
        out = []
        for j, p in enumerate(clean):
            a, b = clean[j - 1], clean[(j + 1) % len(clean)]
            if (abs(a[0] - p[0]) < 1e-6 and abs(b[0] - p[0]) < 1e-6) or (abs(a[1] - p[1]) < 1e-6 and abs(b[1] - p[1]) < 1e-6): continue
            out.append(p)
        if len(out) < 4: continue
        name = 'R%d' % (len(rooms) + 1)
        xs_, ys_ = [p[0] for p in out], [p[1] for p in out]
        if len(out) == 4: rooms.append(dict(name=name, rect=[round(min(xs_), 3), round(min(ys_), 3), round(max(xs_) - min(xs_), 3), round(max(ys_) - min(ys_), 3)]))
        else: rooms.append(dict(name=name, polygon=[[round(x, 3), round(y, 3)] for x, y in out]))
        labmap[i] = name
    def region_at(x, y):
        px, py = P(x, y)
        if not (0 <= px < W and 0 <= py < H): return 'outside'
        l = lab[py, px]
        if l == ext: return 'outside'
        return labmap.get(l)
    ops = []
    d = t / 2 + 0.2
    for o in tr['openings']:
        if o['horiz']: a, b, n_ = (o['x'], o['y'] + d), (o['x'], o['y'] - d), ('north', 'south')
        else: a, b, n_ = (o['x'] + d, o['y']), (o['x'] - d, o['y']), ('east', 'west')
        ra, rb = region_at(*a), region_at(*b)
        if ra is None or rb is None or ra == rb: continue
        if ra == 'outside': room, other, side = rb, 'outside', n_[0]   # the outside lies on side n_[0]
        elif rb == 'outside': room, other, side = ra, 'outside', n_[1]
        else: room, other, side = ra, rb, None
        kind = o['kind']
        if side is None and kind == 'window': kind = 'opening'
        e = dict(kind=kind, between=[room, other], at=[round(o['x'], 3), round(o['y'], 3)], width=round(min(o['width'], 3.0), 2))
        if side: e['side'] = side
        ops.append(e)
    return dict(rooms=rooms, openings=ops)


def build_and_check(fp):
    """Build the traced plan; if the engine refuses an opening, drop that one and retry (counting the drops)."""
    dropped = 0
    for _ in range(40):
        cmd = dict(cmd='floorplan_build', units='m', floors=[fp])
        r = run_engine([cmd, {'cmd': 'check'}])
        if r and r[0].get('ok'):
            return r[0], (r[1] if len(r) > 1 else {}), dropped
        err = r[0].get('error', '') if r else 'no reply'
        import re
        m = re.search(r'openings\[(\d+)\]', err)
        if m and int(m.group(1)) < len(fp['openings']):
            fp['openings'].pop(int(m.group(1))); dropped += 1; continue
        return dict(ok=False, error=err), {}, dropped
    return dict(ok=False, error='too many drops'), {}, dropped


def main(plans_dir, out_dir):
    rows = []
    for pf in sorted(glob.glob(plans_dir + '/*.json')):
        plan = json.load(open(pf)); pid = plan['id']
        if not os.path.exists(f'{out_dir}/{pid}_solid.trace.json'): continue
        tb, tc, _ = build_and_check(dict(plan['cmd']['floors'][0]))
        truth_rooms = tc.get('rooms', {}).get('count')
        for style in ('solid', 'hollow', 'scan', 'engine'):
            f = f'{out_dir}/{pid}_{style}.trace.json'
            if not os.path.exists(f): continue
            fp = rooms_from_trace(json.load(open(f)))
            if not fp or not fp['rooms']:
                rows.append(dict(plan=pid, style=style, built=False, why='no rooms')); continue
            b, c, dropped = build_and_check(fp)
            rm = c.get('rooms', {}) if b.get('ok') else {}
            rows.append(dict(plan=pid, style=style, built=bool(b.get('ok')), error=b.get('error'), rooms=rm.get('count'), truth_rooms=truth_rooms,
                             all_enclosed=rm.get('all_enclosed'), all_reachable=rm.get('all_reachable'), unreachable=rm.get('unreachable'),
                             dropped=dropped, openings=len(fp['openings']), doors=c.get('counts', {}).get('doors'), windows=c.get('counts', {}).get('windows'),
                             truth_doors=tc.get('counts', {}).get('doors'), truth_windows=tc.get('counts', {}).get('windows')))
    json.dump(rows, open(f'{out_dir}/loop.json', 'w'), indent=1)
    lines = ['| plan | style | built | rooms (traced/true) | all enclosed | all reachable | doors (traced/true) | windows (traced/true) | openings the engine refused |', '|' + '---|' * 9]
    for r in rows:
        if not r['built']: lines.append(f"| {r['plan']} | {r['style']} | NO ({(r.get('error') or r.get('why') or '')[:60]}) | | | | | | |"); continue
        lines.append(f"| {r['plan']} | {r['style']} | yes | {r['rooms']}/{r['truth_rooms']} | {r['all_enclosed']} | {r['all_reachable']} | {r['doors']}/{r['truth_doors']} | {r['windows']}/{r['truth_windows']} | {r['dropped']} |")
    open(f'{out_dir}/loop.md', 'w').write('\n'.join(lines) + '\n')
    ok = [r for r in rows if r['built']]
    print(len(rows), 'traced plans;', len(ok), 'built;', sum(1 for r in ok if r['rooms'] == r['truth_rooms']), 'right room count;', sum(1 for r in ok if r['all_enclosed'] and r['all_reachable']), 'enclosed and all reachable')
    for s in ('solid', 'hollow', 'scan', 'engine'):
        rs = [r for r in ok if r['style'] == s]; allr = [r for r in rows if r['style'] == s]
        print(s, len(allr), 'plans', len(rs), 'built', sum(1 for r in rs if r['rooms'] == r['truth_rooms']), 'room count right', sum(1 for r in rs if r['all_enclosed'] and r['all_reachable']), 'enclosed+reachable')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
