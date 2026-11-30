import { parseLogMarkdown, readLogHidden, setLogHidden, type LogEntryInput } from './content-format.ts';
import { getRepoFile, listRepoDir, upsertRepoFile, type Repo, type RepoFile } from './github-client.ts';

export interface RepoConnection {
  repo: Repo;
  token: string;
}

export interface RepoLog extends RepoFile {
  name: string;
  hidden: boolean;
  entry?: LogEntryInput;
}

export const logDirectory = 'src/content/log';

function isLogName(name: string) {
  return /^[^/\\]+\.md$/.test(name);
}

function logPath(name: string) {
  if (!isLogName(name)) throw new Error('随记文件名无效。');
  return `${logDirectory}/${name}`;
}

export function describeLog(name: string, file: RepoFile): RepoLog {
  const hidden = readLogHidden(file.content);
  let entry: LogEntryInput | undefined;
  try {
    entry = parseLogMarkdown(file.content);
  } catch {
    // Handwritten notes can use YAML beyond the editor’s scalar format.
  }
  return { ...file, name, hidden, entry };
}

export async function readRepoLog(source: RepoConnection, name: string): Promise<RepoLog> {
  const file = await getRepoFile(source.repo, source.token, logPath(name));
  return describeLog(name, file);
}

export async function listRepoLogs(source: RepoConnection): Promise<RepoLog[]> {
  const files = await listRepoDir(source.repo, source.token, logDirectory);
  const names = files.filter((file) => file.type === 'file' && isLogName(file.name)).map((file) => file.name);
  const notes: RepoLog[] = [];
  let next = 0;
  async function readNext() {
    while (next < names.length) {
      const index = next++;
      notes[index] = await readRepoLog(source, names[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, names.length) }, readNext));
  return notes;
}

async function changeVisibility(source: RepoConnection, name: string, expectedSha: string, hidden: boolean) {
  const file = await getRepoFile(source.repo, source.token, logPath(name));
  if (file.sha !== expectedSha) throw new Error('随记已经更新，请重新打开随记后再试。');
  const content = setLogHidden(file.content, hidden);
  const note = describeLog(name, { content, sha: file.sha });
  if (content === file.content) return { note };

  const label = hidden ? '隐藏随记' : '重新公开随记';
  const result = await upsertRepoFile(source.repo, source.token, logPath(name), content, `${label}：${name}`, expectedSha);
  note.sha = result.sha;
  return { note, commit: result.commit };
}

export function hideLog(source: RepoConnection, name: string, expectedSha: string) {
  return changeVisibility(source, name, expectedSha, true);
}

export function restoreLog(source: RepoConnection, name: string, expectedSha: string) {
  return changeVisibility(source, name, expectedSha, false);
}
