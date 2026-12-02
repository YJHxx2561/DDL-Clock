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
- **Git 集成部署**：Pages / Worker 均支持连 GitHub，push 即自动部署；D1 在 Dashboard 手动绑定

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

本项目提供**两种独立部署形态**，二选一即可，每种都自带前端 + API：

| 形态 | 入口 | Git 集成 | 特点 |
|------|------|----------|------|
| **Cloudflare Pages**（推荐） | `functions/api/[[route]].js` | ✅ Pages Git 集成 | 静态托管 + Functions |
| **Cloudflare Worker** | `worker/index.js` | ✅ Workers Builds | 单 Worker 托管全部 |

**推荐用 Git 集成部署**：连上 GitHub 仓库后，以后 `git push` 就会自动构建部署，无需每次敲命令。两种 Git 集成都已适配。

> **关于数据库（重要）**
> 本项目**不会在部署时自动创建或迁移数据库**，也不向 `wrangler.toml` 写入任何数据库信息。
> D1 数据库完全在 **Cloudflare Dashboard 手动创建、手动建表、手动绑定**（变量名固定为 `DB`）。
> 仓库里的 `wrangler.toml` 刻意保持为**最小中性配置**（只有 `name` 和 `compatibility_date`），
> 既不含 `pages_build_output_dir`，也不含 `main` / D1 绑定——这样任何人在自己账号下 clone
> 本项目都能部署，且 Dashboard 的绑定入口不会被配置文件锁定。

---

## ⚠️ 先搞清楚：为什么 Bindings 的「加号」是灰色 / 点不了

如果你的 Pages 项目 **Settings → Bindings** 里的 **Add** 加号是灰色禁用状态，通常是因为：

> 项目曾经用过**含 `pages_build_output_dir` 的 `wrangler.toml`** 部署过一次。
> 此时 Cloudflare 把该文件当作配置的 **source of truth**，于是 Dashboard 里的绑定配置被锁定、不可编辑。

本项目已经把 `wrangler.toml` 改成中性配置来解决这个问题。**如果你是被锁定的旧项目**，按下面顺序解锁：

1. 先把本仓库的最新代码 push 上去（新配置不含 `pages_build_output_dir`）。
2. 等 Pages **重新部署成功一次**——这一步会让 Cloudflare 知道不再由配置文件接管。
3. 再回到项目 **Settings → Bindings**，此时 **Add** 加号应恢复可点；若仍是灰色，刷新页面或重新登录 Dashboard 后再试。

> 新建的 Pages 项目从一开始就是可编辑的，不受此问题影响。

---

## 第 0 步（必做）：手动创建并绑定 D1 数据库

无论选 Pages 还是 Worker，都要先在 Dashboard 完成这一步。**只需做一次**。数据库的**名字可以任意**（不一定是 `countdown-db`），真正必须一致的是**绑定变量名 `DB`**。

### 1. 创建数据库

