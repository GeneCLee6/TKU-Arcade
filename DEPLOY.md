# DEPLOY — 部署

## 1. 架構

TKU Arcade 是**一個 Cloudflare Worker**（`tku-arcade`）：同一個 Worker 回答 `/api/*`、`/ws/*`，承載 Durable Object（每房一個 `RoomDO`、全站一個 `LobbyDO`），其餘路徑交給靜態資產（React app，`dist/client`，SPA fallback）。D1 `DB` 放題目、結果等資料；R2 `ASSETS_BUCKET` 放模型、貼圖、音檔，`BACKUPS` 放 D1 每日備份（§10）。Worker 另有一個 cron（`scheduled`），只有正式站有。設定都在 `wrangler.jsonc`。

一個 Worker 一次部署：前端與 API 永遠是同一個 commit。建置時 `APP_VERSION`（commit SHA）寫進首頁 `<meta name="app-version">`，部署時也以 `--var APP_VERSION:<sha>` 給 Worker；smoke test 就是查這個。

## 2. 環境

| 環境 | Worker | 網址 | D1 | Durable Object 資料 |
| --- | --- | --- | --- | --- |
| 正式 | `tku-arcade` | <https://arcade.genelee.dev>（自訂網域，`wrangler.jsonc` 的 `routes`；只掛在正式 Worker，預覽 `routes: []`）；舊網址 <https://tku-arcade.genelee-pro.workers.dev> 照常可用 | `tku-arcade` | 正式站自己的 |
| PR 預覽 | `tku-arcade-pr-<PR 號>` | `https://tku-arcade-pr-<號>.genelee-pro.workers.dev` | `tku-arcade-staging`（所有預覽共用） | 每個預覽自己的，PR 關閉時隨 Worker 刪除 |

PR 預覽以 `CLOUDFLARE_ENV=preview` 建置（Vite 的 Cloudflare 外掛把 `env.preview` 的設定烤進 `dist/`），再用 `wrangler deploy --name tku-arcade-pr-<號>` 部署成**獨立的 Worker**。`env.preview` 本身的名字 `tku-arcade-preview` 只在手動部署 staging 時用到。

**為什麼每個 PR 一個 Worker，而不是 `wrangler versions upload`**（`ARCHITECTURE.md` §7 原本的寫法）：

- 正式 Worker 的 version 和正式站共用同一個 Durable Object namespace 與 D1，預覽會直接動到正式站的房間與資料。
- Durable Object 的 migration 不能經由 `versions upload` 套用，只能 `wrangler deploy`；新增 DO class 的 PR 根本做不出預覽。
- Cloudflare 不給實作 Durable Object 的 Worker 預覽網址。

LongTalk 一開始也走 `versions upload`，因為以上原因改成每個 PR 一個 Worker，已經跑過。

## 3. 一次性設定

### 3.1 Cloudflare API token

儀表板 → My Profile → API Tokens → Create Token → 範本「Edit Cloudflare Workers」，再**加上 D1 Edit**。帳號限定為自己的帳號。需要的權限：

| 範圍 | 權限 | 為什麼 |
| --- | --- | --- |
| Account | Workers Scripts：Edit | 部署、刪除預覽 Worker、`wrangler secret put` |
| Account | D1：Edit | `wrangler d1 migrations apply --remote` |
| Account | Workers R2 Storage：Read（範本給 Edit 也可以） | 部署時確認 R2 綁定的 bucket |
| Account | Account Settings：Read | wrangler 讀取帳號與 workers.dev 子網域 |
| User | User Details：Read、Memberships：Read | wrangler 確認身分（範本內建） |

範本另外附的 Workers KV、Workers Routes、Workers Tail 用不到，留著無妨。

### 3.2 GitHub secrets

```sh
gh secret set CLOUDFLARE_API_TOKEN      # 貼上 3.1 的 token
gh secret set CLOUDFLARE_ACCOUNT_ID     # 儀表板右側欄 Account ID，或 npx wrangler whoami
gh secret list                          # 確認兩個都在
```

