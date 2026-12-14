import type { Repo } from './github-client.ts';

export const studioHost = 'https://ai.02123456.xyz';
export const cookieSession = 'studio-cookie-v2';
const key = 'he-studio-v2';

export function studioRequest(payload: object) {
  return fetch(studioHost + '/api/studio', {
    method: 'POST',
    credentials: 'include',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    cache: 'no-store',
    signal: AbortSignal.timeout(24000),
  });
}

export function cachedSession() {
  try {
    localStorage.removeItem('he-publishing-session');
    const saved = JSON.parse(localStorage.getItem(key) || 'null');
    if (saved?.expires > Date.now() && saved.repo?.name)
      return { repo: saved.repo as Repo, token: cookieSession };
  } catch {}
}

export async function signIn(candidate: { repo: Repo; token: string }) {
  if (candidate.token === cookieSession) return candidate;
  const { repo, token } = candidate;
  const res = await studioRequest({ action: 'login', token });
  if (!res.ok) throw new Error('登录失败，请检查 GitHub 账号、仓库权限或发布台服务。');
  localStorage.setItem(key, JSON.stringify({ repo, expires: Date.now() + 8 * 3600000 }));
  return { repo, token: cookieSession };
}

export async function signOut() {
  const res = await studioRequest({ action: 'logout' });
  if (!res.ok) throw new Error('退出失败，请检查网络后重试。');
  localStorage.removeItem(key);
  localStorage.removeItem('he-publishing-session');
  localStorage.removeItem('he-inline-studio-paused');
}
