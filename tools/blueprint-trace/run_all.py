"""Trace every rendered image, score it, write results.json, results.md and overlays.
usage: run_all.py IMG_DIR OUT_DIR [overlay-plan-ids comma separated]"""
import sys, json, glob, os, math
import numpy as np, cv2
import cvtrace as tr, score as sc

img_dir, out_dir = sys.argv[1], sys.argv[2]
overlay_ids = set((sys.argv[3] if len(sys.argv) > 3 else '').split(','))
os.makedirs(out_dir, exist_ok=True)
rows = []
for tf in sorted(glob.glob(img_dir + '/*.truth.json')):
    pid = os.path.basename(tf).split('.')[0]
    truth = json.load(open(tf))
    for style in ('solid', 'hollow', 'scan', 'engine'):
        mf = f'{img_dir}/{pid}_{style}.json'
        if not os.path.exists(mf): continue
        meta = json.load(open(mf))
        gray = cv2.imread(f'{img_dir}/{pid}_{style}.png', cv2.IMREAD_GRAYSCALE)
        res, M = tr.trace(gray, meta['S'])
        json.dump(res, open(f'{out_dir}/{pid}_{style}.trace.json', 'w'))
        walls, ops, st = sc.to_truth_frame(res, meta)
        row = dict(plan=pid, style=style, layout=None,
                   walls=sc.score_walls(truth, walls), ops=sc.score_openings(truth, ops),
                   stairs=sc.score_stairs(truth, st) if style != 'engine' else None,
                   deskew_true=meta.get('rotation_deg'), deskew_est=res['deskew_deg'])
        rows.append(row)
        if pid in overlay_ids:
            g2, _ = tr.deskew(gray, meta['S'])
            vis = cv2.cvtColor(g2, cv2.COLOR_GRAY2BGR); vis = (vis * 0.55 + 255 * 0.45).astype(np.uint8)
            S, ox, oy = meta['S'], meta['ox'], meta['oy']
            P = lambda x, y: (int(round(ox + S * x)), int(round(oy - S * y)))
            for w in truth['walls']:
                a, b = ((w['lo'], w['c']), (w['hi'], w['c'])) if w['h'] else ((w['c'], w['lo']), (w['c'], w['hi']))
                cv2.line(vis, P(*a), P(*b), (0, 170, 0), 3, cv2.LINE_AA)
            for o in truth['openings']:
                h = o['horiz']; d = o['width'] / 2
                a, b = ((o['x'] - d, o['y'] - 0.14), (o['x'] + d, o['y'] + 0.14)) if h else ((o['x'] - 0.14, o['y'] - d), (o['x'] + 0.14, o['y'] + d))
                cv2.rectangle(vis, P(*a), P(*b), (0, 140, 0), 2, cv2.LINE_AA)
            dx, dy = meta['ox'], meta['oy']
            Q = lambda x, y: (int(round(x * S)), int(round(-y * S)))  # traced px coords
            for w in res['walls']:
                cv2.line(vis, Q(w['x0'], w['y0']), Q(w['x1'], w['y1']), (0, 0, 230), 1, cv2.LINE_AA)
            col = {'door': (230, 120, 0), 'opening': (200, 0, 200), 'window': (230, 200, 0)}
            for o in res['openings']:
                d = o['width'] / 2
                a, b = ((o['x'] - d, o['y'] - 0.1), (o['x'] + d, o['y'] + 0.1)) if o['horiz'] else ((o['x'] - 0.1, o['y'] - d), (o['x'] + 0.1, o['y'] + d))
                cv2.rectangle(vis, Q(*a), Q(*b), col[o['kind']], 2, cv2.LINE_AA)
                cv2.putText(vis, o['kind'][0].upper(), Q(o['x'] + 0.05, o['y'] + 0.25), cv2.FONT_HERSHEY_SIMPLEX, 0.5, col[o['kind']], 1, cv2.LINE_AA)
            for s in res['stairs']:
                x, y, w, h = s['rect']; cv2.rectangle(vis, Q(x, y + h), Q(x + w, y), (0, 0, 230), 2, cv2.LINE_AA)
            cv2.imwrite(f'{out_dir}/overlay_{pid}_{style}.png', vis)
