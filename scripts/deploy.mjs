/**
 * 部署 / 构建准备脚本 —— 同时支持本地命令行部署与 Cloudflare Git 集成 CI
 *
 * 重要：本项目【不】在部署时创建或迁移数据库。
 * D1 数据库由用户在 Cloudflare Dashboard 手动创建、执行 schema.sql，
 * 并以变量名 DB 绑定到 Pages / Worker。此脚本不读写 database_id。
 *
 * 用法：
 *   node scripts/deploy.mjs worker    # 本地全自动部署为 Worker
 *   node scripts/deploy.mjs pages     # 本地全自动部署为 Pages
 *   node scripts/deploy.mjs ci        # CI 构建准备（由 build:ci 调用，自动判定 worker/pages）
 *
 * 运行模式：
 *   1. Pages Git 集成（CF_PAGES=1）：确保配置是 Pages 格式，不部署（Pages 平台接管），退出 0。
 *   2. Workers Builds（WORKERS_CI=1）：切换为 Worker 配置，不部署（wrangler deploy 接管），退出 0。
 *   3. 本地（无 CI 变量）：切换配置 → 部署 → 恢复配置。
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG_PATH = join(ROOT, 'wrangler.toml');
const BACKUP_PATH = join(ROOT, 'wrangler.toml.deploy-backup');
const PROJECT_NAME = 'countdown-days';

// 环境判定
const isPagesCI = process.env.CF_PAGES === '1' || !!process.env.CF_PAGES_URL;
const isWorkersCI = process.env.WORKERS_CI === '1';

// 模式：显式参数优先；ci 模式根据环境推断（默认按 Pages 处理）
let mode = process.argv[2];
if (mode === 'ci') mode = isWorkersCI && !isPagesCI ? 'worker' : 'pages';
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

// 生成对应模式的配置（均不含数据库绑定，D1 由 Dashboard 手动绑定）
function makeConfig(targetMode) {
  const compat = `compatibility_date = "2025-06-01"\n`;
  if (targetMode === 'worker') {
    return `name = "${PROJECT_NAME}"\nmain = "worker/index.js"\n\n[assets]\ndirectory = "./public"\n\n${compat}`;
  }
  return `name = "${PROJECT_NAME}"\npages_build_output_dir = "./public"\n\n${compat}`;
}

function ensureConfig(targetMode) {
  const current = existsSync(CONFIG_PATH) ? readFileSync(CONFIG_PATH, 'utf8') : '';
  const hasKey = targetMode === 'worker'
    ? /^\s*main\s*=/m.test(current) && !/^\s*pages_build_output_dir\s*=/m.test(current)
    : /^\s*pages_build_output_dir\s*=/m.test(current) && !/^\s*main\s*=/m.test(current);
  if (!hasKey) {
    writeFileSync(CONFIG_PATH, makeConfig(targetMode), 'utf8');
    log(`已写入 ${targetMode} 模式配置`);
  }
}

/* ============ CI 模式：只准备配置，不部署、不碰数据库 ============ */
if (process.argv[2] === 'ci') {
  const label = isPagesCI ? 'Cloudflare Pages Git 集成' : (isWorkersCI ? 'Cloudflare Workers Builds' : 'CI');
  log(`检测到 ${label} 构建环境`);
  ensureConfig(mode);
  log('数据库由 Dashboard 手动绑定（变量名 DB），脚本不自动建库/建表');
  log('构建准备完成，部署由 Cloudflare 平台接管 ✅');
  process.exit(0);
}

/* ============ 本地模式：切换配置 → 部署 → 恢复 ============ */
log('检查 Cloudflare 认证状态…');
const who = run(['whoami'], { capture: true });
if (!/Account ID|account_id|You are logged in/i.test(who) && !process.env.CLOUDFLARE_API_TOKEN) {
  console.error('未检测到 Cloudflare 登录。请先运行 `npx wrangler login` 或设置 CLOUDFLARE_API_TOKEN。');
  process.exit(1);
}

log(`生成本地 ${mode} 部署配置…`);
copyFileSync(CONFIG_PATH, BACKUP_PATH);
let deployed = false;
try {
  writeFileSync(CONFIG_PATH, makeConfig(mode), 'utf8');

  log(`开始部署（${mode}）… 数据库请确认已在 Dashboard 手动创建并以 DB 绑定`);
  if (mode === 'worker') {
    run(['deploy']);
  } else {
    run(['pages', 'deploy', 'public', '--project-name', PROJECT_NAME]);
  }
  deployed = true;
  log('部署完成 ✅');
} finally {
  // 恢复原始配置（保留注释）
  if (existsSync(BACKUP_PATH)) {
    writeFileSync(CONFIG_PATH, readFileSync(BACKUP_PATH, 'utf8'), 'utf8');
    writeFileSync(BACKUP_PATH, '', 'utf8');
  }
}

if (!deployed) process.exit(1);
