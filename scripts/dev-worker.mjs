/**
 * 本地以 Worker 模式开发：临时切换为 Worker 配置，启动 wrangler dev，
 * 退出时（Ctrl+C）自动恢复默认的 Pages 配置。
 */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, copyFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = join(ROOT, 'wrangler.toml');
const BACKUP = join(ROOT, 'wrangler.toml.dev-backup');
const DB_NAME = 'countdown-db';
const PROJECT_NAME = 'countdown-days';

function getDbId() {
  const text = readFileSync(CONFIG, 'utf8');
  const m = text.match(/database_id\s*=\s*"([^"]+)"/);
  return m ? m[1] : '00000000-0000-0000-0000-000000000000';
}

const dbId = getDbId();
const workerConfig = `name = "${PROJECT_NAME}"\nmain = "worker/index.js"\ncompatibility_date = "2025-06-01"\n\n[assets]\ndirectory = "./public"\n\n[[d1_databases]]\nbinding = "DB"\ndatabase_name = "${DB_NAME}"\ndatabase_id = "${dbId}"\n`;

copyFileSync(CONFIG, BACKUP);
writeFileSync(CONFIG, workerConfig, 'utf8');

let restored = false;
function restore() {
  if (restored) return;
  restored = true;
  if (existsSync(BACKUP)) {
    const original = readFileSync(BACKUP, 'utf8');
    if (original.trim()) writeFileSync(CONFIG, original, 'utf8');
    writeFileSync(BACKUP, '', 'utf8');
  }
}
process.on('exit', restore);
process.on('SIGINT', () => { restore(); process.exit(0); });
process.on('SIGTERM', () => { restore(); process.exit(0); });

const child = spawn('npx', ['wrangler', 'dev', '--local', '--persist-to', '.wrangler/state', '--port', '8787'], {
  cwd: ROOT,
  stdio: 'inherit',
  shell: false,
});
child.on('exit', (code) => { restore(); process.exit(code ?? 0); });
