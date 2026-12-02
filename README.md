# 倒数日 · Days Matter

一个部署在 Cloudflare 上的倒数日应用。可以记录「还有多少天」和「已经过去多少天」，支持自定义卡片封面。

> **架构说明**：这不是前后端分离项目。同一套代码可以以两种独立形态部署，**每种形态都自带前端、API 和 D1 数据库，前端与 API 同域（相对路径 `/api`）**：
>
> - **方式一：Cloudflare Worker** —— 一个 Worker 同时托管静态前端 + API，绑定 D1。
> - **方式二：Cloudflare Pages** —— Pages 托管静态前端 + Pages Functions 提供 API，绑定 D1。
>
> 两种方式二选一，不需要额外部署一个独立的后端域名。

## 功能

- 创建、编辑、删除倒数日
- 自动计算「还有 N 天」/「已过 N 天」/「就是今天」
- 全部 / 未来 / 过去 筛选，多种排序
- 自定义封面：**8 种渐变**、**任意纯色**、**自定义图片 URL**
- 自定义 Emoji 图标、封面实时预览
- **手机端适配**：响应式布局、刘海屏安全区域、大触摸目标
- **PWA 支持**：可安装到桌面、独立窗口运行、离线打开界面、安装引导按钮
- **用户系统**：注册 / 登录、密码加盐哈希（PBKDF2）、HttpOnly 会话
- **管理员机制**：首个注册用户自动成为管理员，拥有最高权限
- **管理员后台**：开关注册、开关人机验证、配置 Turnstile 密钥、用户角色管理
- **Cloudflare Turnstile 人机验证**：默认关闭，管理员可自行开启
- **数据隔离**：倒数日归属个人，管理员可查看全部
- 深色 / 浅色主题
- RESTful API，D1 持久化存储
- **Git 集成部署**：Pages / Worker 均支持连 GitHub 自动部署，push 即上线
- **智能部署**：首次部署自动创建并绑定 D1，后续更新自动复用已有数据库

## 项目结构

```
countdown-app/
├── src/
│   ├── api.js                  # 共享 API 路由（两种部署复用）
│   ├── auth.js                 # 密码哈希 / 会话 / 权限
│   └── settings.js             # 系统设置 / Turnstile 校验
├── worker/index.js             # 方式一：Worker 入口（含静态资源托管）
├── functions/api/[[route]].js  # 方式二：Pages Functions 入口
├── scripts/
│   ├── deploy.mjs              # 部署脚本（本地全自动 + CI 自适应）
│   └── dev-worker.mjs          # 本地 Worker 模式开发（临时切换配置）
├── public/                     # 前端静态文件（两种部署共用）
│   ├── index.html              # 认证 + 主应用 + 管理后台
│   ├── styles.css
│   ├── app.js
│   ├── manifest.webmanifest    # PWA 应用清单
│   ├── sw.js                   # Service Worker（离线缓存）
│   ├── icons/                  # PWA 图标（多尺寸 + maskable）
│   └── _routes.json            # Pages：仅 /api/* 走 Functions
├── schema.sql                  # D1 表结构（用户/会话/设置/倒数日）
├── migrate.sql                 # 旧库迁移（补 user_id 列）
├── seed.sql                    # （已停用）示例数据说明
├── wrangler.toml               # 默认 Pages 配置（部署脚本会按需临时切换）
└── package.json
```

## 部署总览

本项目提供**两种独立部署形态**，二选一即可，每种都自带前端 + API + D1：

| 形态 | 入口 | Git 集成 | 特点 |
|------|------|----------|------|
| **Cloudflare Pages**（推荐） | `functions/api/[[route]].js` | ✅ Pages Git 集成 | 开箱即用，D1 自动绑定 |
| **Cloudflare Worker** | `worker/index.js` | ✅ Workers Builds | 单 Worker 托管全部 |

**无论哪种形态，都强烈推荐用 Git 集成部署**：连上 GitHub 仓库后，以后 `git push` 就会自动构建部署，无需每次手动敲命令。下述两种 Git 集成都已适配。

> **重要前提 —— 首次需在本地初始化一次数据库**
> Git 集成的 CI 环境**没有创建 D1 的权限**，所以第一次必须先在本地（已登录 Cloudflare）跑一条命令，让脚本创建数据库、建表、并把真实 `database_id` 写回 `wrangler.toml`。这一步只需做一次，之后提交到 Git，CI 就能复用。