**沒設定 secret 時，部署與預覽 workflow 會跳過（notice，不是失敗）**，CI 照跑。

### 3.3 GitHub 分支保護

`main` 設為受保護分支：要求 PR、要求 `CI / verify` 通過、禁止 force-push（`CLAUDE.md` 規則 6、7）。

### 3.4 已建好的資源（不用再建）

| 種類 | 名稱 | id | 用途 |
| --- | --- | --- | --- |
| D1 | `tku-arcade` | `b1922db6-2ced-45f9-994f-ab588cfb44b6` | 正式站 |
| D1 | `tku-arcade-staging` | `d880eccb-2826-4bb5-9ed0-38e4e1654674` | 所有 PR 預覽共用 |
| R2 | `tku-arcade-assets` | — | 模型、貼圖、音檔（正式與預覽都讀這個；內容雜湊檔名，e12-t08） |
| R2 | `tku-arcade-backups` | — | D1 每日備份，只有正式站綁定（§10） |

**正式站的 D1 id 只能出現在 `wrangler.jsonc` 頂層**，不要放進 `env.preview`。

## 4. 日常流程

1. 開分支、開 PR（標題英文、照 ROADMAP 批次號）。
2. `ci.yml`：`npm ci` → lint → typecheck → test → build，全綠才可合併。
3. `preview.yml`：套用 staging 的 D1 遷移 → 建置 → 部署 `tku-arcade-pr-<號>` → smoke test → 在 PR 留言預覽網址（同一則留言隨每次 push 更新）。
4. 在預覽站看過，`gh pr merge <號> --squash --delete-branch`。
5. `deploy.yml`（CI 在 `main` 綠了之後）：套用正式 D1 的遷移 → 建置 → `wrangler deploy` → smoke test 確認正式站正在提供這個 commit。**合併就是上線。**
6. PR 關閉（合併或放棄）時，`preview.yml` 的 `cleanup` 刪掉 `tku-arcade-pr-<號>` 與它的 Durable Object 資料。

| Workflow | 何時 | 做什麼 |
| --- | --- | --- |
| `ci.yml` | PR 到 `main`、push 到 `main` | lint、typecheck、test、build（之後依批次加上：A2 JS 預算、B1 `check-i18n`、K1 `check-assets`） |
| `preview.yml` | PR 開啟、更新、重開；關閉 | 部署並留言預覽網址；關閉時刪除 |
| `deploy.yml` | CI 在 `main` 成功後；或手動 Run workflow | 部署正式站 |

部署之間不會重疊：正式站一個 concurrency group（排隊、不中途取消），每個 PR 一個（新的 push 取代進行中的預覽部署）。

錯誤與日誌：Worker 開了 observability（`wrangler.jsonc`，預覽站也有），儀表板 → Workers → `tku-arcade` → Logs 可查。瀏覽器的錯誤由 `POST /api/errors` 寫成 `{"event":"client_error",...}`，備份寫成 `backup_done`，搜尋這些字即可；內容已去掉引號內文字、房號、token、email，也不記 IP（`shared/client-error.ts`）。

smoke test 檢查：首頁 `<meta name="app-version">` 是這個 commit（最多重試約一分鐘）、未知路徑回 200（SPA fallback）。

漏刪的預覽：在 repo 外的資料夾執行 `npx wrangler delete --name tku-arcade-pr-<號>`（避免讀到 `wrangler.jsonc`）。

## 5. 手動部署

通常不需要。要的話：

- 正式站：GitHub Actions → Deploy → Run workflow（部署 `main` 最新 commit），或本機：

  ```sh
  npx wrangler login
  npx wrangler d1 migrations apply DB --remote   # 有新遷移時
  npm run deploy                                  # build + wrangler deploy
  ```

- staging（`tku-arcade-preview`）：

  ```sh
  npx wrangler d1 migrations apply DB --remote --env preview
  CLOUDFLARE_ENV=preview npm run build && npx wrangler deploy
  ```

