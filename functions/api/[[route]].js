/**
 * 部署方式二：Cloudflare Pages
 * Pages 负责静态前端（public/），本 Pages Function 负责 /api/* 接口。
 * 与 Worker 部署共用 src/api.js 中的全部业务逻辑和 D1 绑定（env.DB）。
 * 部署命令：npm run deploy:pages
 *
 * 注意：两种部署方式是「二选一」的独立完整应用，不是前后端拆分到两个域名。
 */
import { handleApiRequest } from '../../src/api.js';

export async function onRequest(context) {
  const { request, env } = context;
  const response = await handleApiRequest(request, env);
  return response || new Response('Not found', { status: 404 });
}
