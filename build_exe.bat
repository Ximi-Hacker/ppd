@echo off
rem Builds dist\GHOSTNET\GHOSTNET.exe (Windows). Requires Python 3.10+.
cd /d "%~dp0"
if not exist .venv (
  py -3 -m venv .venv || python -m venv .venv
)
.venv\Scripts\python -m pip install -r requirements.txt pyinstaller
.venv\Scripts\pyinstaller --noconfirm --windowed --name GHOSTNET --icon ppdgraph\icon.ico ^
  --add-data "ppdgraph\web;ppdgraph\web" --add-data "ppdgraph\brand.json;ppdgraph" main.py
echo.
echo Done: dist\GHOSTNET\GHOSTNET.exe
pause
