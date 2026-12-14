import {
  applyCors,
  checkRateLimit,
  verifyAdminToken,
  type VercelRequest,
  type VercelResponse,
} from './_shared.js';
import { studioOrigin, readSession, writeSession } from './_session.js';

const owner = 'hechaofeng-cell';
const site = '/repos/' + owner + '/hechaofeng-cell.github.io';
const vault = '/repos/' + owner + '/myweb-private-notes';

function allowed(url: URL, method: string) {
  if (url.origin !== 'https://api.github.com' || url.username || url.password || url.hash) return false;
  const privateRepo = url.pathname.startsWith(vault + '/');
  const root = privateRepo ? vault : site;
  if (!url.pathname.startsWith(root + '/')) return false;
  const path = decodeURIComponent(url.pathname.slice(root.length));
  if (method === 'GET' && !privateRepo && path === '/actions/workflows/deploy.yml/runs') {
    return url.searchParams.get('branch') === 'main' && url.searchParams.get('per_page') === '1';
  }
  if (method === 'GET' && path === '/branches/main') return !url.search;
  if (method === 'GET' ? url.search !== '?ref=main' : url.search) return false;
  if (privateRepo) {
    return (
      (method === 'GET' && /^\/contents\/(notes|drafts)$/.test(path)) ||
      /^\/contents\/(notes|drafts)\/[\w-]+\.md$/.test(path) ||
      /^\/contents\/assets\/[\w-]+\.(png|jpg|webp|avif|gif)$/.test(path)
    );
  }
  return (
    (method === 'GET' && path === '/contents/src/content/log') ||
    /^\/contents\/src\/content\/log\/[\p{L}\p{N}_.-]+\.md$/u.test(path) ||
    (method !== 'DELETE' && /^\/contents\/src\/data\/(about|now|projects|shelf|site)\.json$/.test(path)) ||
    /^\/contents\/public\/uploads\/log\/\d{4}-\d{2}\/[\w-]+\.(png|jpg|webp|avif|gif)$/.test(path)
  );
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (!studioOrigin(req)) return res.status(403).end();
  if (applyCors(req, res)) return;
  if (req.method !== 'POST' || !String(req.headers['content-type']).startsWith('application/json'))
    return res.status(405).end();
  const { action, token, url, method, body } = (req.body ?? {}) as Record<string, any>;
  try {
    if (action === 'logout') {
      writeSession(res, '');
      return res.status(200).json({ ok: true });
    }
    if (action === 'login') {
      if (
        !checkRateLimit(req, 15) ||
        typeof token !== 'string' ||
        token.length > 512 ||
        !(await verifyAdminToken(token))
      ) {
        return res.status(401).end();
      }
      const user = await fetch('https://api.github.com/user', {
        headers: { Authorization: 'Bearer ' + token },
      });
      if (!user.ok || (await user.json()).login !== owner) return res.status(403).end();
      writeSession(res, token);
      return res.status(200).json({ ok: true });
    }
    const pat = readSession(req);
    if (!pat) return res.status(401).end();
    if (action !== 'repo' || !['GET', 'PUT', 'DELETE'].includes(method)) return res.status(400).end();
    const target = new URL(url);
    if (!allowed(target, method) || (method !== 'GET' && body?.branch !== 'main'))
      return res.status(403).end();
    const headers = {
      Authorization: 'Bearer ' + pat,
      'Content-Type': 'application/json',
      Accept: 'application/vnd.github+json',
    };
    if (target.pathname.startsWith(vault + '/')) {
      const repo = await fetch('https://api.github.com' + vault, { headers, redirect: 'error' });
      if (!repo.ok || (await repo.json()).private !== true) return res.status(403).end();
    }
    const response = await fetch(target, {
      headers,
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
      body:
        method === 'GET'
          ? undefined
          : JSON.stringify({ branch: 'main', message: body.message, content: body.content, sha: body.sha }),
    });
    if (!response.ok) return res.status(response.status).end();
    return res.status(200).json(await response.json());
  } catch {
    return res.status(502).json({ error: '发布台服务暂不可用。' });
  }
}
