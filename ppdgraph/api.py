"""Desktop shell: serves the web app locally and opens it in a native window (pywebview).

All data processing (import, detection, export) lives in web/core.js and runs inside the page,
the same code as on iPhone. Python only provides the window and the native "Save as" dialog.
"""
from __future__ import annotations

import base64
import json
import os
import threading
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

WEB_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "web")


def app_name() -> str:
    try:
        with open(os.path.join(os.path.dirname(WEB_DIR), "brand.json"), encoding="utf-8") as f:
            return json.load(f).get("name") or "PPD Graph"
    except (OSError, ValueError):
        return "PPD Graph"


class Api:
    """Methods callable from JavaScript as window.pywebview.api.<name>()."""

    def __init__(self):
        self.window = None

    def save_file(self, filename: str, text=None, b64=None):
        import webview
        dialog = getattr(getattr(webview, "FileDialog", None), "SAVE", None) or webview.SAVE_DIALOG
        ext = os.path.splitext(filename)[1].lstrip(".") or "*"
        path = self.window.create_file_dialog(dialog, save_filename=filename,
                                              file_types=(f"{ext.upper()} (*.{ext})", "Все файлы (*.*)"))
        if not path:
            return {"ok": False, "cancelled": True}
        if isinstance(path, (list, tuple)):
            path = path[0]
        data = base64.b64decode(b64) if b64 is not None else str(text).encode("utf-8")
        with open(path, "wb") as f:
            f.write(data)
        return {"ok": True, "path": path}


class _Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "application/javascript",
                      ".webmanifest": "application/manifest+json", ".css": "text/css", ".html": "text/html"}

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=WEB_DIR, **kw)

    def log_message(self, *a):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()


def start_server(port: int = 0) -> tuple[ThreadingHTTPServer, str]:
    server = ThreadingHTTPServer(("127.0.0.1", port), _Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, f"http://127.0.0.1:{server.server_address[1]}/"


def run_desktop(debug: bool = False) -> None:
    import webview
    _server, url = start_server()
    api = Api()
    api.window = webview.create_window(app_name(), url=url, js_api=api, width=1400, height=880,
                                       min_size=(900, 600), background_color="#0f1115")
    data_dir = os.path.join(os.path.expanduser("~"), ".ppdgraph")
    os.makedirs(data_dir, exist_ok=True)
    try:  # keep localStorage (autosave) between runs
        webview.start(debug=debug, private_mode=False, storage_path=data_dir)
    except TypeError:  # old pywebview
        webview.start(debug=debug)


def run_browser(port: int = 0, open_browser: bool = True) -> None:
    server, url = start_server(port)
    print(f"{app_name()}: {url}  (Ctrl+C — выход)", flush=True)
    if open_browser:
        webbrowser.open(url)
    try:
        threading.Event().wait()
    except KeyboardInterrupt:
        server.shutdown()
