#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export PYTHONUTF8=1
export PATH="$HOME/.local/node/bin:/opt/homebrew/bin:/usr/local/bin:/Library/Frameworks/Python.framework/Versions/3.15/bin:$PATH"

DEV_MODE=0
if [[ "${1:-}" == "--dev" ]]; then
  DEV_MODE=1
fi

if ! command -v python3 >/dev/null 2>&1; then
  echo "[错误] 未检测到 python3，请先安装 Python 3.10+ (https://www.python.org/downloads/)"
  exit 1
fi

mkdir -p "$ROOT_DIR/data/audio_cache"

if [ ! -x "$ROOT_DIR/backend/.venv/bin/python" ]; then
  echo "[1/3] 首次运行：正在创建 Python 虚拟环境并安装后端依赖..."
  python3 -m venv "$ROOT_DIR/backend/.venv"
  "$ROOT_DIR/backend/.venv/bin/python" -m pip install --upgrade pip
  "$ROOT_DIR/backend/.venv/bin/python" -m pip install -r "$ROOT_DIR/backend/requirements.txt"
fi

# 单进程生产模式（默认）：如果前端已构建且未指定 --dev，则只启动 FastAPI（:8000）
if [ "$DEV_MODE" -eq 0 ] && [ -f "$ROOT_DIR/frontend/dist/index.html" ]; then
  PORT=8000
  URL="http://127.0.0.1:${PORT}"

  if curl -fsS "${URL}/api/health" 2>/dev/null | grep -q "ReadFlow"; then
    echo "ReadFlow 已在 ${URL} 运行，正在为你打开浏览器..."
    if command -v open >/dev/null 2>&1; then
      open "${URL}"
    elif command -v xdg-open >/dev/null 2>&1; then
      xdg-open "${URL}"
    fi
    exit 0
  fi

  echo "正在启动 ReadFlow 服务 (${URL})..."
  (cd "$ROOT_DIR/backend" && ./.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port "${PORT}") &
  BACK_PID=$!
  trap 'kill $BACK_PID 2>/dev/null || true' INT TERM EXIT

  for _ in $(seq 1 50); do
    if curl -fsS "${URL}/api/health" >/dev/null 2>&1; then
      break
    fi
    sleep 0.2
  done

  if command -v open >/dev/null 2>&1; then
    open "${URL}"
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "${URL}"
  fi

  echo "ReadFlow 已启动！访问 ${URL} （API 文档：${URL}/docs）"
  echo "按 Control+C 停止服务；macOS 用户更推荐直接双击根目录的 ReadFlow.app。"
  wait
  exit 0
fi

# 开发模式（--dev 或尚未构建前端 dist）
if ! command -v node >/dev/null 2>&1; then
  echo "[错误] 开发模式需要 node，请先安装 Node.js 18+ LTS (https://nodejs.org/)"
  exit 1
fi

if [ ! -d "$ROOT_DIR/frontend/node_modules" ]; then
  echo "[2/3] 首次运行：正在安装前端依赖..."
  (cd "$ROOT_DIR/frontend" && npm install)
fi

echo "[3/3] 正在启动 ReadFlow 后端 (:8000) 与前端开发服务器 (:5173)..."
(cd "$ROOT_DIR/backend" && ./.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload) &
BACK_PID=$!
(cd "$ROOT_DIR/frontend" && npm run dev) &
FRONT_PID=$!

trap 'kill $BACK_PID $FRONT_PID 2>/dev/null || true' INT TERM EXIT

if command -v open >/dev/null 2>&1; then
  (sleep 3 && open "http://localhost:5173") &
elif command -v xdg-open >/dev/null 2>&1; then
  (sleep 3 && xdg-open "http://localhost:5173") &
fi

echo "ReadFlow 开发模式已启动！访问 http://localhost:5173 （API 文档：http://127.0.0.1:8000/docs）"
echo "保持此终端窗口开启，按 Control+C 停止服务。"
wait