1. 打开 [Cloudflare Dashboard → Workers & Pages → D1](https://dash.cloudflare.com/?to=/:account/workers-and-pages/d1)。
2. 点击 **Create database**，名称随意（例如 `countdown-db`），区域随便选。
3. 创建完成后，进入该数据库 → **Console** 标签。

### 2. 建表

把仓库里 [`schema.sql`](./schema.sql) 的全部内容复制粘贴到 Console 输入框，点击执行。这会创建 `users` / `sessions` / `settings` / `countdowns` 四张表及默认设置。（可重复执行，语句均为幂等。）

### 3. 绑定数据库（变量名必须是 `DB`）

> 前提：Pages 项目已创建成功，且 **Bindings → Add** 加号可点（见上方解锁说明）。

- **Pages 项目**：项目 → **Settings** → **Bindings** → **Add** → **D1 database bindings**：
  - Variable name 填 `DB`（**必须完全一致，代码里读的是 `env.DB`**；数据库叫什么名字都无所谓）
  - D1 database 选你刚创建的库
  - 保存后必须 **Redeploy** 一次绑定才生效
  - 新版 Dashboard 入口是 **Settings → Bindings**；旧的 **Settings → Functions → D1 bindings** 已取消。
- **Worker 项目**：Worker → **Settings** → **Bindings** → **Add** → **D1 database**：
  - Variable name 填 `DB`
  - D1 database 选你刚创建的库

保存后即可。此后应用就能通过 `env.DB` 访问数据库。

> 首个注册的用户会自动成为管理员。建库建表完成后，打开站点注册第一个账号即可开始使用。

---

## 方式一（推荐）：Pages Git 集成

Pages 托管静态前端，`functions/api/[[route]].js` 提供 API，D1 用上面第 0 步绑定的 `DB`。

### 首次设置

1. 完成上面**第 0 步**（建库 + 建表 + 绑定 `DB`）。
2. 打开 [Cloudflare Dashboard → Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages)。
3. **Create** → **Pages** → **Connect to Git**，授权 GitHub，选中 `DDL-Clock` 仓库。
4. **Configure** 页面按如下填写：

   | 配置项 | 值 |
   |--------|-----|
   | Project name | `countdown-days`（或任意名字） |
   | Production branch | `main` |
   | Framework preset | **None** |
   | **Build command** | 留空即可（或填 `npm run build:ci`） |
   | **Build output directory** | `public` |
   | Root directory | 留空（仓库根目录） |

   > **Build output directory 必须在 Dashboard 填 `public`**：因为 `wrangler.toml` 刻意不含 `pages_build_output_dir`，Pages 需要从这里知道静态文件在哪。`build:ci` 检测到 `CF_PAGES=1` 后只保持配置为中性、以 0 退出；**不建库、不建表、不部署**——部署由 Pages 平台完成。

5. 点击 **Save and Deploy**。构建完成后访问 `*.pages.dev`。
6. 回到项目 **Settings → Bindings → Add → D1 database bindings**，按第 0 步绑定 `DB`；保存后 **Redeploy** 一次使绑定生效。

### 后续更新

```bash
git add . && git commit -m "..." && git push
```

Push 后 Pages 自动重新构建部署。

> `public/_routes.json` 已配置好，只有 `/api/*` 触发 Functions，静态资源不额外计费。

---

## 方式二：Workers Builds（Worker Git 集成）

一个 Worker 同时托管静态前端 + API。Cloudflare 在 CI 里自动注入部署凭证，默认执行 `wrangler deploy`。

### 首次设置

1. 完成上面**第 0 步**（建库 + 建表 + 绑定 `DB`）。
2. 打开 [Cloudflare Dashboard → Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages)。
3. **Create** → **Worker** → **Connect to Git**，选中 `DDL-Clock` 仓库。
4. 构建配置填写：

   | 配置项 | 值 |
   |--------|-----|
   | Worker name | `countdown-days`（**必须与 `wrangler.toml` 的 `name` 完全一致**，否则构建失败） |
   | Production branch | `main` |
   | Root directory | 留空 |
   | **Build command** | `npm run build:ci` |
   | **Deploy command** | `npx wrangler deploy`（默认值，无需修改） |

   > `build:ci` 检测到 `WORKERS_CI=1` 后，把 `wrangler.toml` 临时切换为 Worker 格式（`main` + `assets`）并以 0 退出；**不建库、不建表、不部署**。随后 Cloudflare 的 `wrangler deploy` 用这份配置部署。**部署命令保持默认，不要改成 `npm run deploy`。**

5. 在 **Settings → Variables and Secrets** 按需添加 Turnstile 等运行时变量（见「环境变量配置」）。
   - D1 绑定用第 0 步在 **Settings → Bindings** 手动添加的 `DB`，不在配置文件里。
6. 点击 **Save and Deploy**，访问 `*.workers.dev`。

### 后续更新

```bash
git add . && git commit -m "..." && git push
```

---

## 备选：本地命令行部署（不用 Git 集成）

本地部署同样不碰数据库（数据库仍由 Dashboard 管理）。`scripts/deploy.mjs` 负责检查登录、切换配置、部署、恢复配置。

```bash
npm install
npx wrangler login        # 或设置 CLOUDFLARE_API_TOKEN

npm run deploy            # 部署为 Worker
npm run deploy:pages      # 部署为 Pages
```

**本地开发**（使用本地模拟 D1，与线上无关，需先建本地表）：

```bash
npm run db:init           # 初始化本地 D1 表结构（首次）
npm run db:seed           # 可选：导入示例数据

npm run dev               # Pages 本地开发 → http://localhost:8788
npm run dev:worker        # Worker 本地开发 → http://localhost:8787（自动临时切换配置）
```

> 想用命令行对线上库建表，可在创建数据库后执行 `npm run db:init:remote`（需本地已登录且数据库已存在），这与 Dashboard Console 执行 `schema.sql` 二选一。

---

## 部署机制说明（原理）

`npm run build:ci` 调用的 `scripts/deploy.mjs` 读取 Cloudflare 注入的环境变量判定 CI 类型，**只准备配置，绝不碰数据库、绝不部署**：

| 环境 | 判定变量 | 动作 | 部署由谁完成 |
|------|----------|------|--------------|
| Pages Git 集成 | `CF_PAGES=1` | **保持配置为中性**（不写 `pages_build_output_dir`），让 Dashboard 接管绑定 | Pages 平台 |
| Workers Builds | `WORKERS_CI=1` | 切换为 Worker 配置 | `wrangler deploy` |
| 本地命令行 | 无 | 切换配置 + 部署 + 恢复 | 脚本 |

仓库里的 `wrangler.toml` 默认就是中性配置（只有 `name` + `compatibility_date`）。Pages 模式下脚本不会往里写任何锁定字段，所以 Dashboard 的 **Bindings** 始终可编辑，D1 由你手动绑定。

`wrangler.toml` 默认是中性配置（无 `pages_build_output_dir`、无 `main`、无 D1），Worker 相关命令按需临时切换，结束后自动恢复。**数据库绑定（`DB`）与 Pages 的构建输出目录都在 Dashboard 手动管理**，配置文件与脚本都不包含 `database_id`，因此 CI 环境无需任何数据库权限，Dashboard 的 Bindings 也不会被锁定。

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
- **Pages 里 Bindings 的「加号」灰色 / 点不了**：通常是因为项目曾用含 `pages_build_output_dir` 的 `wrangler.toml` 部署过，被 Cloudflare 当作配置源锁定了 Dashboard。本项目现已改为中性配置——把最新代码 push 上去、等 Pages 重新部署成功后，加号即恢复可点（详见「⚠️ 先搞清楚」一节）。
- **Pages 里找不到 D1 绑定入口**：新版 Dashboard 路径是项目 → **Settings** → **Bindings** → **Add** → **D1 database bindings**；旧的 **Settings → Functions → D1 bindings** 已取消，不要按旧路径找。前提是 Pages 项目已成功创建、且账号下已有 D1 数据库。
- **Pages 构建提示找不到输出目录**：因为 `wrangler.toml` 不含 `pages_build_output_dir`，必须在 Dashboard 的构建设置里把 **Build output directory** 填为 `public`。
- **接口报 `DB` 未定义 / 500**：数据库没绑定或绑定名不对。按「第 0 步」在 Dashboard 创建 D1、执行 `schema.sql`、并以变量名 `DB` 绑定到项目；Pages 和 Worker 现在都在 **Settings → Bindings → Add → D1 database bindings**。绑定后需 Redeploy 才生效。
- **Workers Builds 构建失败「Worker name 不匹配」**：Dashboard 里的 Worker 名称必须与 `wrangler.toml` 的 `name`（`countdown-days`）完全一致。
- **Pages 报 wrangler.toml「does not appear to be valid」**：说明仓库里的 `wrangler.toml` 缺少 `pages_build_output_dir`，被当成了 Worker 配置。默认配置已带该字段；若手动改过，请恢复为 Pages 格式（见文件顶部注释）。
- **页面加载失败 / 接口 500**：确认 D1 已绑定且变量名为 `DB`，并已执行 `schema.sql`。
- **改了封面类型但预览不对**：图片封面需要填写合法的 `https://` 图片地址。
- **开启了人机验证但注册失败**：需确认 Site Key / Secret Key 已配置正确；后台开启验证但未填密钥时会拒绝注册。
- **忘记管理员密码**：D1 使用 PBKDF2 哈希无法反推，可通过数据库直接删除该用户后重新注册（首个用户会成为管理员）：
  `npx wrangler d1 execute countdown-db --remote --command "DELETE FROM users WHERE username='管理员用户名'"`。
- **想清空某个用户的倒数日**：`npx wrangler d1 execute countdown-db --remote --command "DELETE FROM countdowns WHERE user_id=1"`。
