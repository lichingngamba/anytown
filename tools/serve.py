"""Runs the site on your computer.

    python tools/serve.py                      then open http://localhost:8000
    python tools/serve.py --cache tile-cache   also keeps a copy of every map tile it uses

The map and height data come from free public services. While you work on the code you load the
same places again and again, so use --cache: each tile is then fetched once and kept on disk.
"""
import argparse, errno, gzip, http.server, os, re, sys, threading, time, urllib.error, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AGENT = 'anytown-dev/1.0 (local development server)'
# How many requests may run at once. OpenFreeMap asks for at most four.
HOSTS = {'tiles.openfreemap.org': threading.Semaphore(4), 'tiles.mapterhorn.com': threading.Semaphore(6), 's3.amazonaws.com': threading.Semaphore(4)}
TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8',
         '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.gz': 'application/gzip'}


told = set()
def tell(text):
    """Says what went wrong, but only once: a poster needs some fifty tiles."""
    if text not in told: told.add(text); print(text, file=sys.stderr, flush=True)


def keep(cache, offline, host, path):
    """Returns (status, bytes) for a tile, from disk if we have it."""
    name = os.path.join(cache, host, re.sub(r'[^A-Za-z0-9._-]', '_', path.strip('/')) or 'index')
    if os.path.exists(name): return 200, open(name, 'rb').read()
    if os.path.exists(name + '.missing'): return 404, b''
    if offline: return 504, b''
    with HOSTS[host]:
        if os.path.exists(name): return 200, open(name, 'rb').read()
        for attempt in range(3):
            try:
                with urllib.request.urlopen(urllib.request.Request(f'https://{host}{path}', headers={'User-Agent': AGENT, 'Accept-Encoding': 'gzip'}), timeout=30) as r:
                    body = r.read()
                    if r.headers.get('Content-Encoding') == 'gzip': body = gzip.decompress(body)
                break
            except urllib.error.HTTPError as e:
                if e.code in (404, 410) or (e.code == 403 and host == 's3.amazonaws.com'): os.makedirs(os.path.dirname(name), exist_ok=True); open(name + '.missing', 'w').close(); return 404, b''
                if e.code in (403, 429): tell(f'{host} does not want to answer now ({e.code} {e.reason})'); return e.code, b''   # so do not ask again
                if attempt == 2: tell(f'{host} has a problem ({e.code} {e.reason})'); return 502, b''
            except OSError as e:
                if attempt == 2: tell(f'{host} could not be reached: {e}'); return 502, b''
            time.sleep(0.5 * (attempt + 1))
    os.makedirs(os.path.dirname(name), exist_ok=True)
    part = f'{name}.{threading.get_ident()}.part'
    with open(part, 'wb') as f: f.write(body)
    os.replace(part, name)
    return 200, body


def make_handler(root, cache, offline):
    class Handler(http.server.BaseHTTPRequestHandler):
        protocol_version = 'HTTP/1.1'

        def do_GET(self):
            path = self.path.split('?')[0].split('#')[0]
            m = re.match(r'/cache/([^/]+)(/.*)$', path)
            if cache and m:
                if m[1] not in HOSTS: return self.answer(403, b'')
                status, body = keep(cache, offline, m[1], m[2])
                return self.answer(status, body, 'application/octet-stream', 'max-age=3600')
            full = os.path.normpath(os.path.join(root, urllib.request.url2pathname(path.lstrip('/')) or 'index.html'))
            if os.path.isdir(full): full = os.path.join(full, 'index.html')
            if not full.startswith(root + os.sep) or not os.path.isfile(full): return self.answer(404, b'Not found', 'text/plain')
            body = open(full, 'rb').read()
            if cache and full.endswith('.html'): body = body.replace(b'<head>', b'<head><meta name="tile-prefix" content="/cache/">', 1)
            self.answer(200, body, TYPES.get(os.path.splitext(full)[1].lower(), 'application/octet-stream'))

        def answer(self, status, body, kind='text/plain', keep_for='no-store'):
            self.send_response(status)
            for k, v in (('Content-Type', kind), ('Content-Length', str(len(body))), ('Cache-Control', keep_for)): self.send_header(k, v)
            self.end_headers()
            try: self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError): pass

        def log_message(self, *a): pass
    return Handler


class Server(http.server.ThreadingHTTPServer):
    allow_reuse_address = os.name != 'nt'   # Windows would let two servers share a port, and the older one would answer
    daemon_threads = True
    request_queue_size = 64
    def handle_error(self, request, address): pass   # browsers drop connections all the time


def start(port=0, cache=None, offline=False, root=ROOT):
    """Starts the server in the background and returns (server, address)."""
    s = Server(('127.0.0.1', port), make_handler(os.path.normpath(root), cache and os.path.abspath(cache), offline))
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s, f'http://127.0.0.1:{s.server_port}'


if __name__ == '__main__':
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument('--port', type=int, default=8000); a.add_argument('--cache', metavar='FOLDER'); a.add_argument('--offline', action='store_true', help='with --cache: never go online')
    o = a.parse_args()
    try: server, url = start(o.port, o.cache, o.offline)
    except OSError as e: sys.exit(f'Port {o.port} is taken, try --port {o.port + 1}' if e.errno in (errno.EADDRINUSE, errno.EACCES) else f'The server cannot start: {e}')
    print(f'Open {url.replace("127.0.0.1", "localhost")}   (Ctrl+C stops it)', flush=True)
    try:
        while True: time.sleep(3600)
    except KeyboardInterrupt: sys.exit()
