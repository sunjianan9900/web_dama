#!/usr/bin/env bash
# 打包 Edge / Chrome 商店上传用的 zip（manifest.json 必须在压缩包根目录）
set -euo pipefail

cd "$(dirname "$0")"

VERSION=$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' manifest.json | head -n1)
[ -n "$VERSION" ] || { echo "error: cannot read version from manifest.json" >&2; exit 1; }

OUT_DIR="dist"
ZIP="$OUT_DIR/web-blur-edge-v$VERSION.zip"

# 只打包运行需要的文件；新增文件时记得加到这里
FILES=(
  manifest.json
  content.js
  i18n.js
  popup.html
  popup.js
  popup.css
  options.html
  options.js
  icons
  _locales
)

mkdir -p "$OUT_DIR"
rm -f "$ZIP"
zip -rX "$ZIP" "${FILES[@]}" -x '*.DS_Store' '__MACOSX/*'

echo "built: $ZIP"
unzip -l "$ZIP" | tail -n 1
ls -lh "$ZIP" | awk '{print "size: " $5}'