```bash
cd countdown-app
npm install
npx wrangler login          # 浏览器登录；或设置环境变量 CLOUDFLARE_API_TOKEN
npm run deploy:pages        # 首次：创建 D1 → 建表 → 部署 → 写回真实 database_id
git add wrangler.toml && git commit -m "写入 D1 database_id" && git push
```

执行后 `wrangler.toml` 里的 `database_id` 会从占位符变成真实值，**务必提交这个改动**。

---

## 方式一（推荐）：Pages Git 集成

Pages 托管静态前端 + Pages Functions 提供 API，D1 由仓库的 `wrangler.toml` 自动绑定，**无需在 Dashboard 手动配置绑定**。

### 首次设置

1. 完成上面「部署总览」的**本地首次初始化**并提交 `wrangler.toml`。
2. 打开 [Cloudflare Dashboard → Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages)。
3. 点击 **Create** → **Pages** → **Connect to Git**，选择 GitHub 并授权，选中 `DDL-Clock` 仓库。
4. 进入 **Configure** 页面，按如下填写：

   | 配置项 | 值 |
   |--------|-----|
   | Project name | `countdown-days`（与 `wrangler.toml` 的 `name` 一致） |
   | Production branch | `main` |
   | Framework preset | **None** |
   | **Build command** | `npm run build:ci` |
   | **Build output directory** | `public` |
   | Root directory | 留空（仓库根目录） |

5. 展开 **Environment variables (advanced)**，推荐添加：

   | 变量名 | 说明 |
   |--------|------|
   | `CLOUDFLARE_API_TOKEN` | 可选但推荐。用于 CI 里幂等执行 `schema.sql`；不填也能部署，仅跳过自动建表 |

   > `build:ci` 脚本检测到 `CF_PAGES=1`，会自动把配置切换为 Pages 格式、确保 D1 绑定正确、并尝试执行 `schema.sql`（失败仅警告，不影响部署）。

6. 点击 **Save and Deploy**。首次构建完成后即可通过 `*.pages.dev` 域名访问。

### 后续更新

```bash
git add . && git commit -m "..." && git push
```

Push 后 Pages 自动重新构建部署，无需手动操作。

> `public/_routes.json` 已配置好，只有 `/api/*` 触发 Functions，静态资源不额外计费。

---

## 方式二：Workers Builds（Worker Git 集成）

一个 Worker 同时托管静态前端 + API + D1。Cloudflare 在 CI 里自动注入部署凭证，默认执行 `wrangler deploy`。

### 首次设置

1. 同样先完成「部署总览」的**本地首次初始化**并提交 `wrangler.toml`。
2. 打开 [Cloudflare Dashboard → Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages)。
3. 点击 **Create** → **Worker** → **Connect to Git**（或 **GitHub**），授权后选中 `DDL-Clock` 仓库。
4. 在构建配置里填写：

   | 配置项 | 值 |
   |--------|-----|
   | Worker name | `countdown-days`（**必须与 `wrangler.toml` 的 `name` 完全一致**，否则构建失败） |
   | Production branch | `main` |
   | Root directory | 留空 |
   | **Build command** | `npm run build:ci` |
   | **Deploy command** | `npx wrangler deploy`（默认值，无需修改） |

   > `build:ci` 检测到 `WORKERS_CI=1` 后，会把 `wrangler.toml` 临时切换为 Worker 格式（`main` + `assets` + D1），随后 Cloudflare 的 `wrangler deploy` 使用这份配置完成部署。**部署命令保持默认，不要改成 `npm run deploy`**——后者是本地全自动命令，在 CI 里会重复部署。

5. 在 **Settings → Build → Build variables and secrets** 里按需添加 Turnstile 等运行时密钥（见「环境变量配置」）。
   - D1 绑定来自仓库 `wrangler.toml`，**无需在 Dashboard 手动添加**。
6. 点击 **Save and Deploy**，访问 `*.workers.dev` 域名。

### 后续更新

```bash
git add . && git commit -m "..." && git push
```

---

## 备选：本地命令行部署（不用 Git 集成）

如果不想用 Git 集成，也可以在本地手动部署。`scripts/deploy.mjs` 全自动处理：检查登录 → 查询/创建 D1 → 建表 → 部署 → 写回真实 `database_id`。