本機 secret 放 `.dev.vars`（不進 git）。

## 6. D1 遷移規則

- 現有：`0001_app_meta.sql`（骨架，只有一張 `app_meta`）；`prompts`、`results` 等表由用到的批次加。
- 遷移檔放 `migrations/`（`wrangler.jsonc` 的 `migrations_dir`），用 `npx wrangler d1 migrations create DB <名稱>` 產生，檔名帶流水號，**已合併的檔案不要改、不要刪**；要改就再加一個。
- workflow 在**建置之前**套用遷移（建置後 Vite 外掛會把 wrangler 導向 `dist/` 的設定，那份設定不接受 `--env`）；`migrations/` 沒有 `.sql` 時直接跳過。
- 遷移在新程式上線**之前**套用，所以每個遷移都要讓**舊程式照常運作**：只加表、加欄位（給預設值）、加索引；要刪欄位或改名，分兩次 PR（先讓程式不再用，下一次再刪）。
- staging 被所有預覽共用：某個 PR 的遷移套到 staging 後，即使 PR 沒合併也會留著。staging 的資料不重要，必要時可以清空重建；正式站不行。
- 查看狀態：`npx wrangler d1 migrations list DB --remote`（staging 加 `--env preview`）。

## 7. Durable Object migration 只增不改

- `wrangler.jsonc` 的 `migrations`（DO 的，不是 D1 的）**只能往後加**：已部署的 tag 不要改、不要刪。新增 DO class 就加一個新 tag。現有：`v1` `RoomDO`、`LobbyDO`（SQLite 版，免費方案只能用這種）；下一個是 `v2`。
- 刪除或改名 DO class 也要用新的 migration tag（`deleted_classes`／`renamed_classes`），而且**會刪資料**，先問擁有者。
- `env.preview` **不會繼承**頂層的綁定與 `vars`：新增 DO、D1、R2 綁定或 var 時，頂層與 `env.preview` 各寫一次；DO 的 `migrations` 只寫在頂層。

## 8. 回滾

```sh
npx wrangler deployments list            # 看最近的部署與 version id
npx wrangler rollback                    # 回到上一個 version
npx wrangler rollback <version-id> --message "rollback: <原因>"
```

- `rollback` 換回程式與靜態資產，**不會**撤銷 D1 遷移，也不會撤銷 DO migration；有新 DO migration 的部署可能無法回滾到它之前。所以第 6、7 節的「只增、舊程式要能跑」很重要。
- 回滾後 `main` 仍是壞的版本：盡快開 revert PR（`git revert <sha>`），合併後正式站會再部署一次，和 `main` 一致。

## 9. Secrets 清單

### GitHub Actions secrets（現在需要）

| 名稱 | 用途 |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | 部署、遷移、刪除預覽（§3.1） |
| `CLOUDFLARE_ACCOUNT_ID` | 指定 Cloudflare 帳號 |

### Worker secrets（之後的批次加入）

| 名稱 | 批次 | 用途 |
| --- | --- | --- |
| `AUTH_SHARED_SECRET` | F1 | 與淡江牌桌（Overtrick）共用的登入簽章金鑰，至少 32 字；步驟見 §11。牌桌的網址是 var `AUTH_BRIDGE_URL`（`wrangler.jsonc` 頂層），不是 secret |
| `ANTHROPIC_API_KEY` | H2 | 題目草稿 |
| `LONGTALK_URL` | 選用 | LongTalk 語音房的網址 |
| `STATS_KEY` | I4 | 擁有者頁 `/stats` 的金鑰（每日指標、遊戲開關、成本儀表板）；§12 |
| `CF_ANALYTICS_TOKEN` | P1 | 成本儀表板讀 Cloudflare 用量的 API token（只要 Account Analytics 讀取）；§13 |
| `CF_ACCOUNT_ID` | P1 | 同上，Cloudflare 帳號 id；§13 |
| `ALERT_WEBHOOK_URL` | 選用（P1） | 用量超過 80% 時另外 POST 到這個網址（Discord／Slack webhook）；§13 |

