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
├── scripts/deploy.mjs          # 智能部署脚本（自动创建/复用 D1）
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
├── wrangler.toml               # Worker 部署配置（部署脚本会临时切换）
└── package.json
```

## 准备工作（两种方式都需要）

```bash
cd countdown-app
npm install
npx wrangler login    # 或设置环境变量 CLOUDFLARE_API_TOKEN
```

**不需要手动创建 D1 数据库**——部署脚本会自动创建、写入 `database_id` 并完成绑定；后续部署会检测并复用已有数据库。

---

## 智能部署（自动创建 / 复用 D1）

`npm run deploy` 和 `npm run deploy:pages` 都走 `scripts/deploy.mjs`，它会：

1. 检查 Cloudflare 登录状态；
2. 查询 `countdown-db`：**不存在就自动创建，存在就直接复用**；
3. 把真实的 `database_id` 注入临时配置并完成 D1 绑定（无需手动填写）；
4. 对线上库执行 `schema.sql`（幂等，可重复运行）；
5. 首次创建数据库时自动导入示例数据，后续更新不重复导入；
6. 部署完成后恢复本地配置，并把真实 `database_id` 写回，方便本地开发。

所以你**只需一条命令**，首次和后续更新都适用。

> 手动模式（可选）：若想自己控制，可先 `npx wrangler d1 create countdown-db` 并把 ID 填进 `wrangler.toml`，再用 `npm run db:init:remote` + `wrangler deploy` / `wrangler pages deploy`。

---

## 方式一：部署为 Cloudflare Worker

一个 Worker 同时服务前端、API 和 D1，部署最简单。

```bash
npm run deploy        # 自动创建/复用 D1 → 建表 → 部署
```

部署完成后访问 Worker 的 `*.workers.dev` 域名即可，前端和 API 都在同一个 Worker 上。

本地开发：

```bash
npm run db:init       # 初始化本地 D1（首次）
npm run db:seed       # 可选：导入示例数据
npm run dev           # http://localhost:8787
```

---

## 方式二：部署为 Cloudflare Pages

Pages 托管前端，`functions/api/[[route]].js` 提供 API，两者在**同一个 Pages 项目**下。

```bash
npm run deploy:pages  # 自动创建/复用 D1 → 建表 → 绑定 → 部署
```

部署脚本会临时生成含 `pages_build_output_dir` 与 D1 绑定的配置来部署，因此**无需在 Dashboard 手动绑定 D1**。

`public/_routes.json` 已配置好，只有 `/api/*` 会触发 Functions，静态资源不额外计费。

本地开发：

```bash
npm run db:init
npm run dev:pages     # http://localhost:8788
```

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

```bash
# 本地开发：写入 .dev.vars 文件
REGISTRATION_ENABLED=true
TURNSTILE_ENABLED=true
TURNSTILE_SITE_KEY=0x...
TURNSTILE_SECRET_KEY=0x...

# 线上：wrangler secret put TURNSTILE_SECRET_KEY  等
```

> 刚部署完成时人机验证是关闭的，开箱即用；需要时再由管理员在后台开启。开启 Turnstile 前请先在 [Cloudflare Turnstile](https://dash.cloudflare.com/?to=/:account/turnstile) 创建站点并拿到密钥，前端才能渲染验证控件。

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

- **页面加载失败 / 接口 500**：确认 D1 已绑定且变量名为 `DB`，并已执行 `schema.sql`。
- **改了封面类型但预览不对**：图片封面需要填写合法的 `https://` 图片地址。
- **开启了人机验证但注册失败**：需确认 Site Key / Secret Key 已配置正确；后台开启验证但未填密钥时会拒绝注册。
- **忘记管理员密码**：D1 使用 PBKDF2 哈希无法反推，可通过数据库直接删除该用户后重新注册（首个用户会成为管理员）：
  `npx wrangler d1 execute countdown-db --remote --command "DELETE FROM users WHERE username='管理员用户名'"`。
- **想清空某个用户的倒数日**：`npx wrangler d1 execute countdown-db --remote --command "DELETE FROM countdowns WHERE user_id=1"`。
