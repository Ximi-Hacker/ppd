"""PPD Graph launcher.

    python main.py            desktop window (needs pywebview)
    python main.py --browser  open in the default web browser instead
"""
import argparse
import sys

from ppdgraph.api import run_browser, run_desktop


def main() -> None:
    ap = argparse.ArgumentParser(description="PPD Graph")
    ap.add_argument("--browser", action="store_true", help="открыть в браузере вместо отдельного окна")
    ap.add_argument("--port", type=int, default=0, help="порт для режима --browser")
    ap.add_argument("--no-open", action="store_true", help="не открывать браузер автоматически")
    ap.add_argument("--debug", action="store_true")
    args = ap.parse_args()
    if not args.browser:
        try:
            import webview  # noqa: F401
        except ImportError:
            print("pywebview не установлен — запускаю в браузере. "
                  "Для отдельного окна: pip install pywebview", file=sys.stderr)
            args.browser = True
    if args.browser:
        run_browser(args.port, not args.no_open)
    else:
        run_desktop(args.debug)


if __name__ == "__main__":
    main()
