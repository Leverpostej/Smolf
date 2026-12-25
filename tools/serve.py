#!/usr/bin/env python3
"""Local test server for Smolf: plain static files, but told never to be cached.

python3 -m http.server sends no cache headers, so browsers guess, and after an update can mix
old and new modules (for example a new index.html with an old game/main.js), which breaks the
game. This sends Cache-Control: no-store on every file, so a normal reload always gets
everything fresh.

Run from the smolf folder:  python3 tools/serve.py [port]   (default 8000)
"""
import http.server
import os
import sys


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()


if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
    print(f'Smolf at http://localhost:{port}/  (Ctrl+C to stop)')
    http.server.ThreadingHTTPServer(('', port), NoCacheHandler).serve_forever()