只用 `wrangler secret put` 放在 Worker，**不進前端、不進 repo**：

```sh
npx wrangler secret put AUTH_SHARED_SECRET                          # 正式站（互動輸入值）
printf '%s' "$VALUE" | npx wrangler secret put ANTHROPIC_API_KEY    # 從 stdin 給值
npx wrangler secret put AUTH_SHARED_SECRET --name tku-arcade-pr-12  # 某個預覽
npx wrangler secret list
```

PR 預覽是每次新建的 Worker，不會自動有這些 secret；需要時由該批次在 `preview.yml` 加一步，從 GitHub secret（例如 `PREVIEW_AUTH_SHARED_SECRET`）`wrangler secret put --name "$WORKER"`，沒設定就 notice 跳過。

## 10. D1 備份與還原

**備份**：`wrangler.jsonc` 的 cron `0 19 * * *`（UTC，台北 03:00）觸發 `worker/index.ts` 的 `scheduled`，由 `worker/backup.ts` 透過 `DB` 綁定把整個資料庫匯出成 SQL、gzip 後寫到 R2 `tku-arcade-backups`，key 為 `d1/<日期>/tku-arcade-<時間>.sql.gz`。不需要任何新 secret。寫入成功後才刪除超過 30 天的備份。只有正式站有 `BACKUPS` 與 cron；預覽站 `triggers.crons` 是空的，就算被觸發也只記一行 `backup_skipped`。

限制：

- 分頁讀取、不是快照，備份途中的寫入可能在、也可能不在裡面（資料很少寫，又在清晨跑，可接受）。
- 匯出整份放在記憶體裡。資料庫大到幾十 MB 時要改成串流。
- 超過 2^53 的整數會失準（JavaScript 數字）；目前沒有這種欄位，新增時要注意。

**確認有在跑**：

儀表板 → R2 → `tku-arcade-backups` 看 `d1/` 底下有沒有當天的檔案（wrangler 沒有列 bucket 內容的指令），或 Workers → `tku-arcade` → Logs 搜尋 `backup_done`；失敗時該次 cron 顯示為 failed。

**還原**（先選 A，只有超過 A 的時間窗才用 B）：

A. **Time Travel**（D1 內建，精確到分鐘；免費方案保留 7 天）：

```sh
npx wrangler d1 time-travel info DB                                  # 看目前的 bookmark
npx wrangler d1 time-travel restore DB --timestamp=<ISO 8601 時間>    # 就地還原，會覆蓋現況
```

B. **從 R2 的備份還原到一個新的空資料庫**。備份裡有 `CREATE TABLE`，所以目標必須是空的；`d1_migrations` 也在裡面，還原後遷移紀錄是對的：

```sh
npx wrangler r2 object get tku-arcade-backups/d1/<日期>/<檔名>.sql.gz --remote --file backup.sql.gz
gunzip backup.sql.gz
npx wrangler d1 create tku-arcade-restored                          # 記下新的 database_id
npx wrangler d1 execute tku-arcade-restored --remote --file backup.sql
npx wrangler d1 execute tku-arcade-restored --remote --command "SELECT name FROM sqlite_master"   # 檢查
```

確認內容正確後，開 PR 把 `wrangler.jsonc` 頂層的 `database_name`、`database_id` 換成新的（§3.4 也要改），合併即生效；舊資料庫留著，確定沒問題再由擁有者刪除。

實測（2026-11-06，本機 `wrangler dev`，不是正式站）：`/cdn-cgi/handler/scheduled` 觸發 → 備份寫入本機 R2 → 取回、解壓 → `d1 execute --file` 進空的本機 D1 → 資料相同，且 `d1 migrations apply` 回報沒有待套用的遷移。本機觸發要用這條路徑，`/__scheduled` 會被靜態資產的 SPA fallback 接走：

