"""Backend API used by the UI: through pywebview (desktop) or HTTP (browser mode)."""
from __future__ import annotations

import base64
import json
import os
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from . import __version__
from .entities import ENTITY_TYPES, detect
from .exporters import WEB_DIR, export
from .importers import import_base64


class Api:
    def __init__(self):
        self.window = None  # set by desktop launcher

    def app_info(self):
        return {"version": __version__, "desktop": self.window is not None}

    def get_types(self):
        return ENTITY_TYPES

    def detect_lines(self, text: str):
        return [detect(line) for line in str(text).splitlines() if line.strip()]

    def import_file(self, filename: str, b64: str, attach_to=None):
        return import_base64(filename, b64, attach_to or None)

    def export(self, fmt: str, graph: dict):
        return export(fmt, graph)

    def save_file(self, filename: str, content=None, b64=None):
        """Desktop only: show a native "Save as" dialog and write the file."""
        if self.window is None:
            return {"ok": False, "error": "no window"}
        import webview
        dialog = getattr(getattr(webview, "FileDialog", None), "SAVE", None) or webview.SAVE_DIALOG
        ext = os.path.splitext(filename)[1].lstrip(".") or "*"
        path = self.window.create_file_dialog(dialog, save_filename=filename,
                                              file_types=(f"{ext.upper()} (*.{ext})", "Все файлы (*.*)"))
        if not path:
            return {"ok": False, "cancelled": True}
        if isinstance(path, (list, tuple)):
            path = path[0]
        data = base64.b64decode(b64) if b64 is not None else str(content).encode("utf-8")
        with open(path, "wb") as f:
            f.write(data)
        return {"ok": True, "path": path}


def run_desktop(debug: bool = False) -> None:
    import webview
    api = Api()
    window = webview.create_window("PPD Graph", url=os.path.join(WEB_DIR, "index.html"), js_api=api,
                                   width=1400, height=880, min_size=(900, 600))
    api.window = window
    data_dir = os.path.join(os.path.expanduser("~"), ".ppdgraph")
    os.makedirs(data_dir, exist_ok=True)
    try:  # keep localStorage (autosave) between runs
        webview.start(debug=debug, private_mode=False, storage_path=data_dir)
    except TypeError:  # old pywebview
        webview.start(debug=debug)


def make_handler(api: Api):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def _send(self, code: int, body: bytes, ctype: str):
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            path = self.path.split("?")[0]
            if path in ("/", ""):
                path = "/index.html"
            if path == "/mode.js":
                return self._send(200, b"window.PPD_HTTP_API = true;", "application/javascript")
            full = os.path.realpath(os.path.join(WEB_DIR, path.lstrip("/")))
            if not full.startswith(os.path.realpath(WEB_DIR)) or not os.path.isfile(full):
                return self._send(404, b"not found", "text/plain")
            ctype = {".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8",
                     ".css": "text/css; charset=utf-8"}.get(os.path.splitext(full)[1], "application/octet-stream")
            with open(full, "rb") as f:
                self._send(200, f.read(), ctype)

        def do_POST(self):
            if self.headers.get("Origin") not in (None, f"http://{self.headers.get('Host')}"):
                return self._send(403, b"forbidden", "text/plain")
            name = self.path.split("?")[0].rsplit("/", 1)[-1]
            if not self.path.startswith("/api/") or name.startswith("_") or name == "save_file" \
                    or not callable(getattr(api, name, None)):
                return self._send(404, b'{"error": "unknown method"}', "application/json")
            length = int(self.headers.get("Content-Length") or 0)
            try:
                args = json.loads(self.rfile.read(length) or b"{}").get("args", [])
                result = getattr(api, name)(*args)
                body = json.dumps({"result": result}, ensure_ascii=False).encode("utf-8")
            except Exception as exc:  # report to UI
                body = json.dumps({"error": f"{type(exc).__name__}: {exc}"}, ensure_ascii=False).encode("utf-8")
            self._send(200, body, "application/json; charset=utf-8")

    return Handler


def run_browser(port: int = 0, open_browser: bool = True) -> None:
    server = ThreadingHTTPServer(("127.0.0.1", port), make_handler(Api()))
    url = f"http://127.0.0.1:{server.server_address[1]}/"
    print(f"PPD Graph: {url}  (Ctrl+C — выход)", flush=True)
    if open_browser:
        threading.Timer(0.5, webbrowser.open, args=(url,)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
