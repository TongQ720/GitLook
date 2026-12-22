#!/usr/bin/env bash
# 图标与截图在仓库里以 base64 文本（public/icons/*.png.b64、public/screenshots/*.jpg.b64）存放，
# 构建前运行本脚本还原 PNG。本地克隆后首次运行也需要执行一次。
set -euo pipefail
cd "$(dirname "$0")/.."
for f in public/icons/*.png.b64 public/screenshots/*.jpg.b64; do
  base64 -d "$f" > "${f%.b64}"
  echo "decoded ${f%.b64}"
done