```sh
npm run build
npx wrangler d1 migrations apply DB --local --config wrangler.jsonc
npx wrangler dev --config dist/tku_arcade/wrangler.json --test-scheduled --port 5176
curl 'http://localhost:5176/cdn-cgi/handler/scheduled?cron=0+19+*+*+*'
```

## 11. 選用登入：Overtrick 帳號（F1，`e1-t11`–`e1-t13`）

淡江橋藝社的朋友可以用牌桌（Overtrick）的帳號登入，名字就固定是帳號的名字。牌桌簽一個 5 分鐘的 token，本站驗簽後發自己的 session（`ARCHITECTURE.md` §6）。**兩邊的 Worker 共用一個 secret**：牌桌叫 `ARCADE_LOGIN_SECRET`，本站叫 `AUTH_SHARED_SECRET`，值一樣。

**沒設 secret 時什麼都不會發生**：大廳沒有登入連結，`GET /api/me` 回 `{"configured":false,"account":null}`，其他登入路由回 404 `not_configured`。本站的 var `AUTH_BRIDGE_URL`（`https://tku-bridge-table.genelee-pro.workers.dev`）已經寫在 `wrangler.jsonc` 頂層；預覽沒有。代幣的 `aud` 是登入發起的那個網域，所以 `https://arcade.genelee.dev` 與 `https://tku-arcade.genelee-pro.workers.dev` 兩個都要在牌桌的 `ARCADE_ORIGINS` 裡（牌桌 repo 的 `wrangler.jsonc`）；登入 cookie 只屬於各自的網域，兩個網址要各登入一次。

### 11.1 打開（擁有者，一次）

前提：牌桌那邊的端點已經合併、上線（牌桌 repo 的 `e1-t37`，它的 DEPLOY.md §4.22）。順序：先牌桌、再本站；本站一設好，按鈕就會出現。

```sh
# 1. 在自己的終端機產生一個 256 bit 的值（不要貼進聊天、issue、PR）
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"

# 2. 牌桌正式站（在牌桌 repo 的資料夾裡跑，互動貼上同一個值）
npx wrangler secret put ARCADE_LOGIN_SECRET

# 3. 本站正式站（在這個 repo 的資料夾裡跑，貼上同一個值）
npx wrangler secret put AUTH_SHARED_SECRET
```

**檢查**：`curl -s https://tku-arcade.genelee-pro.workers.dev/api/me` 回 `"configured":true`；開首頁，大廳最下面有「Sign in with Overtrick／用 Overtrick 登入」；按下去 → 牌桌（沒登入會先要你登入）→ 回到原本那一頁，首頁顯示「你的暱稱：<帳號名稱>（Overtrick 帳號）」；進一間房，名字就是帳號的名字，不會問暱稱。Workers Logs 搜尋 `auth_signed_in`、`auth_refused`（`reason` 說是哪一關沒過），牌桌那邊搜尋 `arcadeToken`。

### 11.2 換金鑰

1. 產生新值（同上）。
2. 牌桌：`npx wrangler secret put ARCADE_LOGIN_SECRET`；本站：`npx wrangler secret put AUTH_SHARED_SECRET`，兩個指令接著跑。中間那一兩分鐘登入會失敗（`auth_refused`、`reason: signature`），再按一次就好。
3. **換金鑰會讓本站所有人登出**：session cookie 的簽章鑰匙是從這個 secret 衍生的。大家再按一次登入即可，房間、座位不受影響（座位靠的是 seat token，不是登入）。

懷疑 secret 外洩時就換；平常不用定期換。

### 11.3 關掉

`npx wrangler secret delete AUTH_SHARED_SECRET`（本站）：按鈕消失、已登入的人變回訪客（名字回到自己輸入的暱稱）。牌桌那邊要不要也刪 `ARCADE_LOGIN_SECRET`，看牌桌的文件。

### 11.4 在 PR 預覽測（不碰正式站與牌桌）

預覽 Worker `tku-arcade-pr-<號>` 是每次新建的，沒有這些設定。**只用隨機的測試值，不要用正式的 secret，也不要動牌桌**：

