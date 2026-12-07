# 型態雷達：iPhone 版設定步驟

全部都能在 iPhone 上完成，不需要 Mac，也不用付費。大約 20 分鐘。

完成後你會有：

- 主畫面上的「型態雷達」App 圖示，全螢幕開啟，可以離線看最後一次的資料
- 每個交易日收盤後（約 15:20）自動抓證交所日K、更新圖表
- 出現**做多訊號**（型態向上突破、站上頸線、突破壓力）或觸及你設的價位時，iPhone 收到推播，訊息會附上型態失效價位
- 搭配大盤：大盤「空頭」（跌破月線與季線、月線下彎）時，個股做多訊號暫停推播；「盤整」時照推但提醒降低部位；大盤轉多或轉空時也會通知你。不想用大盤過濾：Actions Variables 新增 `MARKET_FILTER` = `off`
- 想連跌破也通知：在 GitHub 的 Actions Variables 新增 `NOTIFY_MODE` = `all`

## 運作方式

```
GitHub 排程（每天 15:17）→ 證交所抓日K → engine.js 辨識型態 → ntfy 推播到 iPhone
                                         ↓
                              data.json 存回 GitHub → App 讀取顯示
```

## 檔案

| 檔案 | 用途 |
|---|---|
| index.html | App 本體 |
| engine.js | 型態辨識引擎（App 和排程共用） |
| update.mjs | 每日排程：抓股價、分析、推播 |
| watchlist.json | 自選股清單與價位提醒（App 會自動改它） |
| data.json / state.json | 股價資料與上次分析結果（排程自動更新） |
| sw.js、manifest.webmanifest、icon-*.png | 讓它可以加到主畫面、離線開啟 |
| update.yml | 排程設定，要放在 `.github/workflows/` 裡 |

## 步驟

### 1. 解壓縮
在「檔案」App 點一下 `pattern-radar.zip`，會出現 `pattern-radar` 資料夾。

### 2. 建立 GitHub 專案
1. 到 github.com 註冊免費帳號並登入。
2. 右上角「+」→ New repository。
3. Repository name 填 `pattern-radar`，選 **Public**（免費的網頁託管只支援公開專案），其他不要勾，按 Create repository。

### 3. 上傳檔案
1. 在新專案頁按「uploading an existing file」。
2. 選 `pattern-radar` 資料夾裡除了 `.github` 以外的所有檔案（index.html、engine.js、update.mjs、data.json、state.json、watchlist.json、sw.js、manifest.webmanifest、icon-180.png、icon-512.png、README.md）。
3. 按 Commit changes。

### 4. 建立排程檔
iPhone 上傳不了隱藏資料夾，所以用貼的：

1. 在「檔案」App 打開 `.github/workflows/update.yml`（看不到的話，在 zip 同一層也有一份 `update.yml`），全選並拷貝。
2. 回到 GitHub 專案 → Add file → Create new file。
3. 檔名輸入 `.github/workflows/update.yml`（打斜線會自動變成資料夾）。
4. 內容貼上 → Commit changes。

### 5. 開啟網頁託管
專案的 Settings → Pages → Source 選「Deploy from a branch」→ Branch 選 `main`、`/ (root)` → Save。
一兩分鐘後，網址會是 `https://你的帳號.github.io/pattern-radar/`。

### 6. 設定推播（ntfy，免費）
1. App Store 安裝 **ntfy**。
2. 打開 ntfy → 「+」訂閱一個主題，名稱取難猜的，例如 `radar-amy-73915`（知道名稱的人都收得到，所以別用簡單的字）。
3. GitHub 專案 → Settings → Secrets and variables → Actions → New repository secret：
   - Name：`NTFY_TOPIC`
   - Secret：你剛剛取的主題名稱
4. （可選）同一頁的 Variables 分頁新增 `APP_URL` = 你的 App 網址，點推播就會打開 App。

想改用 Telegram：新增 `TG_TOKEN`（BotFather 給的權杖）和 `TG_CHAT`（你的 chat id）兩個 secret 即可，兩種可以同時用。

### 7. 第一次抓資料
GitHub 專案 → Actions 分頁 → 左邊點 update → Run workflow。
第一次會回補每檔 6 個月的日K，約 3–5 分鐘。完成後 Actions 會顯示綠色勾勾。

### 8. 加到主畫面
用 **Safari** 打開 `https://你的帳號.github.io/pattern-radar/` → 下方分享按鈕 → 「加入主畫面」。

### 9. 讓 App 能改清單（建議）
不設定也能用，但新增的股票要自己貼K線資料。設定後，在 App 新增股票會自動抓資料、價位提醒也會推播。

1. GitHub 右上頭像 → Settings → 最下面 Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token。
2. Repository access 選 Only select repositories → 選 `pattern-radar`。
3. Permissions → Repository permissions：**Contents** 設 Read and write，**Actions** 設 Read and write。
4. 產生後拷貝權杖（`github_pat_` 開頭）。
5. 打開 App → 拉到底「同步與推播設定」→ 填 `你的帳號/pattern-radar` 和權杖 → 儲存並測試。

權杖只存在這支 iPhone 的 App 裡，不會放到 GitHub 上。

## 常見問題

**排程跑了但「抓到 0 根」**：證交所偶爾會擋 GitHub 的伺服器。程式會自動重試，也會改抓整個市場的收盤檔當備援；隔天通常會恢復。

**推播比 15:20 晚**：GitHub 的排程高峰時會延遲，偶爾晚幾十分鐘。

**上櫃股票**：支援。程式先查證交所，查不到會自動改查櫃買中心。

**清單是公開的**：Public 專案別人看得到你的 watchlist.json。介意的話可改用付費的 GitHub Pro 開私人專案。

**調整推播時間**：改 `update.yml` 裡的 `cron: '17 7 * * 1-5'`，時間是 UTC，台北時間減 8 小時。

型態辨識僅供參考，不構成投資建議。
