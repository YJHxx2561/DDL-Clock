/**
 * 倒数日 API —— 共享业务逻辑，Worker 与 Pages Functions 复用。
 * 包含：认证、用户管理、系统设置、Turnstile、倒数日 CRUD（按用户隔离）。
 */

import {
  hashPassword, verifyPassword, createSession, destroySession,
  currentUser, isAdmin,
} from './auth.js';
import {
  getSettings, publicConfig, verifyTurnstile, updateSettings, getBool,
} from './settings.js';

const COVER_TYPES = ['gradient', 'image', 'color'];

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Max-Age': '86400',
  };
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders(), ...headers },
  });
}
function ok(data, status = 200, headers = {}) { return json({ success: true, data }, status, headers); }
function fail(message, status = 400) { return json({ success: false, error: message }, status); }

function todayUTC() { return new Date().toISOString().slice(0, 10); }

function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function diffDays(target, from) {
  const a = Date.parse(`${target}T00:00:00Z`);
  const b = Date.parse(`${from}T00:00:00Z`);
  return Math.round((a - b) / 86400000);
}

function sanitizeEvent(body, partial = false) {
  const errors = [];
  const value = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(body, k);

  if (!partial || has('title')) {
    if (typeof body.title !== 'string' || !body.title.trim()) errors.push('标题不能为空');
    else if (body.title.trim().length > 100) errors.push('标题不能超过 100 个字符');
    else value.title = body.title.trim();
  }
  if (!partial || has('description')) {
    const desc = body.description == null ? '' : body.description;
    if (typeof desc !== 'string') errors.push('描述必须是字符串');
    else if (desc.length > 300) errors.push('描述不能超过 300 个字符');
    else value.description = desc.trim();
  }
  if (!partial || has('target_date')) {
    if (!isValidDate(body.target_date)) errors.push('日期格式必须是 YYYY-MM-DD 且为有效日期');
    else value.target_date = body.target_date;
  }
  if (!partial || has('cover_type')) {
    const type = body.cover_type == null ? 'gradient' : body.cover_type;
    if (!COVER_TYPES.includes(type)) errors.push(`封面类型必须是 ${COVER_TYPES.join(' / ')} 之一`);
    else value.cover_type = type;
  }
  if (!partial || has('cover_value')) {
    const v = body.cover_value == null ? 'aurora' : body.cover_value;
    if (typeof v !== 'string' || v.length > 500) errors.push('封面值不合法');
    else value.cover_value = v.trim();
  }
  if (!partial || has('emoji')) {
    const emoji = body.emoji == null ? '📅' : body.emoji;
    if (typeof emoji !== 'string' || [...emoji].length > 8) errors.push('Emoji 不合法');
    else value.emoji = emoji.trim() || '📅';
  }
  return { value, errors };
}

async function readBody(request) {
  try { return await request.json(); } catch { return null; }
}

/** 懒迁移：为旧库补 user_id 列（幂等，执行一次后缓存） */
let migrated = false;
async function ensureMigration(db) {
  if (migrated) return;
  try {
    const info = await db.prepare('PRAGMA table_info(countdowns)').all();
    const columns = (info.results || []).map((c) => c.name);
    if (!columns.includes('user_id')) {
      await db.prepare('ALTER TABLE countdowns ADD COLUMN user_id INTEGER').run();
    }
    migrated = true;
  } catch { /* 忽略，主键结构正常时无需迁移 */ }
}

/**
 * 主入口
 * @returns {Response|null} 非 API 路径返回 null
 */