```sh
TEST_SECRET=$(node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))")
printf '%s' "$TEST_SECRET" | npx wrangler secret put AUTH_SHARED_SECRET --name tku-arcade-pr-<號>
printf '%s' "https://tku-bridge-table.genelee-pro.workers.dev" | npx wrangler secret put AUTH_BRIDGE_URL --name tku-arcade-pr-<號>
```

（預覽的設定沒有 `AUTH_BRIDGE_URL` 這個 var，所以可以用同名的 secret 補上。）牌桌不會替預覽簽 token（它沒有這個測試值），所以自己簽：`GET /api/auth/start` 拿到 state cookie 與轉址裡的 `state`，用同一個測試值照牌桌的格式（`v1.<base64url JSON>.<HMAC-SHA256>`，claims 見 `ARCHITECTURE.md` §6）簽一個 `aud` 是預覽網址、`nonce` 是那個 `state` 的 token，開 `<預覽網址>/#overtrick_token=<token>`。預覽在 PR 關閉時整個刪掉，secret 一起消失。staging D1 的 `auth_token_uses` 是所有預覽共用的，只有隨機 id，不用清。


## 12. 每日指標（I4，`e12-t07`）

每個房間開房、開局、完局時在 D1 `daily_metrics` 加一（台灣日期、遊戲別，只有數字）。看的地方是 `/stats`（沒有任何地方連過去），要一把金鑰：

```sh
KEY=$(node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))")
printf '%s' "$KEY" | npx wrangler secret put STATS_KEY --name tku-arcade
echo "$KEY"   # 自己記下來，在 /stats 貼上一次，那個瀏覽器會記住
```

沒設 `STATS_KEY` 時 `GET /api/stats` 回 404，頁面說「沒有開指標」。換金鑰就重新 `secret put`；不要了就 `npx wrangler secret delete STATS_KEY --name tku-arcade`（計數照樣寫，只是看不到）。D1 的表由 `migrations/0003_daily_metrics.sql` 建，部署時自動套用（§6）。

擁有者頁還有兩塊也用同一把金鑰：**遊戲開關**（§14）與**成本儀表板**（§13）。沒有 `STATS_KEY` 時這兩塊的 API（`/api/admin/*`）也是 404。

## 13. 成本儀表板與 80% 警示（P1，`e12-t15`）

`/stats` 最下面的「Cloudflare 用量」：整個 Cloudflare 帳號（帳號上所有 Worker，包括預覽、牌桌、LongTalk——免費額度是帳號共用的）對照方案額度的比例。資料來自 Cloudflare 的 GraphQL Analytics API；**本站不自己計數**。每天 19:00 UTC（台北 03:00，和 D1 備份同一條 cron）檢查一次，超過 80% 的寫進 D1 `cost_alerts`（每個指標每天或每月只記一次），儀表板最上面紅字列出最近 60 天的警示。

| 指標 | 免費方案額度 | 期間 |
| --- | --- | --- |
| Workers 請求 | 100,000 | 每天（UTC） |
| Durable Object 請求 | 100,000 | 每天 |
| Durable Object 時長 | 13,000 GB-s | 每天 |
| D1 讀取列數 | 5,000,000 | 每天 |
| D1 寫入列數 | 100,000 | 每天 |
| D1 儲存 | 5 GB | 目前 |
| R2 儲存 | 10 GB | 目前 |
| R2 Class A（寫入類） | 1,000,000 | 每月 |
| R2 Class B（讀取類） | 10,000,000 | 每月 |

**`/assets/*` 也算 Workers 請求**（2026-12-29，`docs/BOARD-PERF.md` §49）：
- `/assets/*` 走 `run_worker_first`：Worker 先處理，讓不存在的檔名回 404，而不是 index.html 加一年快取。所以每個沒有命中快取的 asset 請求，都算一次 Worker 請求。
- 冷快取（第一次來、清過快取）的首屏大約多 30 次。免費方案每天 10 萬次，大約等於 3,000 次冷快取首屏。
- 熱快取（瀏覽器的一年 immutable）和 service worker 命中的請求不會到 Cloudflare，不算。

