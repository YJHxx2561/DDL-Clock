/**
 * 认证与加密工具 —— 使用 Web Crypto API，兼容 Cloudflare Workers / Pages Functions。
 * 密码用 PBKDF2-SHA256 加盐派生；Session 为随机 token 存库，Cookie HttpOnly。
 */

const encoder = new TextEncoder();
const SESSION_COOKIE = 'countdown_session';
const SESSION_DAYS = 30;

function toHex(buf) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function randomHex(bytes = 16) {
  return toHex(crypto.getRandomValues(new Uint8Array(bytes)));
}

/** PBKDF2 派生密码哈希 */
async function derivePassword(password, salt) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: encoder.encode(salt), iterations: 100000, hash: 'SHA-256' },
    key,
    256
  );
  return toHex(bits);
}

export async function hashPassword(password) {
  const salt = randomHex(16);
  return { salt, hash: await derivePassword(password, salt) };
}

export async function verifyPassword(password, salt, expectedHash) {
  const actual = await derivePassword(password, salt);
  // 恒定时间比较
  if (actual.length !== expectedHash.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expectedHash[i];
  return diff === 0;
}

/** 创建会话并写入 D1，返回 Set-Cookie 值 */
export async function createSession(db, userId) {
  const token = randomHex(32);
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  await db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)')
    .bind(token, userId, expires).run();
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`;
}

/** 清除当前会话（删除数据库记录） */
export async function destroySession(db, request) {
  const token = getCookie(request, SESSION_COOKIE);
  if (token) await db.prepare('DELETE FROM sessions WHERE token = ?').bind(token).run();
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export function getCookie(request, name) {
  const raw = request.headers.get('Cookie') || '';
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) return part.slice(idx + 1).trim();
  }
  return null;
}

/** 根据请求中的 session cookie 解析当前用户，过期则清理并返回 null */
export async function currentUser(db, request) {
  const token = getCookie(request, SESSION_COOKIE);
  if (!token) return null;
  const now = new Date().toISOString();
  const row = await db.prepare(
    'SELECT u.id, u.username, u.role FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > ?'
  ).bind(token, now).first();
  if (!row) {
    await db.prepare('DELETE FROM sessions WHERE token = ?').bind(token).run();
    return null;
  }
  return row;
}

export function isAdmin(user) {
  return !!user && user.role === 'admin';
}
