# Portal 設計

日期：2026-12-10
狀態：待確認

## 目的

Portal 是 Star 產品家族的入口：使用者登入一次，在這裡看到可以進入的 app，點進去不用再輸入密碼。它也是 `auth-server` 的第一個正式 OIDC client，用來展示 SSO 真正的價值（現在只有測試用的 `dev-client`）。

## 這一輪做什麼

1. 新專案 `SideProject\portal`：React 前端加一個小的 Express 後端（BFF）。
2. 打開 Portal 沒登入時，自動走 OIDC 登入；登入後看到 app 卡片、自己的名字、登出按鈕。
3. app 卡片可以點進去；目前的 app 只有 `dev-client`，點進去因為 SSO 還在，不會再要求密碼。
4. 「登出」是完全登出：結束 Portal 自己的 session，也結束 `auth-server` 的 SSO session。
5. `auth-server` 多註冊一個 `portal` client，並把它改成預設 client。

## 目標、非目標、反目標

**目標**
- 瀏覽器端拿不到任何 token。
- 流程與 `dev-client` 一致，維護者讀過其中一個就看得懂另一個。
- 登入後的畫面沿用 `login` 專案的視覺（React、Vite、Tailwind、shadcn、深淺色主題）。

**非目標（這一輪不做）**
- app 清單的管理後台，或存進資料庫。清單寫死在 Portal 的設定檔。
- 依使用者或角色決定看得到哪些 app。
- token 續期與 refresh token。Portal 的 session 到期就重新走一次登入，SSO 還在時使用者不會察覺。
- 第二個 app（用別的技術）。
- 註冊、忘記密碼、2FA。
- 正式環境部署、HTTPS、Redis。

**反目標（就算功能正常也算失敗）**
- ID token、access token 出現在任何回給瀏覽器的回應、cookie 或網址裡。
- 為了做 Portal 去弱化 `auth-server` 的安全設定（例如放寬 PKCE、新增公開 client）。

## 做法的比較

