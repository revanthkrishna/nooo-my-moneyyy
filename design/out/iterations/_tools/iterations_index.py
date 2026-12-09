import os, sys, subprocess, html, datetime
root = sys.argv[1]; repo = sys.argv[2]
IMG = ('.png', '.jpg', '.jpeg', '.webp', '.gif')
days = sorted(d for d in os.listdir(root) if os.path.isdir(os.path.join(root, d)) and d[:1].isdigit())
parts = []
total = 0
for day in days:
    files = []
    for dp, _, fns in os.walk(os.path.join(root, day)):
        for fn in fns:
            if fn.lower().endswith(IMG):
                p = os.path.join(dp, fn); files.append((os.path.getmtime(p), os.path.relpath(p, root)))
    files.sort(); total += len(files)
    nxt = (datetime.date.fromisoformat(day) + datetime.timedelta(days=1)).isoformat()
    log = subprocess.run(['git', '-C', repo, 'log', '--reverse', f'--since={day} 00:00', f'--until={nxt} 00:00', '--format=%ad  %s', '--date=format:%H:%M'], capture_output=True, text=True).stdout.strip()
    commits = ''.join(f'<li>{html.escape(l)}</li>' for l in log.splitlines())
    tiles = ''.join(
        f'<figure><a href="{html.escape(rel)}" target="_blank"><img loading="lazy" src="{html.escape(rel)}"></a>'
        f'<figcaption>{datetime.datetime.fromtimestamp(t).strftime("%H:%M")} · {html.escape(os.path.basename(rel))}</figcaption></figure>'
        for t, rel in files)
    parts.append(f'<section><h2>{day} <small>{len(files)} images</small></h2>'
                 + (f'<details><summary>commits that day</summary><ul>{commits}</ul></details>' if commits else '')
                 + f'<div class="grid">{tiles}</div></section>')
page = f'''<!doctype html><meta charset="utf-8"><title>nooo... my moneyyy: iterations</title>
<style>
body{{font:14px/1.4 system-ui,sans-serif;margin:24px;background:#f4f4f2;color:#222}}
h1{{font-weight:700}} h2{{margin:32px 0 8px;position:sticky;top:0;background:#f4f4f2;padding:6px 0;z-index:1}} small{{color:#888;font-weight:400}}
.grid{{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px}}
figure{{margin:0;background:#fff;border-radius:8px;padding:6px;box-shadow:0 1px 2px #0002}}
img{{width:100%;height:180px;object-fit:contain;background:repeating-conic-gradient(#eee 0 25%,#fff 0 50%) 0 0/16px 16px;border-radius:4px}}
figcaption{{font-size:11px;color:#666;margin-top:4px;word-break:break-all}}
details{{margin-bottom:10px;color:#555}} ul{{margin:6px 0;padding-left:18px}}
</style>
<h1>how we iterated <small>{total} images, oldest first</small></h1>
<p>Saved renders and screenshots, plus every image viewed during the sessions (in each day's <code>viewed/</code> folder). Click one to open it full size.</p>
{''.join(parts)}'''
open(os.path.join(root, 'index.html'), 'w').write(page)
print(total, 'images indexed')