export async function handleApiRequest(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders() });
  if (!path.startsWith('/api/')) return null;

  const db = env?.DB;
  if (!db) return fail('D1 数据库未绑定，请检查配置', 500);

  try {
    await ensureMigration(db);
    const user = await currentUser(db, request);

    // ---------- 公开接口 ----------
    if (path === '/api/health' && request.method === 'GET') {
      let dbOk = true;
      try { await db.prepare('SELECT 1').first(); } catch { dbOk = false; }
      return ok({ status: 'ok', db: dbOk ? 'connected' : 'error', time: new Date().toISOString() });
    }

    // 站点公开配置（前端据此决定是否显示注册、是否渲染 Turnstile）
    if (path === '/api/config' && request.method === 'GET') {
      return ok(await publicConfig(db, env));
    }

    // 当前登录用户
    if (path === '/api/auth/me' && request.method === 'GET') {
      if (!user) return fail('未登录', 401);
      return ok(user);
    }

    // 注册
    if (path === '/api/auth/register' && request.method === 'POST') {
      if (!(await getBool(db, env, 'registration_enabled'))) return fail('注册功能已关闭', 403);

      const body = await readBody(request);
      if (!body || typeof body !== 'object') return fail('请求体必须是 JSON 对象');
      const username = String(body.username || '').trim();
      const password = String(body.password || '');

      if (username.length < 2 || username.length > 32) return fail('用户名长度需为 2-32 个字符');
      if (!/^[\w\u4e00-\u9fa5.-]+$/.test(username)) return fail('用户名只能包含字母、数字、中文、点、下划线和连字符');
      if (password.length < 6 || password.length > 128) return fail('密码长度需为 6-128 个字符');

      // Turnstile（默认关闭，管理员可开启）
      const check = await verifyTurnstile(db, env, body.turnstileToken, request);
      if (!check.ok) return fail(check.error || '人机验证失败', 400);

      const dup = await db.prepare('SELECT id FROM users WHERE username = ?').bind(username).first();
      if (dup) return fail('用户名已被占用', 409);

      // 首个注册用户自动成为管理员
      const count = await db.prepare('SELECT COUNT(*) AS c FROM users').first();
      const role = count && count.c === 0 ? 'admin' : 'user';

      const { salt, hash } = await hashPassword(password);
      await db.prepare('INSERT INTO users (username, password_hash, salt, role) VALUES (?, ?, ?, ?)')
        .bind(username, hash, salt, role).run();
      const created = await db.prepare('SELECT id, username, role FROM users WHERE username = ?').bind(username).first();

      const setCookie = await createSession(db, created.id);
      return ok({ ...created, isAdmin: role === 'admin' }, 201, { 'Set-Cookie': setCookie });
    }

    // 登录
    if (path === '/api/auth/login' && request.method === 'POST') {
      const body = await readBody(request);
      if (!body || typeof body !== 'object') return fail('请求体必须是 JSON 对象');
      const username = String(body.username || '').trim();
      const password = String(body.password || '');

      const row = await db.prepare('SELECT * FROM users WHERE username = ?').bind(username).first();
      if (!row || !(await verifyPassword(password, row.salt, row.password_hash))) {
        return fail('用户名或密码错误', 401);
      }

      await db.prepare('UPDATE users SET last_login = datetime("now") WHERE id = ?').bind(row.id).run();
      const setCookie = await createSession(db, row.id);
      return ok({ id: row.id, username: row.username, role: row.role, isAdmin: row.role === 'admin' }, 200, { 'Set-Cookie': setCookie });
    }

    // 登出
    if (path === '/api/auth/logout' && request.method === 'POST') {
      const setCookie = await destroySession(db, request);
      return ok({ loggedOut: true }, 200, { 'Set-Cookie': setCookie });
    }

    // ---------- 管理员接口 ----------
    if (path.startsWith('/api/admin/')) {
      if (!isAdmin(user)) return fail('需要管理员权限', 403);

      // 读取设置
      if (path === '/api/admin/settings' && request.method === 'GET') {
        return ok(await getSettings(db, env));
      }
      // 更新设置
      if (path === '/api/admin/settings' && request.method === 'PUT') {
        const body = await readBody(request);
        if (!body || typeof body !== 'object') return fail('请求体必须是 JSON 对象');
        await updateSettings(db, body);
        return ok(await getSettings(db, env));
      }
      // 用户列表
      if (path === '/api/admin/users' && request.method === 'GET') {
        const { results } = await db.prepare(
          'SELECT id, username, role, created_at, last_login FROM users ORDER BY id ASC'
        ).all();
        return ok({ items: results || [] });
      }
      // 修改用户角色
      const userMatch = path.match(/^\/api\/admin\/users\/(\d+)$/);
      if (userMatch && request.method === 'PUT') {
        const id = Number(userMatch[1]);
        const body = await readBody(request);
        if (!body || !['admin', 'user'].includes(body.role)) return fail('角色必须是 admin 或 user');
        const target = await db.prepare('SELECT id, role FROM users WHERE id = ?').bind(id).first();
        if (!target) return fail('用户不存在', 404);
        if (id === user.id && body.role !== 'admin') return fail('不能取消自己的管理员权限');
        await db.prepare('UPDATE users SET role = ? WHERE id = ?').bind(body.role, id).run();
        return ok({ id, role: body.role });
      }
      // 删除用户（连同其倒数日与会话）
      if (userMatch && request.method === 'DELETE') {
        const id = Number(userMatch[1]);
        if (id === user.id) return fail('不能删除当前登录的账号');
        await db.prepare('DELETE FROM countdowns WHERE user_id = ?').bind(id).run();
        await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id).run();
        const info = await db.prepare('DELETE FROM users WHERE id = ?').bind(id).run();
        if (!Number(info.meta?.changes ?? info.changes ?? 0)) return fail('用户不存在', 404);
        return ok({ id, deleted: true });
      }
    }

    // ---------- 倒数日接口（需登录） ----------
    if (path.startsWith('/api/events')) {
      if (!user) return fail('请先登录', 401);

      if (path === '/api/events' && request.method === 'GET') {
        const viewAll = isAdmin(user) && url.searchParams.get('scope') === 'all';
        const filter = url.searchParams.get('filter') || 'all';
        const sort = url.searchParams.get('sort') || 'date_asc';
        const today = url.searchParams.get('today') || todayUTC();

        let sql = 'SELECT c.*, u.username FROM countdowns c LEFT JOIN users u ON u.id = c.user_id';
        const where = [];
        const binds = [];
        if (!viewAll) { where.push('c.user_id = ?'); binds.push(user.id); }
        if (filter === 'upcoming') { where.push('c.target_date >= ?'); binds.push(today); }
        else if (filter === 'past') { where.push('c.target_date < ?'); binds.push(today); }
        if (where.length) sql += ' WHERE ' + where.join(' AND ');

        const sortMap = {
          date_asc: 'c.target_date ASC', date_desc: 'c.target_date DESC',
          created_desc: 'c.created_at DESC', title: 'c.title COLLATE NOCASE ASC',
        };
        sql += ` ORDER BY ${sortMap[sort] || sortMap.date_asc}`;

        const stmt = db.prepare(sql);
        const { results } = binds.length ? await stmt.bind(...binds).all() : await stmt.all();
        const items = (results || []).map((row) => ({ ...row, days: diffDays(row.target_date, today) }));
        return ok({ items, today, total: items.length });
      }

      if (path === '/api/events' && request.method === 'POST') {
        const body = await readBody(request);
        if (!body || typeof body !== 'object') return fail('请求体必须是 JSON 对象');
        const { value, errors } = sanitizeEvent(body, false);
        if (errors.length) return fail(errors.join('；'));

        const created = await db.prepare(
          'INSERT INTO countdowns (user_id, title, description, target_date, cover_type, cover_value, emoji) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *'
        ).bind(user.id, value.title, value.description, value.target_date, value.cover_type, value.cover_value, value.emoji).first();
        return ok(created, 201);
      }

      const match = path.match(/^\/api\/events\/(\d+)$/);
      if (match) {
        const id = Number(match[1]);
        const existing = await db.prepare('SELECT * FROM countdowns WHERE id = ?').bind(id).first();

        // 管理员可操作全部；普通用户只能操作自己的
        if (!existing) return fail('倒数日不存在', 404);
        if (!isAdmin(user) && existing.user_id !== user.id) return fail('无权操作此倒数日', 403);

        if (request.method === 'GET') {
          return ok({ ...existing, days: diffDays(existing.target_date, todayUTC()) });
        }
        if (request.method === 'PUT' || request.method === 'PATCH') {
          const body = await readBody(request);
          if (!body || typeof body !== 'object') return fail('请求体必须是 JSON 对象');
          const { value, errors } = sanitizeEvent(body, true);
          if (errors.length) return fail(errors.join('；'));
          const fields = Object.keys(value);
          if (!fields.length) return fail('没有需要更新的字段');
          const setClause = fields.map((f) => `${f} = ?`).join(', ');
          await db.prepare(`UPDATE countdowns SET ${setClause}, updated_at = datetime('now') WHERE id = ?`)
            .bind(...fields.map((f) => value[f]), id).run();
          const updated = await db.prepare('SELECT * FROM countdowns WHERE id = ?').bind(id).first();
          return ok(updated);
        }
        if (request.method === 'DELETE') {
          const info = await db.prepare('DELETE FROM countdowns WHERE id = ?').bind(id).run();
          if (!Number(info.meta?.changes ?? info.changes ?? 0)) return fail('倒数日不存在', 404);
          return ok({ id, deleted: true });
        }
      }
    }

    return fail('接口不存在', 404);
  } catch (error) {
    console.error('API 错误:', error);
    return fail(`服务器内部错误：${error?.message || '未知错误'}`, 500);
  }
}
