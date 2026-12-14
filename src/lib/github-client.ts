import { cookieSession, studioRequest } from './studio-session.ts';
import { base64ToUtf8, utf8ToBase64 } from './content-format.ts';

export interface Repo {
  owner: string;
  name: string;
  branch: string;
}

export interface RepoFile {
  content: string;
  sha: string;
}

interface DirectoryEntry {
  name: string;
  type: string;
}

interface GitHubCommit {
  sha: string;
  html_url: string;
}

interface WrittenFile {
  content: { sha: string };
  commit: GitHubCommit;
}

interface DeployRun {
  status: string;
  conclusion: string | null;
  html_url: string;
}

class GitHubError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function apiPath(repo: Repo, suffix: string): URL {
  return new URL(
    `/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}${suffix}`,
    'https://api.github.com',
  );
}

function contentsPath(repo: Repo, path: string): URL {
  const parts = path.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..')) throw new Error('仓库文件路径无效。');
  return apiPath(repo, `/contents/${parts.map(encodeURIComponent).join('/')}`);
}

async function request<T>(url: URL, token: string, method = 'GET', body?: object): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (body) headers['Content-Type'] = 'application/json';

  let response: Response;
  try {
    response = token === cookieSession ? await studioRequest({ action: "repo", url: url.href, method, body }) : await fetch(url, {
      method, headers, body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store', signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new Error('无法连接 GitHub，请检查网络后重试。');
  }
  if (response.ok) return await response.json() as T;

  const messages: Record<number, string> = {
    401: '令牌无效或已过期，请重新填写。',
    403: response.headers.get('x-ratelimit-remaining') === '0'
      ? 'GitHub API 请求次数已达上限，请稍后重试。'
      : '访问被拒绝，请检查仓库权限和分支。私人笔记还需要授权 myweb-private-notes 且仓库必须为私有。',
    404: '找不到仓库、分支或文件，请检查配置和令牌授权范围。',
    409: '文件版本发生冲突。请先复制未保存的修改，重新连接获取最新版本后再合并。',
    422: 'GitHub 未接受提交。请检查文件是否重名、版本是否已变更，或分支是否允许直接提交。',
  };
  throw new GitHubError(response.status, messages[response.status] ?? `GitHub 请求失败（HTTP ${response.status}）。`);
}

export async function verifyRepoAccess(repo: Repo, token: string): Promise<void> {
  if (!/^[a-z\d-]+$/i.test(repo.owner) || !/^[a-z\d_.-]+$/i.test(repo.name)
    || ['.', '..'].includes(repo.name) || !repo.branch || /[\u0000-\u0020]/.test(repo.branch)) {
    throw new Error('请检查仓库所有者、名称和分支。');
  }
  if (!token || /\s/.test(token)) throw new Error('请输入有效的 GitHub 令牌。');
  await request(apiPath(repo, `/branches/${encodeURIComponent(repo.branch)}`), token);
}

export async function getRepoFile(repo: Repo, token: string, path: string): Promise<RepoFile> {
  const url = contentsPath(repo, path);
  url.searchParams.set('ref', repo.branch);
  const file = await request<{ encoding?: string; content?: string; sha: string }>(url, token);
  if (file.encoding !== 'base64' || typeof file.content !== 'string' || !file.sha) {
    throw new Error('GitHub 未返回可编辑的文本文件。');
  }
  return { content: base64ToUtf8(file.content), sha: file.sha };
}

export async function listRepoDir(repo: Repo, token: string, path: string): Promise<DirectoryEntry[]> {
  const url = contentsPath(repo, path);
  url.searchParams.set('ref', repo.branch);
  try {
    const files = await request<DirectoryEntry[]>(url, token);
    if (!Array.isArray(files)) throw new Error('GitHub 未返回目录列表。');
    return files;
  } catch (error) {
    // Git does not store directories after their last file is removed.
    if (error instanceof GitHubError && error.status === 404) return [];
    throw error;
  }
}

export async function upsertRepoFile(
  repo: Repo, token: string, path: string, content: string, message: string, sha?: string,
) {
  const result = await request<WrittenFile>(contentsPath(repo, path), token, 'PUT', {
    content: utf8ToBase64(content), message, branch: repo.branch, sha,
  });
  return { sha: result.content.sha, commit: result.commit };
}

export async function upsertRepoBinaryFile(
  repo: Repo, token: string, path: string, base64Content: string, message: string, sha?: string,
) {
  const result = await request<WrittenFile>(contentsPath(repo, path), token, 'PUT', {
    content: base64Content.replace(/\s+/g, ''), message, branch: repo.branch, sha,
  });
  return { sha: result.content.sha, commit: result.commit };
}

export async function deleteRepoFile(repo: Repo, token: string, path: string, message: string, sha: string) {
  const result = await request<{ commit: GitHubCommit }>(contentsPath(repo, path), token, 'DELETE', {
    message, branch: repo.branch, sha,
  });
  return result.commit;
}

export async function getLatestDeployRun(
  repo: Repo, token: string, commitSha?: string,
): Promise<DeployRun | null | undefined> {
  const url = apiPath(repo, '/actions/workflows/deploy.yml/runs');
  url.searchParams.set('branch', repo.branch);
  url.searchParams.set('per_page', '1');
  if (commitSha) url.searchParams.set('head_sha', commitSha);

  try {
    const result = await request<{ workflow_runs: DeployRun[] }>(url, token);
    return result.workflow_runs[0];
  } catch (error) {
    if (error instanceof GitHubError && [403, 404].includes(error.status)) return null;
    throw error;
  }
}

export async function getRepoBinary(repo: Repo, token: string, path: string) {
  const url = contentsPath(repo, path);
  url.searchParams.set('ref',repo.branch);
  const file = await request<{encoding:string;content:string}>(url,token);
  if (file.encoding !== 'base64' || !file.content) throw new Error('图片无法读取。');
  return file.content.replace(/\s/g,'');
}
