# Portal

Star 產品家族的入口：使用者登入一次，在這裡看到可以進入的 app，點進去不用再輸入密碼。Portal 是 `auth-server` 的 OIDC client（client id `portal`），由 React 前端（Vite，5174）與一個小的 Express 後端（BFF，4001）組成。所有 token 只存在後端，瀏覽器端拿不到。

## 啟動順序

Portal 的 issuer 是 `http://localhost:5173/oidc`（經 `login` 的 Vite 代理到 `auth-server`），所以 `auth-server` 與 `login` 的 Vite 必須同時在跑。

1. `auth-server`：`npm run db:up`，再 `npm run dev`（3000）。
2. `login`：`npm run dev`（5173）。
3. `portal`：複製 `.env.example` 為 `.env`，填入 `PORTAL_CLIENT_SECRET`（必須與 `auth-server/.env` 的同名變數相同），然後 `npm run dev:all`。

也可以分開啟動：`npm run dev:server`（後端）與 `npm run dev`（前端）。打開 <http://localhost:5174>。示範帳號見 `auth-server` 的 README（`npm run user:create -- --demo`）。

要驗證 SSO，另外在 `auth-server` 執行 `npm run dev:client`（4000）。

## 環境變數

| 變數 | 預設 | 說明 |
|---|---|---|
| `PORT` | `4001` | 後端監聽的連接埠 |
| `PORTAL_ORIGIN` | `http://localhost:5174` | 瀏覽器看到的 Portal 來源，用來組 redirect URI |
| `ISSUER` | `http://localhost:5173/oidc` | OIDC issuer，必須與 `auth-server` 的設定一致 |
| `PORTAL_CLIENT_SECRET` | 無，必填 | `portal` client 的密鑰，與 `auth-server` 相同 |

注意：`PORT` 必須與 `vite.config.ts` 的代理目標一致；`PORTAL_ORIGIN` 必須與 `auth-server/src/oidc/clients.ts` 登記的 redirect URI 與 post-logout URI 一致。只改其中一邊，登入會壞掉。

## 路徑

Vite（5174）把 `/auth/*` 與 `/api/*` 代理到後端（4001）。

| 路徑 | 說明 |
|---|---|
| `GET /auth/login` | 開始 OIDC 授權碼流程（state、nonce、PKCE） |
| `GET /auth/callback` | 換 token、驗證、建立 session，導回 `/` |
| `POST /auth/logout` | 一律清掉 Portal session 與 cookie，並導到 IdP 的 `/oidc/session/end`（不論是否已登入，確保 SSO session 一併結束） |
| `GET /api/me` | 已登入回 `{ name, email }`，未登入 401 |
| `GET /api/apps` | 已登入回 app 清單，未登入 401 |

app 清單寫死在 `server/apps.ts`。Session 存在記憶體，8 小時絕對期限，cookie 為 `portal_sid`（`httpOnly`、`sameSite: lax`）。

## 指令

- `npm test`：server 與 ui 測試
- `npm run lint`、`npm run build`

## 已知限制

- Portal 登出只結束 Portal 自己和 `auth-server` 的 session，不會通知其他 app。例如 Dev Client 自己的 session 還在，直接開 `http://localhost:4000/` 仍顯示已登入，要到它重新走 `/login` 才會發現 SSO 已結束。
- 在別處登出 `auth-server` 時，Portal 的 session 在到期前仍然有效。
- 後端重啟後 session 全部消失，需要重新走一次登入（SSO 在時不用輸入密碼）。
- 登出不帶 `id_token_hint`（ID token 不放進瀏覽器網址），所以 IdP 會顯示確認頁，使用者按「Yes, sign me out」後才會登出並回到 Portal。
