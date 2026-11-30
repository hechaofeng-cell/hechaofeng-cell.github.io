import {
  deleteRepoFile, findRepoFile, getRepoFile, listRepoDir, upsertRepoFile, verifyPrivateRepo, type Repo,
} from './github-client.ts';

export interface RepoConnection {
  repo: Repo;
  token: string;
}

export const logDirectory = 'src/content/log';

export function privateLogDirectory(repo: Repo): string {
  return `notes/${repo.owner.toLowerCase()}/${repo.name.toLowerCase()}/${encodeURIComponent(repo.branch)}`;
}

async function checkArchive(source: RepoConnection, archive: RepoConnection) {
  if (source.repo.owner.toLowerCase() === archive.repo.owner.toLowerCase()
    && source.repo.name.toLowerCase() === archive.repo.name.toLowerCase()) {
    throw new Error('请使用独立的私有随记仓库。');
  }
  await verifyPrivateRepo(archive.repo, archive.token);
}

export async function listHiddenLogs(source: RepoConnection, archive: RepoConnection): Promise<string[]> {
  await checkArchive(source, archive);
  const [published, saved] = await Promise.all([
    listRepoDir(source.repo, source.token, logDirectory),
    listRepoDir(archive.repo, archive.token, privateLogDirectory(source.repo)),
  ]);
  const names = new Set(published.filter((file) => file.type === 'file').map((file) => file.name));
  return saved.filter((file) => file.type === 'file' && /^[^/\\]+\.md$/.test(file.name) && !names.has(file.name))
    .map((file) => file.name).sort((a, b) => b.localeCompare(a));
}

export async function hideLog(source: RepoConnection, archive: RepoConnection, name: string, expectedSha: string) {
  await checkArchive(source, archive);
  const publicPath = `${logDirectory}/${name}`;
  const privatePath = `${privateLogDirectory(source.repo)}/${name}`;
  const original = await getRepoFile(source.repo, source.token, publicPath);
  if (original.sha !== expectedSha) throw new Error('公开随记已经更新，请重新连接后再隐藏。');
  const saved = await findRepoFile(archive.repo, archive.token, privatePath);
  if (saved?.content !== original.content) {
    await upsertRepoFile(archive.repo, archive.token, privatePath, original.content, `归档随记：${name}`, saved?.sha);
  }
  try {
    return await deleteRepoFile(source.repo, source.token, publicPath, `隐藏随记：${name}`, original.sha);
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'GitHub 未确认删除。';
    throw new Error(`私有副本已保存。公开下架尚未确认，重新连接后可检查状态。${detail}`);
  }
}

export async function readHiddenLog(source: RepoConnection, archive: RepoConnection, name: string) {
  await checkArchive(source, archive);
  return getRepoFile(archive.repo, archive.token, `${privateLogDirectory(source.repo)}/${name}`);
}

export async function restoreLog(source: RepoConnection, archive: RepoConnection, name: string, expectedSha: string) {
  const saved = await readHiddenLog(source, archive, name);
  if (saved.sha !== expectedSha) throw new Error('私密随记已经更新，请重新打开后再公开。');
  const path = `${logDirectory}/${name}`;
  if (await findRepoFile(source.repo, source.token, path)) {
    throw new Error('原地址已经有公开文章。请刷新列表后检查。');
  }
  return upsertRepoFile(source.repo, source.token, path, saved.content, `重新公开随记：${name}`);
}
