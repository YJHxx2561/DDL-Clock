/**
 * 部署方式一：Cloudflare Worker
 * 一个 Worker 同时托管静态前端（public/）、API 和 D1 数据库。
 * 部署命令：npm run deploy  （wrangler deploy）
 */
import { handleApiRequest } from '../src/api.js';

export default {
  async fetch(request, env, ctx) {
    // API 请求由共享处理器接管；其余请求交给静态资源绑定
    const apiResponse = await handleApiRequest(request, env);
    if (apiResponse) return apiResponse;

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response('Not found', { status: 404 });
  },
};