json.dump(rows, open(f'{out_dir}/results.json', 'w'))


def agg(rs, key):
    return rs


def pr(num, den):
    return num / den if den else float('nan')


def summarize(rs):
    w = dict(rec=pr(sum(r['walls']['rec_n'] for r in rs), sum(r['walls']['tl'] for r in rs)), prec=pr(sum(r['walls']['prec_n'] for r in rs), sum(r['walls']['wl'] for r in rs)))
    errs = [e for r in rs for e in r['walls']['err']]; terr = [e for r in rs for e in r['walls']['terr']]
    w['err_cm'] = 100 * np.mean(errs) if errs else float('nan'); w['terr_cm'] = 100 * np.mean(terr) if terr else float('nan')
    out = dict(walls=w)
    for k in ('door', 'window'):
        T = sum(r['ops'][k]['truth'] for r in rs); F = sum(r['ops'][k]['found'] for r in rs); Mm = sum(r['ops'][k]['matched'] for r in rs)
        e = [x for r in rs for x in r['ops'][k]['err']]; we = [x for r in rs for x in r['ops'][k]['werr']]
        out[k] = dict(rec=pr(Mm, T), prec=pr(Mm, F), err_cm=100 * np.mean(e) if e else float('nan'), werr_cm=100 * np.mean(we) if we else float('nan'), T=T, F=F, M=Mm)
    n = sum(r['ops']['swing']['n'] for r in rs); ok = sum(r['ops']['swing']['ok'] for r in rs)
    out['swing'] = pr(ok, n)
    srs = [r for r in rs if r['stairs']]
    if srs:
        T = sum(r['stairs']['truth'] for r in srs); F = sum(r['stairs']['found'] for r in srs); Mm = sum(r['stairs']['matched'] for r in srs)
        out['stairs'] = dict(rec=pr(Mm, T), prec=pr(Mm, F), T=T, F=F)
    return out


f = lambda v: 'n/a' if v != v else f'{100 * v:.0f}%'
lines = ['| style | plans | wall P | wall R | wall pos err | thickness err | door P | door R | door pos err | window P | window R | window pos err | swing seen | stair P | stair R |', '|' + '---|' * 15]
for style in ('solid', 'hollow', 'scan', 'engine', 'ALL'):
    rs = [r for r in rows if style == 'ALL' or r['style'] == style]
    if not rs: continue
    s = summarize(rs)
    st = s.get('stairs')
    lines.append(f"| {style} | {len(rs)} | {f(s['walls']['prec'])} | {f(s['walls']['rec'])} | {s['walls']['err_cm']:.1f} cm | {s['walls']['terr_cm']:.1f} cm | {f(s['door']['prec'])} | {f(s['door']['rec'])} | {s['door']['err_cm']:.1f} cm | {f(s['window']['prec'])} | {f(s['window']['rec'])} | {s['window']['err_cm']:.1f} cm | {f(s['swing'])} | {f(st['prec']) if st else 'n/a'} | {f(st['rec']) if st else 'n/a'} |")
lines += ['', 'Per plan (wall P/R, door P/R, window P/R):', '', '| plan | style | wall P | wall R | door P | door R | window P | window R | stairs (found/true) |', '|' + '---|' * 9]
for r in rows:
    s = summarize([r])
    lines.append(f"| {r['plan']} | {r['style']} | {f(s['walls']['prec'])} | {f(s['walls']['rec'])} | {f(s['door']['prec'])} | {f(s['door']['rec'])} | {f(s['window']['prec'])} | {f(s['window']['rec'])} | {('%d/%d' % (r['stairs']['matched'], r['stairs']['truth'])) if r['stairs'] else 'n/a'} |")
open(f'{out_dir}/results.md', 'w').write('\n'.join(lines) + '\n')
print('\n'.join(lines[:7]))
