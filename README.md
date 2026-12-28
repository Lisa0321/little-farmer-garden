# 小農夫花園

3D 花園裡的小農夫，依品種、日照角度與天氣提醒照顧植物。

- `docs/`：網頁（GitHub Pages 直接發布這個資料夾，沒有建置步驟）
- `docs/engine.js`：照護計算，網頁與雲端共用
- `backend/server.js`：Google Apps Script；執行 `./build.sh` 會合併出要貼上的 `backend/Code.gs`
- 測試：`osascript -l JavaScript tests/test_engine.js`、`osascript -l JavaScript tests/test_backend.js`

安裝方式見 [安裝步驟.md](安裝步驟.md)。資料來源：[Open-Meteo](https://open-meteo.com/)（CC BY 4.0）。程式碼裡不含任何個人資料或金鑰。
