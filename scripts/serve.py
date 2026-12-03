#!/usr/bin/env python3
"""Test server for the project (npm run serve): like `python3 -m http.server`, but tells the
browser never to cache, so edited scripts and re-rendered frames show up on a normal reload.

It also accepts one kind of write, from the capture page: POST /save-poses stores the poses you
picked in design/hand3d/captured-poses.json. Only that file can be written, only from this machine."""
import http.server
import json
import os
import sys

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8787
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
POSES_FILE = os.path.join(ROOT, 'design', 'hand3d', 'captured-poses.json')


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      '.webp': 'image/webp', '.mjs': 'text/javascript', '.wasm': 'application/wasm'}

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def do_POST(self):
        if self.path != '/save-poses':
            self.send_error(404)
            return
        length = int(self.headers.get('Content-Length', 0))
        if length > 2_000_000:
            self.send_error(413)
            return
        try:
            data = json.loads(self.rfile.read(length))
        except ValueError:
            self.send_error(400, 'not JSON')
            return
        with open(POSES_FILE, 'w') as f:
            json.dump(data, f, indent=1)
        body = b'{"ok": true}'
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == '__main__':
    os.chdir(ROOT)
    with http.server.ThreadingHTTPServer(('127.0.0.1', PORT), Handler) as httpd:
        print(f'Serving http://127.0.0.1:{PORT}/ (no caching)')
        httpd.serve_forever()