| 做法 | 取捨 | 結果 |
|---|---|---|
| **A. React 前端加 Express 後端（BFF）** | token 只在後端；續期問題由後端處理；與 `dev-client` 同一套流程可直接沿用。代價是兩個程序。 | **採用** |
| B. 純 React 單頁跑 PKCE | 只有一個前端。但 `auth-server` 目前不支援公開 client，要改核心服務；token 放瀏覽器，有 XSS 風險。 | 不採用 |
| C. 擴充 `dev-client` | 最快，但 `dev-client` 定位是只在開發用的測試工具，且與 `NOTES.md` 規劃的獨立 `portal\` 專案不符。 | 不採用 |

選 A 的依據：RFC 10017（2026 年 8 月的 IETF BCP）列出 BFF 等架構；Auth0、Curity 都建議處理敏感資料的應用用 BFF。我沒有讀到 RFC 原文逐條確認「BFF 排第一」這句，不把它當成決定的唯一理由。

## 架構

```
瀏覽器 ──► Vite 開發伺服器 (5174) ──┬─ /auth/*, /api/* ──► Portal 後端 (4001)
                                   └─ 其他 ──► React 前端
Portal 後端 ──(OIDC，issuer = http://localhost:5173/oidc)──► login 的 Vite (5173) ──► auth-server (3000)
```

- 瀏覽器只看到 `localhost:5174` 一個來源，所以 session cookie 在這個來源上。
- 後端對 issuer 的存取方式和 `dev-client` 完全相同（透過 `login` 的代理，使 issuer 網址與瀏覽器看到的一致）。
- 連接埠、路徑名稱是我的提議，見下方「我替你決定的事」。

### 後端（Express）

沿用 `dev-client/server.ts` 的流程：

| 路徑 | 行為 |
|---|---|
| `GET /auth/login` | 產生 `state`、`nonce`、PKCE verifier，存進 session，導到授權端點 |
| `GET /auth/callback` | 檢查 `state`，用 code 加 verifier 換 token，驗證 `nonce`，呼叫 userinfo，把使用者資料存進 session，導回 `/` |
| `POST /auth/logout` | 清掉 Portal session，一律導到 IdP 的 `/oidc/session/end`（帶 `client_id` 與 `post_logout_redirect_uri`，不帶 `id_token_hint`；不論 Portal 是否有登入 session），IdP 登出後回到 `/` |
| `GET /api/me` | 已登入回 `{ name, email }`；未登入回 401 |
| `GET /api/apps` | 已登入回 app 清單；未登入回 401 |

- session：記憶體內的 `Map`，cookie 為 `httpOnly`、`sameSite: lax`。重啟會清掉，與 `dev-client` 相同。session 只保存使用者名稱與 email，**不保存 ID token 與 access token**。
- 2026-12-10 修訂：原本設計登出帶 `id_token_hint` 並在 session 保存 ID token；實作改為不帶 hint，因為不讓 token 出現在瀏覽器網址（anti-goal）。
- scope 為 `openid email profile`。

### 前端（React）

- 載入時呼叫 `/api/me`；若 401，整頁導向 `/auth/login`。
- 登入後畫面：頂端列（Star Portal、使用者名稱、登出）、app 卡片格。
- 每張卡片有名稱、一行說明、「開啟」。清單來自 `/api/apps`。
- 另外有一張「即將推出」的佔位卡片，讓版面不只一張。
- 沿用 `login` 的元件與主題設定；不新增新的設計系統。

### app 清單

後端的設定檔，每筆包含 `id`、`name`、`description`、`url`。初始只有：

- Dev Client，網址為 `http://localhost:4000/login`（指到 `/login` 而不是 `/`，這樣點下去直接走 SSO，不會先看到「尚未登入」）。

### auth-server 的變更

- `src/oidc/clients.ts`：新增 `portal` client。`redirectUris`、`postLogoutRedirectUris`、`startUrl` 指向 Portal（5174）；密鑰來自新的環境變數 `PORTAL_CLIENT_SECRET`。
- `isDefault` 從 `dev-client` 移到 `portal`。`dev-client` 保持註冊。
- `src/config.ts` 與 `.env.example`：加入 `PORTAL_CLIENT_SECRET`。
- 相關測試跟著更新（預設 client 是 Portal；`/api/start` 導向 Portal）。
- 不改任何其他安全設定。

### 結果驗收（端到端）

1. 直接開 Portal，被導到登入頁，標題是「繼續前往 Portal」。
2. 輸入示範帳號後回到 Portal，看到自己的名字與 app 卡片。
3. 點 Dev Client 的卡片，直接進到已登入畫面，沒有再輸入密碼。
4. 在 Portal 按登出後，再開 Portal，或再點 Dev Client 的卡片（它的 `/login`），都需要重新輸入密碼。（Dev Client 自己的 session 不會被連帶清掉，見「已知限制」。）
5. 瀏覽器的 cookie、網址、`/api/*` 回應裡找不到任何 token。

## 我替你決定的事（你可以改）

- 專案名稱與資料夾：`SideProject\portal`。
- 連接埠：Portal 後端 4001、前端開發伺服器 5174。
- 路徑：`/auth/*` 給登入流程，`/api/*` 給前端資料。
- session 放記憶體、不續期，與 `dev-client` 一致。
- app 清單寫死在設定檔。
- 登出是完全登出（不提供「只登出 Portal」）。
- 版面長相（卡片格、頂端列）。
- **Portal session 存活 8 小時（絕對期限，不順延）**，後端要定期清掉過期的項目。過期後 `/api/*` 回 401，前端導向 `/auth/login`。登出用的 `id_token_hint` 可能已經超過 ID token 的 1 小時有效期，實作時要有測試確認 `auth-server` 仍接受它；若不接受，改成登出時不帶 hint 並讓使用者在 IdP 的確認頁自行確認。
- **前端元件與主題用複製的方式沿用 `login`**（shadcn 元件本來就是複製進專案），不抽共用套件，也不改 `login`。
- Portal 開發時必須同時啟動 `auth-server` 和 `login` 的 Vite（因為 issuer 是 `http://localhost:5173/oidc`），與 `dev-client` 相同，寫進 Portal 的 README。
- Portal 的 session cookie 名稱要和 `dev_client_sid` 不同（`localhost` 的 cookie 不分連接埠）。client 的 `displayName` 設為「Portal」，登入頁會顯示「以繼續前往 Portal」。

## 留給實作者

- 專案內的檔案配置、單一套件或前後端分開。
- 開發時同時啟動前後端的方式。
- 測試的切分，以 `dev-client` 與 `login` 現有的測試風格為準。
- 卡片的視覺細節。

## 已知限制

- Portal 登出只結束 Portal 自己和 `auth-server` 的 session，**不會通知其他 app**。例如 Dev Client 自己的 session 還在，直接開 `http://localhost:4000/` 仍顯示已登入，要到它重新走 `/login` 才會發現 SSO 已結束。要讓它們同步登出需要 front-channel 或 back-channel logout，會動到 `auth-server` 的核心，這一輪不做。
- 若使用者在別處登出 `auth-server`，Portal 的 session 在到期前仍然有效，不會立刻發現。這一輪接受這個限制。
- 後端重啟後 session 全部消失，使用者需要重新走一次登入（SSO 在時不用輸入密碼）。
