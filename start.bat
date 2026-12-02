@echo off
rem BilimAll launcher. Keep this file ASCII-only: cmd.exe mis-parses UTF-8 batch files.
cd /d "%~dp0"
echo === BilimAll: starting ===

if not exist "server\.venv\Scripts\python.exe" (
  echo Creating Python environment...
  python -m venv server\.venv
  server\.venv\Scripts\python -m pip install -q fastapi==0.115.6 "uvicorn[standard]==0.32.1" sqlmodel==0.0.22
)
if not exist "web\node_modules" (
  echo Installing web packages...
  pushd web
  call npm install
  popd
)

start "BilimAll server" /D "%~dp0server" cmd /k ".venv\Scripts\python -m uvicorn app.main:app --host 127.0.0.1 --port 8000"
start "BilimAll web" /D "%~dp0web" cmd /k "npm run dev"
timeout /t 5 >nul
start "" http://localhost:5173
echo.
echo Done. Students on school Wi-Fi: see the "Network" address in the "BilimAll web" window.
