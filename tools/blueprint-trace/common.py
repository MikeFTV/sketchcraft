"""Shared helpers: ground truth from a plan (walls as merged centerline runs, openings from the engine reply)."""
import json, subprocess, os, tempfile

CLI = os.environ.get('SKETCHCRAFT_CLI', '/Users/jasonsutter/Documents/Companies/sketchcraft/sketchcraft/.claude/rc-0315-bin/sketchcraft')
T = 0.2  # floorplan_build's default wall_thickness


def ring(room):
    if 'rect' in room:
        x, y, w, d = room['rect']
        return [(x, y), (x + w, y), (x + w, y + d), (x, y + d)]
    return [tuple(p) for p in room['polygon']]


def walls_from_rooms(rooms):
    """Merged centerline runs: list of dict(h=bool, c=coord, lo, hi). Shared edges are one wall."""
    lines = {}
    for r in rooms:
        pts = ring(r)
        for a, b in zip(pts, pts[1:] + pts[:1]):
            if abs(a[1] - b[1]) < 1e-9:
                key = (True, round(a[1], 3)); lo, hi = sorted((a[0], b[0]))
            else:
                key = (False, round(a[0], 3)); lo, hi = sorted((a[1], b[1]))
            lines.setdefault(key, []).append((lo, hi))
    out = []
    for (h, c), iv in lines.items():
        iv.sort()
        merged = []
        for lo, hi in iv:
            if merged and lo <= merged[-1][1] + 1e-6:
                merged[-1][1] = max(merged[-1][1], hi)
            else:
                merged.append([lo, hi])
        out += [dict(h=h, c=c, lo=lo, hi=hi) for lo, hi in merged]
    return out


def run_engine(lines, save=None, opened=None, cwd=None):
    """Run a jsonl script through the release CLI; returns the list of parsed replies."""
    with tempfile.NamedTemporaryFile('w', suffix='.jsonl', delete=False, dir=cwd) as f:
        f.write('\n'.join(json.dumps(l) for l in lines) + '\n')
        path = f.name
    cmd = [CLI, 'run', path] + (['--open', opened] if opened else []) + (['--save', save] if save else []) + ['--keep-going']
    p = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
    os.unlink(path)
    replies = []
    for ln in p.stdout.splitlines():
        if ': ' in ln:
            try:
                replies.append(json.loads(ln.split(': ', 1)[1]))
            except Exception:
                replies.append({'ok': False, 'raw': ln})
    return replies


def truth_for(plan, reply):
    """Ground truth in plan metres: walls (centerline runs), openings (engine-resolved centre + width), stairs."""
    rooms = plan['cmd']['floors'][0]['rooms']
    walls = walls_from_rooms(rooms)
    ops = []
    for o in reply['floors'][0]['openings']:
        x, y = o['at'][0], o['at'][1]
        horiz = any(w['h'] and abs(w['c'] - y) < 1e-3 and w['lo'] - 1e-3 <= x <= w['hi'] + 1e-3 for w in walls)
        ops.append(dict(kind=o['kind'], x=x, y=y, width=o['width'], horiz=horiz, between=o['between']))
    return dict(walls=walls, openings=ops, stairs=plan['stairs'], thickness=T, rooms=rooms)