每天的額度取「昨天」與「今天到目前」較高的那天（cron 在 UTC 19:00 跑，今天才過八成）。改用付費方案時設 var `COST_PLAN=paid`（`wrangler.jsonc` 頂層 `vars`，或 `--var COST_PLAN:paid`），改對照每月內含量。額度數字在 `shared/usage.ts`，Cloudflare 改價時改那裡。

### 13.1 打開（擁有者，一次）

1. Cloudflare 儀表板 → My Profile → API Tokens → Create Token → Custom token：權限只要 **Account → Account Analytics → Read**，Account Resources 選這個帳號。**不要**重用部署用的 `CLOUDFLARE_API_TOKEN`（那把能部署）。
2. 帳號 id：Workers & Pages 總覽右側的 Account ID（和 GitHub secret `CLOUDFLARE_ACCOUNT_ID` 同一個值）。
3. 設成正式站的 Worker secret（值不進 repo、不進前端）：

```sh
npx wrangler secret put CF_ANALYTICS_TOKEN --name tku-arcade   # 貼上 token
npx wrangler secret put CF_ACCOUNT_ID --name tku-arcade        # 貼上帳號 id
```

4. 打開 `/stats`，最下面應該出現用量表。某一列寫「沒有回應」代表那個資料集查不到（token 權限不夠或 Cloudflare 改了欄位名稱），Worker 日誌會有 `usage query failed` 與原因；其他列不受影響。

沒設這兩個 secret 時，用量表寫「未設定」，每日檢查什麼都不做。

### 13.2 警示要送到哪裡（選用）

預設只有 D1＋儀表板紅字＋Worker 日誌一行 `cost_alert`。要即時收到，設一個 webhook（Discord 頻道的 Webhook URL 或 Slack Incoming Webhook 都直接可用；送出的 JSON 有 `content`（Discord）、`text`（Slack）與 `alerts`）：

```sh
npx wrangler secret put ALERT_WEBHOOK_URL --name tku-arcade
```

Email 沒有接（Cloudflare Email Routing 要先驗證收件地址、加 `send_email` 綁定），要的話在 `worker/usage.ts` 的 `checkUsage` 加一個送出方式；見 `docs/NEXT.md` §2。

## 14. 遊戲開關（P1，`e12-t11`）

`/stats` 的「遊戲：開放或暫停」列出伺服器上的每一款遊戲（卡丁車與路線圖外的遊戲都在），按「暫停」就關掉那一款，**不用重新部署**（存在 D1 `game_flags`，`migrations/0004_game_flags.sql`）。

暫停後：

- 大廳那張卡片標「維護中暫停開放」，「建立房間」按不下去；那款遊戲的公開房不出現在列表。
- `POST /api/rooms` 拒絕（403 `game_disabled`）。
- **已經開著的房間：正在玩的那一局照常玩完**；之後不能再開新局（開始、再來一局、換成這款都回「這款遊戲維護中暫停」），房主可以把房間換成別款繼續玩。房間收到開局訊息時讀旗標，最多快取 30 秒，所以按下暫停後最多半分鐘內生效。
- 讀不到旗標表（D1 故障）時全部當作開放。

也可以不用網頁，直接改 D1（例如網頁打不開時）：

```sh
npx wrangler d1 execute tku-arcade --remote --command   "INSERT INTO game_flags (game, enabled, updated_at) VALUES ('kart', 0, unixepoch() * 1000)
   ON CONFLICT (game) DO UPDATE SET enabled = excluded.enabled, updated_at = excluded.updated_at"
# 重新開放：把 0 改成 1，或 DELETE FROM game_flags WHERE game = 'kart'
```

預覽站共用 staging D1，所以在一個預覽暫停一款遊戲，所有預覽都會暫停；測完記得打開。

