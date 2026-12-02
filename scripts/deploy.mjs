/**
 * 部署 / 构建准备脚本 —— 同时支持本地命令行部署与 Cloudflare Git 集成 CI
 *
 * 用法：
 *   node scripts/deploy.mjs worker    # 本地：全自动部署为 Worker
 *   node scripts/deploy.mjs pages     # 本地：全自动部署为 Pages
 *   node scripts/deploy.mjs ci        # CI 内部使用（由 build 脚本调用，自动判定 worker/pages）
 *
 * 运行模式判定（优先级从高到低）：
 *   1. Pages Git 集成（CF_PAGES=1）：
 *        只生成 Pages 配置并执行远程建表，不做任何 wrangler deploy
 *        —— Pages 平台会自己完成部署，构建命令里再部署会导致认证失败。
 *   2. Workers Builds（WORKERS_CI=1）：
 *        只执行远程建表，不做部署 —— Cloudflare 会自动执行 deploy command（wrangler deploy）。
 *   3. 本地（无 CI 变量）：
 *        全自动：检查认证 → 建库/复用 → 建表 → wrangler deploy → 恢复配置。
 *
 * D1 建库需要写权限，CI 的自动 token 不一定具备，因此：
 *   - 首次请先在【本地】执行一次 npm run deploy 或 npm run deploy:pages 完成建库；
 *   - 之后 CI 会复用已存在的数据库，只会幂等执行 schema.sql。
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

// 环境判定
const isPagesCI = process.env.CF_PAGES === '1' || !!process.env.CF_PAGES_URL;
const isWorkersCI = process.env.WORKERS_CI === '1';

// 模式：显式参数优先；ci 模式根据环境推断
let mode = process.argv[2];
if (mode === 'ci') mode = isPagesCI ? 'pages' : 'worker';
if (mode !== 'worker' && mode !== 'pages') {
  console.error('用法: node scripts/deploy.mjs <worker|pages|ci>');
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
function warn(msg) { console.warn(`\n⚠ ${msg}`); }

// 生成 wrangler.toml 内容
function makeConfig(targetMode, dbId) {
  const common = `compatibility_date = "2025-06-01"\n\n[[d1_databases]]\nbinding = "DB"\ndatabase_name = "${DB_NAME}"\ndatabase_id = "${dbId}"\n`;
  if (targetMode === 'worker') {
    return `name = "${PROJECT_NAME}"\nmain = "worker/index.js"\n\n[assets]\ndirectory = "./public"\nbinding = "ASSETS"\n\n${common}`;
  }
  return `name = "${PROJECT_NAME}"\npages_build_output_dir = "./public"\n\n${common}`;
}

// 读取当前配置里的 database_id（CI 里直接用，不再查询/创建数据库）
function getConfiguredDbId() {
  const text = existsSync(CONFIG_PATH) ? readFileSync(CONFIG_PATH, 'utf8') : '';
  const m = text.match(/database_id\s*=\s*"([^"]+)"/);
  return m ? m[1] : null;
}

/* ============ CI 模式：只准备配置 + 建表，不部署 ============ */
if (isPagesCI || isWorkersCI) {
  const label = isPagesCI ? 'Cloudflare Pages Git 集成' : 'Cloudflare Workers Builds';
  log(`检测到 ${label} CI 环境`);

  let dbId = getConfiguredDbId();
  if (!dbId || dbId === '00000000-0000-0000-0000-000000000000') {
    warn('wrangler.toml 中的 database_id 尚未填写真实值。');
    console.log('  请先在【本地】执行一次 npm run deploy（或 npm run deploy:pages）完成首次建库，');
    console.log('  脚本会自动把真实 database_id 写回并提交。CI 环境无法创建数据库。');
    process.exit(1);
  }
  log(`使用已配置的数据库：${dbId}`);

  // CI 里覆盖生成本模式所需配置（Pages 必须有 pages_build_output_dir，否则被判为无效而跳过）
  const desired = makeConfig(mode, dbId);
  const current = existsSync(CONFIG_PATH) ? readFileSync(CONFIG_PATH, 'utf8') : '';
  if (current !== desired) {
    writeFileSync(CONFIG_PATH, desired, 'utf8');
    log(`已写入 ${mode} 模式配置（含 D1 绑定）`);
  }

  // 幂等建表：CREATE TABLE IF NOT EXISTS，可重复执行
  log('确保远程数据库结构就绪…');
  try {
    run(['d1', 'execute', DB_NAME, '--remote', '--file=schema.sql']);
    log('数据库结构确认完成 ✅');
  } catch {
    warn('建表命令未成功（可能 token 权限不足），请确认本地已执行过 npm run db:init:remote。');
  }

  log('CI 准备完成，部署由 Cloudflare 平台接管 ✅');
  process.exit(0);
}

/* ============ 本地模式：全自动部署 ============ */
log('检查 Cloudflare 认证状态…');
const who = run(['whoami'], { capture: true });
if (!/Account ID|account_id|You are logged in/i.test(who) && !process.env.CLOUDFLARE_API_TOKEN) {
  console.error('未检测到 Cloudflare 登录。请先运行 `npx wrangler login` 或设置 CLOUDFLARE_API_TOKEN。');
  process.exit(1);
}

// 查询或创建 D1 数据库
log(`查询 D1 数据库「${DB_NAME}」…`);
let dbId = null;
const listRaw = run(['d1', 'list', '--json'], { capture: true });
try {
  const parsed = JSON.parse(listRaw);
  const found = (Array.isArray(parsed) ? parsed : parsed.result || []).find((db) => db.name === DB_NAME);
  if (found) dbId = found.uuid || found.id;
} catch {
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
    log(`数据库已创建：${dbId}`);
  } else {
    const fallback = run(['d1', 'list', '--json'], { capture: true });
    try {
      const parsed = JSON.parse(fallback);
      const found = (Array.isArray(parsed) ? parsed : parsed.result || []).find((db) => db.name === DB_NAME);
      if (found) dbId = found.uuid || found.id;
    } catch { /* ignore */ }
  }
  if (!dbId) {
    console.error('无法获取数据库 ID，请手动执行 `npx wrangler d1 create ' + DB_NAME + '`。');
    process.exit(1);
  }
}

// 生成本地部署配置并备份原配置
log(`生成 ${mode} 模式配置…`);
const config = makeConfig(mode, dbId);
copyFileSync(CONFIG_PATH, BACKUP_PATH);
let deployed = false;
try {
  writeFileSync(CONFIG_PATH, config, 'utf8');

  log('初始化远程数据库结构…');
  run(['d1', 'execute', DB_NAME, '--remote', '--file=schema.sql']);

  log(`开始部署（${mode}）…`);
  if (mode === 'worker') {
    run(['deploy']);
  } else {
    run(['pages', 'deploy', 'public', '--project-name', PROJECT_NAME]);
  }
  deployed = true;
  log('部署完成 ✅');
} finally {
  // 恢复用户原始配置形态，但写入真实 database_id 方便本地开发与 Git 集成
  const original = readFileSync(BACKUP_PATH, 'utf8');
  const restored = /database_id\s*=\s*"[^"]+"/.test(original)
    ? original.replace(/database_id\s*=\s*"[^"]+"/, `database_id = "${dbId}"`)
    : original;
  writeFileSync(CONFIG_PATH, restored, 'utf8');
  writeFileSync(BACKUP_PATH, '', 'utf8');
}

if (!deployed) process.exit(1);