```bash
npm run deploy         # 部署为 Worker
npm run deploy:pages   # 部署为 Pages
```

**本地开发**：

```bash
npm run db:init        # 初始化本地 D1（首次）
npm run db:seed        # 可选：导入示例数据

npm run dev            # Pages 本地开发 → http://localhost:8788
npm run dev:worker     # Worker 本地开发 → http://localhost:8787（自动临时切换配置）
```

---

## 部署机制说明（原理）

`npm run build:ci` 调用的 `scripts/deploy.mjs` 会读取 Cloudflare 注入的环境变量，自动判定当前 CI 类型：

| 环境 | 判定变量 | 动作 | 部署由谁完成 |
|------|----------|------|--------------|
| Pages Git 集成 | `CF_PAGES=1` | 写 Pages 配置 + 幂等建表 | Pages 平台 |
| Workers Builds | `WORKERS_CI=1` | 写 Worker 配置 + 幂等建表 | `wrangler deploy` |
| 本地命令行 | 无 | 全自动建库 + 建表 + 部署 | 脚本 |

这样同一份 `wrangler.toml` 就能同时适配两种部署形态：默认存 Pages 配置，Worker 相关命令按需临时切换，结束后自动恢复。数据库 `database_id` 一旦在本地首次初始化写入并提交，两种 CI 都能直接复用。

---

## PWA 安装

应用已内置 PWA 支持：

- 用手机或桌面浏览器打开部署后的地址；
- 地址栏出现安装图标，或点击顶栏的 **⬇️** 按钮即可安装；
- iOS Safari 请在分享菜单中选择「添加到主屏幕」；
- 安装后以独立窗口运行，并可离线打开界面（数据接口仍需联网）。

图标包含 192/512 常规版与 maskable 版，适配各平台的桌面图标裁切。

---

## 用户系统与管理员

首次打开应用会进入登录页。**第一个注册的用户自动成为管理员**，拥有最高权限。

### 管理员能做什么

登录后在顶栏点击 **⚙️** 进入管理后台：

- **系统设置**
  - 开放注册：关闭后新用户无法注册
  - 人机验证（Turnstile）：默认关闭，管理员可自行开启并填写 Site Key / Secret Key
  - 也可通过环境变量配置（优先级高于后台设置）：
    - `REGISTRATION_ENABLED`（true/false）
    - `TURNSTILE_ENABLED`（true/false）
    - `TURNSTILE_SITE_KEY`
    - `TURNSTILE_SECRET_KEY`
- **用户管理**：将用户设为管理员 / 降为普通用户、删除用户及其数据（不能操作自己）

环境变量配置方式：

- **本地开发**：写入 `.dev.vars` 文件
  ```
  REGISTRATION_ENABLED=true
  TURNSTILE_ENABLED=true
  TURNSTILE_SITE_KEY=0x...
  TURNSTILE_SECRET_KEY=0x...
  ```
- **本地命令行部署**：`npx wrangler secret put TURNSTILE_SECRET_KEY`（非敏感值用 `vars`）
- **Git 集成部署（推荐）**：在 Dashboard 项目 → **Settings → Variables and Secrets** 里添加（敏感项勾选 Secret）。变量名同上。Pages 与 Workers 的运行时变量都在这里配置。

