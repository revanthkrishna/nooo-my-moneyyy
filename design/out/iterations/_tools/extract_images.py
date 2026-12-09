import json, sys, os, base64, hashlib, re
from datetime import datetime
out_root, existing_root, *files = sys.argv[1:]
seen = set()
for dp, _, fns in os.walk(existing_root):
    for fn in fns:
        with open(os.path.join(dp, fn), 'rb') as fh: seen.add(hashlib.sha1(fh.read()).hexdigest())
pre_existing = len(seen)
uses = {}
count = 0; dup = 0
def slug(s): return re.sub(r'[^A-Za-z0-9._-]+', '-', s).strip('-')[:60] or 'image'
def label_for(tool_use):
    if not tool_use: return 'image'
    name, inp = tool_use.get('name', ''), tool_use.get('input', {}) or {}
    if 'file_path' in inp: return os.path.splitext(os.path.basename(inp['file_path']))[0]
    short = name.split('__')[-1]
    if short in ('computer', 'browser_batch', 'zoom', 'app_screenshot', 'screenshot'): return 'screenshot'
    return slug(short)
def images_in(node):
    if isinstance(node, dict):
        if node.get('type') == 'image' and isinstance(node.get('source'), dict) and node['source'].get('data'):
            yield node['source']
        for v in node.values(): yield from images_in(v)
    elif isinstance(node, list):
        for v in node: yield from images_in(v)
for path in files:
    with open(path) as fh:
        for line in fh:
            if '"tool_use"' not in line and '"image"' not in line: continue
            try: rec = json.loads(line)
            except Exception: continue
            msg = rec.get('message') or {}
            content = msg.get('content')
            if not isinstance(content, list): continue
            for block in content:
                if isinstance(block, dict) and block.get('type') == 'tool_use': uses[block['id']] = block
            ts = rec.get('timestamp')
            if not ts: continue
            when = datetime.fromisoformat(ts.replace('Z', '+00:00')).astimezone()
            for block in content:
                if not isinstance(block, dict): continue
                if block.get('type') == 'tool_result': label = label_for(uses.get(block.get('tool_use_id')))
                elif block.get('type') == 'image': label = 'from-you' if msg.get('role') == 'user' else 'image'
                else: continue
                for src in images_in(block):
                    data = base64.b64decode(src['data'])
                    h = hashlib.sha1(data).hexdigest()
                    if h in seen: dup += 1; continue
                    seen.add(h)
                    ext = {'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif'}.get(src.get('media_type'), 'png')
                    d = os.path.join(out_root, when.strftime('%Y-%m-%d'), 'viewed')
                    os.makedirs(d, exist_ok=True)
                    name = f"{when.strftime('%H%M%S')}-{slug(label)}"
                    p = os.path.join(d, f'{name}.{ext}'); i = 2
                    while os.path.exists(p): p = os.path.join(d, f'{name}-{i}.{ext}'); i += 1
                    with open(p, 'wb') as o: o.write(data)
                    ts_epoch = when.timestamp(); os.utime(p, (ts_epoch, ts_epoch))
                    count += 1
print(f'wrote {count} images, skipped {dup} duplicates ({pre_existing} files already saved)')
