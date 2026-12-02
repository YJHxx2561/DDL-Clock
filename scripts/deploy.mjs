/**
 * 部署 / 构建准备脚本 —— 同时支持本地命令行部署与 Cloudflare Git 集成 CI
 *
 * 设计原则（重要）：
 *   - 项目默认配置是「中性」的：既不含 pages_build_output_dir，也不含 main、
 *     更不含 D1 绑定。这样 Cloudflare Pages 不会把 wrangler.toml 当作配置源
 *     (source of truth)，Dashboard 里的 Bindings 加号保持可点，D1 由用户手动绑定。
 *   - CI 里只做「确保配置处于目标模式」这一件事，绝不部署、绝不碰数据库。
 *   - 只有本地 `npm run deploy`（Worker）才会临时切换成 Worker 配置再恢复。
 *
 * 用法：
 *   node scripts/deploy.mjs worker    # 本地：临时切 Worker 配置 → 部署 → 恢复
 *   node scripts/deploy.mjs pages     # 本地：Pages 部署（配置保持中性）
 *   node scripts/deploy.mjs ci        # CI 构建准备（build:ci，自动判定 worker/pages）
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

// 模式：显式参数优先；ci 模式根据环境推断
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

// 中性配置：Pages 用它，Dashboard 完全接管（输出目录、D1 绑定都在 Dashboard 配）
const NEUTRAL_CONFIG =
  '# Pages：构建输出目录与 D1 绑定均在 Cloudflare Dashboard 手动配置。\n' +
  `name = "${PROJECT_NAME}"\n` +
  'compatibility_date = "2025-06-01"\n';

// Worker 配置：临时用于本地 Worker 部署
const WORKER_CONFIG =
  '# 临时 Worker 部署配置（部署后自动恢复为中性配置）\n' +
  `name = "${PROJECT_NAME}"\n` +
  'main = "worker/index.js"\n\n' +
  '[assets]\n' +
  'directory = "./public"\n\n' +
  'compatibility_date = "2025-06-01"\n';

function makeConfig(targetMode) {
  return targetMode === 'worker' ? WORKER_CONFIG : NEUTRAL_CONFIG;
}

// 确保配置处于目标模式（幂等）
function ensureConfig(targetMode) {
  const current = existsSync(CONFIG_PATH) ? readFileSync(CONFIG_PATH, 'utf8') : '';
  const hasMain = /^\s*main\s*=/m.test(current);
  const hasOutputDir = /^\s*pages_build_output_dir\s*=/m.test(current);
  const hasD1 = /\[\[d1_databases\]\]/.test(current);

  const ok = targetMode === 'worker'
    ? hasMain && !hasOutputDir
    : !hasMain && !hasOutputDir && !hasD1; // 中性：三者都不能有

  if (!ok) {
    writeFileSync(CONFIG_PATH, makeConfig(targetMode), 'utf8');
    log(`已切换配置为 ${targetMode === 'worker' ? 'Worker' : '中性(Pages)'} 模式`);
  }
}

/* ============ CI 模式：只准备配置，不部署、不碰数据库 ============ */
if (process.argv[2] === 'ci') {
  const label = isPagesCI ? 'Cloudflare Pages Git 集成'
    : (isWorkersCI ? 'Cloudflare Workers Builds' : 'CI');
  log(`检测到 ${label} 构建环境`);
  ensureConfig(mode);
  if (mode === 'pages') {
    log('配置保持中性：输出目录与 D1 绑定由 Dashboard 管理，Bindings 保持可编辑');
  } else {
    log('已切换为 Worker 配置，由 wrangler deploy 接管部署');
  }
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
  ensureConfig(mode);
  log(`开始部署（${mode}）… D1 请确认已在 Dashboard 手动创建并以 DB 绑定`);
  if (mode === 'worker') {
    run(['deploy']);
  } else {
    // 本地 Pages 直接上传，输出目录用命令行参数指定，不写进 wrangler.toml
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
