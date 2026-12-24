#!/usr/bin/env python3
"""serve_ui.py - regression bench - shows the new web interface (ui/) on documents written by the engine.

    python3 bench/run_engine.py --out /tmp/e && python3 bench/serve_ui.py --data /tmp/e/data [--port 8080]

Then open http://127.0.0.1:8080/ . Development only: no authentication, corrections are refused (read-only page),
listens on 127.0.0.1. Same Content-Security-Policy as the tests (tests/ui/test_ui_browser.py).

micasama - GPL-3.0-or-later
"""

import argparse
import http.server
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UI = os.path.join(ROOT, 'ui')
CSP = (
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; "
    "connect-src 'self' https://de1.api.radio-browser.info; media-src 'self' https:; "
    "object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'"
)


def handler(data):
    class Handler(http.server.SimpleHTTPRequestHandler):
        def translate_path(self, path):
            path = path.split('?')[0]
            if path.startswith('/data/'):
                return os.path.join(data, os.path.normpath(path[len('/data/') :]).lstrip('./'))
            return os.path.join(UI, os.path.normpath(path.lstrip('/') or 'index.html').lstrip('./'))

        def end_headers(self):
            self.send_header('Content-Security-Policy', CSP)
            self.send_header('Cache-Control', 'no-cache')
            super().end_headers()

    return Handler


def main():
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('--data', required=True, help='folder of the contract documents (data/ of run_engine.py)')
    parser.add_argument('--port', type=int, default=8080)
    args = parser.parse_args()
    server = http.server.ThreadingHTTPServer(('127.0.0.1', args.port), handler(os.path.abspath(args.data)))
    print(f'http://127.0.0.1:{args.port}/  (Ctrl+C to stop)')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()