> 刚部署完成时人机验证是关闭的，开箱即用；需要时再由管理员在后台开启。开启 Turnstile 前请先在 [Cloudflare Turnstile](https://dash.cloudflare.com/?to=/:account/turnstile) 创建站点并拿到密钥，前端才能渲染验证控件。管理员也可直接在后台填写密钥，无需配环境变量。

### 数据隔离

- 普通用户只能看到和操作自己创建的倒数日
- 管理员默认也只看自己的；在列表逻辑中可通过 `scope=all` 查看全部
- 会话存于 HttpOnly Cookie，密码使用 PBKDF2-SHA256 加盐哈希，不存储明文

---

## API 接口

前端通过相对路径 `/api` 调用，两种部署方式接口一致。认证通过 Cookie 会话，其余接口需先登录。

**公开接口**

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/health` | 健康检查 |
| GET | `/api/config` | 站点公开配置（注册开关、人机验证开关、Site Key） |
| POST | `/api/auth/register` | 注册（首个用户成为管理员） |
| POST | `/api/auth/login` | 登录 |
| POST | `/api/auth/logout` | 登出 |
| GET | `/api/auth/me` | 当前登录用户 |

**倒数日接口（需登录，按用户隔离）**

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/events?filter=all\|upcoming\|past&sort=date_asc&scope=all` | 列表（`scope=all` 仅管理员，查看全部） |
| POST | `/api/events` | 创建 |
| GET | `/api/events/:id` | 详情 |
| PUT | `/api/events/:id` | 更新（部分字段） |
| DELETE | `/api/events/:id` | 删除 |

**管理员接口（需管理员权限）**

| 方法 | 路径 | 说明 |
|------|------|------|
| GET / PUT | `/api/admin/settings` | 读取 / 更新系统设置 |
| GET | `/api/admin/users` | 用户列表 |
| PUT | `/api/admin/users/:id` | 修改角色（admin/user） |
| DELETE | `/api/admin/users/:id` | 删除用户及其数据 |

注册请求体：`{ "username": "alice", "password": "secret123", "turnstileToken": "..." }`（`turnstileToken` 仅在开启人机验证时需要）

创建 / 更新请求体：

```json
{
  "title": "新年倒计时",
  "target_date": "2027-01-01",
  "description": "辞旧迎新",
  "emoji": "🎉",
  "cover_type": "gradient",
  "cover_value": "aurora"
}
```

`cover_type` 取值：

- `gradient`：`cover_value` 为预设名（`aurora` / `sunset` / `ocean` / `forest` / `cherry` / `midnight` / `candy` / `lava`）
- `color`：`cover_value` 为十六进制颜色，如 `#6366f1`
- `image`：`cover_value` 为图片 URL

## 从旧版本升级

旧版本数据库没有 `users` / `settings` 表和 `countdowns.user_id` 列。直接重新部署即可：

- 部署脚本执行 `schema.sql`（`CREATE TABLE IF NOT EXISTS` + `INSERT OR IGNORE`），会自动补齐新表和默认设置；
- `countdowns.user_id` 列由应用首次请求时的**懒迁移**自动添加（见 `src/api.js` 的 `ensureMigration`），无需手动操作；
- 旧数据 `user_id` 为空，普通用户看不到；如需保留，可手动把旧数据归属到某个用户：
  ```sql
  UPDATE countdowns SET user_id = 1 WHERE user_id IS NULL;
  ```

## 常见问题

- **Git 集成构建报错「未检测到 Cloudflare 登录」**：构建命令没有配成 `npm run build:ci`，而是误用了 `npm run deploy` / `npm run deploy:pages`（这两个是本地命令，CI 里没有登录凭证）。把构建命令改为 `npm run build:ci` 即可。
- **CI 提示「database_id 尚未填写真实值」**：首次没在本地初始化数据库。先在本地登录并跑一次 `npm run deploy:pages`，脚本会创建 D1 并把真实 ID 写回 `wrangler.toml`，**提交该文件**后再 push。
- **Workers Builds 构建失败「Worker name 不匹配」**：Dashboard 里的 Worker 名称必须与 `wrangler.toml` 的 `name`（`countdown-days`）完全一致。
- **Pages 报 wrangler.toml「does not appear to be valid」**：说明仓库里的 `wrangler.toml` 缺少 `pages_build_output_dir`，被当成了 Worker 配置。默认配置已带该字段；若手动改过，请恢复为 Pages 格式（见文件顶部注释）。
- **页面加载失败 / 接口 500**：确认 D1 已绑定且变量名为 `DB`，并已执行 `schema.sql`。
- **改了封面类型但预览不对**：图片封面需要填写合法的 `https://` 图片地址。
- **开启了人机验证但注册失败**：需确认 Site Key / Secret Key 已配置正确；后台开启验证但未填密钥时会拒绝注册。
- **忘记管理员密码**：D1 使用 PBKDF2 哈希无法反推，可通过数据库直接删除该用户后重新注册（首个用户会成为管理员）：
  `npx wrangler d1 execute countdown-db --remote --command "DELETE FROM users WHERE username='管理员用户名'"`。
- **想清空某个用户的倒数日**：`npx wrangler d1 execute countdown-db --remote --command "DELETE FROM countdowns WHERE user_id=1"`。
