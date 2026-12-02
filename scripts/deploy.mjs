/**
 * 智能部署脚本 —— 自动创建并绑定 D1，幂等部署
 *
 * 用法：
 *   node scripts/deploy.mjs worker    # 部署为 Cloudflare Worker
 *   node scripts/deploy.mjs pages     # 部署为 Cloudflare Pages
 *
 * 行为：
 *  1. 检查 wrangler 登录 / CLOUDFLARE_API_TOKEN
 *  2. 查询名为 countdown-db 的 D1 数据库：不存在则创建，存在则复用
 *  3. 拿到真实 database_id 后，按部署模式生成对应的 wrangler.toml
 *     （Worker: main + assets；Pages: pages_build_output_dir + functions）
 *  4. 对远程数据库执行 schema.sql（幂等，使用 CREATE TABLE IF NOT EXISTS）
 *  5. 首次创建数据库时可选导入示例数据，后续更新不会重复导入
 *  6. 执行部署，完成后恢复原始 wrangler.toml
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG_PATH = join(ROOT, 'wrangler.toml');
const BACKUP_PATH = join(ROOT, 'wrangler.toml.deploy-backup');
const DB_NAME = 'countdown-db';
const PROJECT_NAME = 'countdown-days';

const mode = process.argv[2];
if (mode !== 'worker' && mode !== 'pages') {
  console.error('用法: node scripts/deploy.mjs <worker|pages>');
  process.exit(1);
}

function run(args, { capture = false } = {}) {
  try {
    const result = execFileSync('npx', ['wrangler', ...args], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    });
    return typeof result === 'string' ? result : '';
  } catch (err) {
    if (capture) return '';
    throw err;
  }
}

function log(msg) { console.log(`\n▶ ${msg}`); }

// 1. 检查认证状态
log('检查 Cloudflare 认证状态…');
const who = run(['whoami'], { capture: true });
if (!/Account ID|account_id|You are logged in/i.test(who) && !process.env.CLOUDFLARE_API_TOKEN) {
  console.error('未检测到 Cloudflare 登录。请先运行 `npx wrangler login` 或设置 CLOUDFLARE_API_TOKEN。');
  process.exit(1);
}

// 2. 查询或创建 D1 数据库
log(`查询 D1 数据库「${DB_NAME}」…`);
let dbId = null;
let isNewDb = false;
const listRaw = run(['d1', 'list', '--json'], { capture: true });
try {
  const parsed = JSON.parse(listRaw);
  const found = (Array.isArray(parsed) ? parsed : parsed.result || []).find(
    (db) => db.name === DB_NAME
  );
  if (found) dbId = found.uuid || found.id;
} catch {
  // 解析失败时再尝试按文本匹配
  const match = listRaw.match(new RegExp(`${DB_NAME}[\\s\\S]*?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})`, 'i'));
  if (match) dbId = match[1];
}

if (dbId) {
  log(`复用已有数据库：${dbId}`);
} else {
  log('未找到数据库，正在创建…');
  const created = run(['d1', 'create', DB_NAME, '--json'], { capture: true });
  const match = created.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
  if (match) {
    dbId = match[1];
    isNewDb = true;
    log(`数据库已创建：${dbId}`);
  } else {
    // 非 JSON 输出也尝试解析
    const fallback = run(['d1', 'list', '--json'], { capture: true });
    try {
      const parsed = JSON.parse(fallback);
      const found = (Array.isArray(parsed) ? parsed : parsed.result || []).find((db) => db.name === DB_NAME);
      if (found) { dbId = found.uuid || found.id; isNewDb = true; }
    } catch { /* ignore */ }
  }
  if (!dbId) {
    console.error('无法获取数据库 ID，请手动执行 `npx wrangler d1 create ' + DB_NAME + '`。');
    process.exit(1);
  }
}

// 3. 按模式生成配置
log(`生成 ${mode} 模式配置…`);
const common = `compatibility_date = "2024-11-01"\n\n# bindings 由部署脚本注入真实 database_id\n[[d1_databases]]\nbinding = "DB"\ndatabase_name = "${DB_NAME}"\ndatabase_id = "${dbId}"\n`;
let config;
if (mode === 'worker') {
  config = `name = "${PROJECT_NAME}"\nmain = "worker/index.js"\n\n[assets]\ndirectory = "./public"\nbinding = "ASSETS"\n\n${common}`;
} else {
  config = `name = "${PROJECT_NAME}"\npages_build_output_dir = "./public"\n\n${common}`;
}

// 备份原始配置，确保无论如何都能恢复
copyFileSync(CONFIG_PATH, BACKUP_PATH);
let deployed = false;
try {
  writeFileSync(CONFIG_PATH, config, 'utf8');

  // 4. 远程执行 schema（幂等：CREATE TABLE IF NOT EXISTS + INSERT OR IGNORE）
  log('初始化远程数据库结构…');
  run(['d1', 'execute', DB_NAME, '--remote', '--file=schema.sql']);

  // 说明：倒数日数据现按用户隔离，不再自动导入无归属的示例数据；
  // 旧库缺少 user_id 列时，由 API 层的懒迁移自动补齐（见 src/api.js ensureMigration）。

  // 5. 部署
  log(`开始部署（${mode}）…`);
  if (mode === 'worker') {
    run(['deploy']);
  } else {
    run(['pages', 'deploy', 'public', '--project-name', PROJECT_NAME]);
  }
  deployed = true;
  log('部署完成 ✅');
} finally {
  // 恢复原始配置（保留已注入的真实 database_id，方便本地开发）
  const restored = readFileSync(BACKUP_PATH, 'utf8').replace(
    /database_id\s*=\s*"[^"]*"/,
    `database_id = "${dbId}"`
  );
  writeFileSync(CONFIG_PATH, restored, 'utf8');
  writeFileSync(BACKUP_PATH, '', 'utf8');
}

if (!deployed) process.exit(1);
