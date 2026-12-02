-- ============ 用户表 ============
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_login TEXT
);

-- ============ 会话表（token 存于 HttpOnly Cookie） ============
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

-- ============ 系统设置表（管理员可配置，环境变量可覆盖） ============
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT ''
);

-- 默认设置（INSERT OR IGNORE 保证不覆盖管理员已有配置）
INSERT OR IGNORE INTO settings (key, value) VALUES
  ('registration_enabled', 'true'),
  ('turnstile_enabled', 'false'),
  ('turnstile_site_key', ''),
  ('turnstile_secret_key', '');

-- ============ 倒数日数据表（user_id 归属用户，NULL 兼容旧数据） ============
CREATE TABLE IF NOT EXISTS countdowns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  target_date TEXT NOT NULL,
  cover_type TEXT NOT NULL DEFAULT 'gradient',
  cover_value TEXT NOT NULL DEFAULT 'aurora',
  emoji TEXT NOT NULL DEFAULT '📅',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 常用查询索引
CREATE INDEX IF NOT EXISTS idx_countdowns_target_date ON countdowns(target_date);
CREATE INDEX IF NOT EXISTS idx_countdowns_created_at ON countdowns(created_at);
CREATE INDEX IF NOT EXISTS idx_countdowns_user ON countdowns(user_id);
