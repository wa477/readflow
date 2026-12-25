@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion
set PYTHONUTF8=1

title ReadFlow 一键启动器
cd /d "%~dp0"

echo ========================================================
echo   ReadFlow — 个人英语外刊精读、听说与专注学习工作台
echo ========================================================
echo.

where python >nul 2>nul
if errorlevel 1 (
    echo [错误] 未检测到 Python，请先安装 Python 3.10+ 并勾选 Add to PATH。
    pause
    exit /b 1
)

where node >nul 2>nul
if errorlevel 1 (
    echo [错误] 未检测到 Node.js，请先安装 Node.js 18+。
    pause
    exit /b 1
)

if not exist "data\audio_cache" (
    mkdir "data\audio_cache"
)

if not exist "backend\.venv\Scripts\python.exe" (
    echo [1/4] 首次运行：正在创建 Python 虚拟环境...
    python -m venv "backend\.venv"
    if errorlevel 1 (
        echo [错误] 创建 Python 虚拟环境失败。
        pause
        exit /b 1
    )
    echo [2/4] 正在安装后端依赖（FastAPI / trafilatura / edge-tts 等）...
    "backend\.venv\Scripts\python.exe" -m pip install --upgrade pip
    "backend\.venv\Scripts\pip.exe" install -r "backend\requirements.txt"
    if errorlevel 1 (
        echo [错误] 安装 Python 依赖失败，请检查网络连接。
        pause
        exit /b 1
    )
) else (
    echo [1/4] 后端 Python 虚拟环境已就绪。
)

if not exist "frontend\node_modules" (
    echo [3/4] 首次运行：正在安装前端依赖（React / Vite / Tailwind）...
    pushd frontend
    call npm install
    if errorlevel 1 (
        popd
        echo [错误] 安装前端依赖失败。
        pause
        exit /b 1
    )
    popd
) else (
    echo [3/4] 前端依赖已就绪。
)

echo [4/4] 正在启动 ReadFlow 后端（8000）与前端（5173）...
start "ReadFlow Backend (FastAPI :8000)" cmd /k "chcp 65001 >nul && set PYTHONUTF8=1 && cd /d ""%~dp0backend"" && "".venv\Scripts\python.exe"" -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload"

timeout /t 2 /nobreak >nul

start "ReadFlow Frontend (Vite :5173)" cmd /k "chcp 65001 >nul && cd /d ""%~dp0frontend"" && npm run dev"

timeout /t 3 /nobreak >nul
start "" "http://localhost:5173"

echo.
echo ReadFlow 已启动！
echo - 前端工作台：http://localhost:5173
echo - 后端 API 文档：http://127.0.0.1:8000/docs
echo 关闭弹出的两个服务窗口即可停止应用。
echo.
pause
