/**
 * 系统设置 —— 环境变量优先，数据库（管理员后台配置）次之。
 *
 * 支持的环境变量：
 *   REGISTRATION_ENABLED     是否开放注册（true/false）
 *   TURNSTILE_ENABLED        是否开启人机验证（true/false）
 *   TURNSTILE_SITE_KEY       Turnstile 站点公钥
 *   TURNSTILE_SECRET_KEY     Turnstile 密钥
 *
 * 默认：开放注册 = true，人机验证 = false（刚部署时不启用 Turnstile，由管理员自行开启）。
 */

const DEFAULTS = {
  registration_enabled: 'true',
  turnstile_enabled: 'false',
  turnstile_site_key: '',
  turnstile_secret_key: '',
};

const ENV_MAP = {
  registration_enabled: 'REGISTRATION_ENABLED',
  turnstile_enabled: 'TURNSTILE_ENABLED',
  turnstile_site_key: 'TURNSTILE_SITE_KEY',
  turnstile_secret_key: 'TURNSTILE_SECRET_KEY',
};

function bool(value) {
  return String(value).toLowerCase() === 'true';
}

/** 读取全部设置（已合并默认值与环境变量覆盖） */
export async function getSettings(db, env = {}) {
  const result = { ...DEFAULTS };
  try {
    const { results } = await db.prepare('SELECT key, value FROM settings').all();
    for (const row of results || []) result[row.key] = row.value;
  } catch { /* 表不存在时用默认值 */ }
  for (const [key, envName] of Object.entries(ENV_MAP)) {
    if (env[envName] !== undefined && env[envName] !== '') result[key] = String(env[envName]);
  }
  return result;
}

/** 读取单项设置的布尔值 */
export async function getBool(db, env, key) {
  const settings = await getSettings(db, env);
  return bool(settings[key]);
}

/** 管理员更新设置（只接受白名单键） */
export async function updateSettings(db, updates) {
  const allowed = ['registration_enabled', 'turnstile_enabled', 'turnstile_site_key', 'turnstile_secret_key'];
  for (const key of allowed) {
    if (Object.prototype.hasOwnProperty.call(updates, key)) {
      const value = String(updates[key] ?? '');
      await db.prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
      ).bind(key, value).run();
    }
  }
}

/** 返回公开给前端的配置（绝不包含 secret） */
export async function publicConfig(db, env) {
  const s = await getSettings(db, env);
  return {
    registrationEnabled: bool(s.registration_enabled),
    turnstileEnabled: bool(s.turnstile_enabled),
    turnstileSiteKey: s.turnstile_site_key,
  };
}

/** 服务端校验 Turnstile token。未开启或缺少密钥时返回 true（不阻塞）。 */
export async function verifyTurnstile(db, env, token, request) {
  const s = await getSettings(db, env);
  if (!bool(s.turnstile_enabled)) return { ok: true, skipped: true };
  if (!s.turnstile_secret_key) return { ok: false, error: '管理员尚未配置 Turnstile 密钥' };
  if (!token) return { ok: false, error: '请完成人机验证' };

  const remoteip = request.headers.get('CF-Connecting-IP') || '';
  try {
    const form = new URLSearchParams({ secret: s.turnstile_secret_key, response: token });
    if (remoteip) form.append('remoteip', remoteip);
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: form,
    });
    const data = await res.json();
    return data.success
      ? { ok: true }
      : { ok: false, error: '人机验证失败，请重试' };
  } catch {
    return { ok: false, error: '人机验证服务暂不可用' };
  }
}