## 15. 濫用防護的速率限制（`e12-t06`）

跨 instance 的限制由 Durable Object `LimiterDO`（`worker/limiter.ts`）計數，**部署時自動生效（DO migration `v2`），Cloudflare 後台不用設定任何東西**：

| 桶 | 限制 |
| --- | --- |
| `create` | 每位址每分鐘 10 間新房（擁有者 2026-11-22 從 5 間調高） |
| `socket` | 每位址每分鐘 120 次 WebSocket 升級 |
| `ownerFail` | 每位址每分鐘 5 次錯的擁有者金鑰（之後鎖一分鐘） |
| `board` | 每位址每分鐘 6 次卡丁車排行榜上傳（2026-11-23，§16） |

- 依位址雜湊（`worker/address.ts`）的第一個字分 16 個物件；只在記憶體，不寫儲存。正式站與每個預覽是不同的 Worker，各有自己的 LimiterDO。
- 要改數字：改 `worker/rate-limit.ts` 的 `SHARED_LIMITS`，合併即生效。
- 本機 `npm run dev`（127.0.0.1／::1）不經過 LimiterDO。
- 每房每位址 24 條連線是程式常數（`shared/protocol.ts` 的 `MAX_CONNECTIONS_PER_ADDRESS`）。
- DO migration 只增不改（§7）：`v2` 加了 `LimiterDO`，之後不要改它或拿掉。
- Cloudflare 的 Rate Limiting binding（`ratelimits`）試過，在這個帳號上一律回 `success: true`，所以沒用（`docs/SECURITY.md` §6）。

## 16. 卡丁車計時賽排行榜（2026-11-23，`feat/kart-leaderboard`）

**擁有者不用做任何設定。** 資料表由 `migrations/0006_kart_board.sql` 建（部署與預覽的 workflow 在建置前自動套用遷移，§6）；重播檔存在同一張 D1 表的 BLOB 欄，**不需要新的 R2 bucket**；速率限制用現有的 `LimiterDO`（新的 `board` 桶，§15）。

- **預覽站**：用共用的 staging 資料庫（`tku-arcade-staging`），所以每個 PR 預覽看到的是同一份測試榜；e2e 會在上面留下 `E2E` 開頭暱稱的成績，沒關係。
- **容量**：一趟的重播 8–25 kB；一張榜 100 人約 1–2.5 MB，14 張全滿約 35 MB（免費方案 D1 5 GB）。每次看榜讀那張榜的前 100 列加一次計數；每次上傳寫一列。
- **拿掉一筆成績**（作弊、不雅暱稱）：列 id 在 `GET /api/kart/board?track=<賽道>` 的回應裡。

  ```bash
  curl -X DELETE -H "Authorization: Bearer $STATS_KEY"     "https://tku-arcade.genelee-pro.workers.dev/api/admin/kart-board?id=<列 id>"
  ```

  沒設 `STATS_KEY` 時這個端點是 404（§12）。
- **看拒收原因**：Worker 日誌搜 `kart_board_refused`；或 D1 `SELECT day, game, count FROM daily_metrics WHERE metric = 'board_upload' ORDER BY day DESC`（`game` 欄是原因；`improved`／`kept` 是收下的）。
- **物理改了**：只改數字（調參、車款）的話物理戳記自動變；改了物理的程式（`stepKart` 等）但數字沒變，要手動把 `shared/kart/boardStamp.ts` 的 `BOARD_PHYSICS_REVISION` 加 1。戳記變了只影響「部署前就開著的分頁」（它們的上傳被拒，請重新整理），榜上的舊成績保留。路線改了（`revision` 加 1）就是新的一張榜，舊榜留在資料庫但不顯示。
- **之後要用 R2 存重播**（例如開放自訂賽道、量變大）：在後台建 bucket、`wrangler.jsonc` 頂層與 `env.preview` 各加一個 binding，`kart_board.replay` 改存 key；沒有 bucket 時照舊存 D1。現在不需要。
