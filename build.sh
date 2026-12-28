#!/bin/sh
# 把照護引擎和雲端程式合成一個檔，方便整份貼進 Google Apps Script
cd "$(dirname "$0")" && { echo '// 由 build.sh 產生，請修改 docs/engine.js 與 backend/server.js'; cat backend/server.js docs/engine.js; } > backend/Code.gs && echo "已產生 backend/Code.gs"
