import {
  buildLogFilename, isLogDate, logTags, parseLogMarkdown, renderSimpleMarkdown, serializeLogMarkdown,
  type LogEntryInput,
} from '../lib/content-format';
import {
  deleteRepoFile, getLatestDeployRun, getRepoFile, upsertRepoFile, verifyRepoAccess,
  type Repo, type RepoFile,
} from '../lib/github-client';
import { webUrl } from '../lib/public-links';
import { hideLog, listRepoLogs, logDirectory, readRepoLog, restoreLog, type RepoLog } from '../lib/log-visibility';
import { bindImageUploadControls, resolvePreviewImageUrl } from '../lib/image-upload';
import { createJsonEditor, editorInfo, type EditorKey } from './admin-fields';
import { attachAiOrganizeControls } from './ai-organize-panel';
import { el, hideLogNotice, openModal } from './studio-dialog';

const storageKey = 'he-publishing-session';
const deployFallback = '已提交到 GitHub，约 30~60 秒自动生效。';

function byId<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`发布台缺少元素 ${id}。`);
  return node as T;
}

const connection = byId<HTMLFormElement>('connection');
const connectionFields = byId<HTMLFieldSetElement>('connection-fields');
const connectionDialog = byId<HTMLDialogElement>('connection-dialog');
const connectionDialogStatus = byId('connection-dialog-status');
const openConnection = byId<HTMLButtonElement>('open-connection');
const connectButton = byId<HTMLButtonElement>('connect');
const disconnect = byId<HTMLButtonElement>('disconnect');
const goInlineStudio = byId<HTMLAnchorElement>('go-inline-studio');
const connectionStatus = byId('connection-status');
const workspace = byId('admin-workspace');
const workspaceFields = byId<HTMLFieldSetElement>('workspace-fields');
const logForm = byId<HTMLFormElement>('log-editor');
const logFile = byId<HTMLSelectElement>('log-file');
const deleteLog = byId<HTMLButtonElement>('delete-log');
const logVisibility = byId<HTMLButtonElement>('log-visibility');
const editMode = byId('edit-mode');
const previewMode = byId('preview-mode');
const uploadLogImage = byId<HTMLButtonElement>('upload-log-image');
const aiOrganizeLog = byId<HTMLButtonElement>('ai-organize-log');
const logToolStatus = byId('log-tool-status');
const aiOrganizeHost = byId('ai-organize-host');
const bodyField = byId('body-field');
const preview = byId('log-preview');
const publishStatus = byId('publish-status');
const publishMessage = byId('publish-message');
const publishLinks = byId('publish-links');
const tabs = Array.from(workspace.querySelectorAll<HTMLButtonElement>('[role="tab"]'));

type Session = { repo: Repo; token: string };
type JsonEditor = { file: RepoFile; read: () => unknown };

let session: Session | undefined;
let busy = false;
let tracking = 0;
const logs = new Map<string, RepoLog>();
let activeLog: RepoLog | undefined;
let previewing = false;
const dirty = new Set<HTMLFormElement>();
const editors = new Map<EditorKey, JsonEditor>();
const editorForms = new Map(
  (Object.keys(editorInfo) as EditorKey[]).map((key) => [key, workspace.querySelector<HTMLFormElement>(`[data-editor="${key}"]`)!]),
);

function message(error: unknown): string {
  return error instanceof Error ? error.message : '操作失败，请稍后重试。';
}

function connectionMessage(value: string, error = false) {
  for (const status of [connectionStatus, connectionDialogStatus]) {
    status.textContent = value;
    status.toggleAttribute('data-error', error);
  }
}

function publish(value: string, error = false) {
  publishStatus.hidden = false;
  publishStatus.toggleAttribute('data-error', error);
  publishMessage.textContent = value;
}

function statusLink(label: string, url: string) {
  const href = webUrl(url);
  if (!href) return;
  const link = document.createElement('a');
  link.className = 'text-link';
  link.textContent = label;
  link.href = href;
  publishLinks.append(link);
}

async function exclusive(task: () => Promise<void>, report: (error: unknown) => void) {
  if (busy) return;
  busy = true;
  connectionFields.disabled = true;
  workspaceFields.disabled = true;
  for (const button of [connectButton, openConnection, disconnect]) button.disabled = true;
  connectionDialog.querySelector<HTMLButtonElement>('.studio-dialog-close')!.disabled = true;
  try {
    await task();
  } catch (error) {
    report(error);
  } finally {
    busy = false;
    connectionFields.disabled = false;
    workspaceFields.disabled = false;
    for (const button of [connectButton, openConnection, disconnect]) button.disabled = false;
    connectionDialog.querySelector<HTMLButtonElement>('.studio-dialog-close')!.disabled = false;
  }
}

function operationError(error: unknown) {
  ++tracking;
  publishLinks.replaceChildren();
  publish(message(error), true);
}

function sessionFromForm(): Session {
  const values = new FormData(connection);
  const get = (key: string) => String(values.get(key) ?? '').trim();
  return { token: get('token'), repo: { owner: get('owner'), name: get('repo'), branch: get('branch') } };
}

function fillConnection(saved: Session) {
  for (const [name, value] of Object.entries({
    owner: saved.repo.owner, repo: saved.repo.name, branch: saved.repo.branch, token: saved.token,
  })) {
    const input = connection.elements.namedItem(name);
    if (input instanceof HTMLInputElement) input.value = value;
  }
}

function cachedSession(): Session | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as Session | null;
    if (typeof value?.token === 'string' && typeof value.repo?.owner === 'string'
      && typeof value.repo?.name === 'string' && typeof value.repo?.branch === 'string') return value;
  } catch {
    return undefined;
  }
}

function getLogField(name: keyof LogEntryInput) {
  const field = logForm.elements.namedItem(name);
  if (field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement) return field;
  throw new Error('随记表单缺少字段。');
}

function localDate() {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
}

function setPreview(enabled: boolean) {
  previewing = enabled;
  bodyField.hidden = enabled;
  getLogField('body').required = !enabled;
  preview.hidden = !enabled;
  editMode.setAttribute('aria-pressed', String(!enabled));
  previewMode.setAttribute('aria-pressed', String(enabled));
  if (enabled) {
    preview.innerHTML = renderSimpleMarkdown(getLogField('body').value, resolvePreviewImageUrl);
    if (!preview.hasChildNodes()) preview.textContent = '正文预览会显示在这里。';
  } else {
    preview.replaceChildren();
  }
}

function refreshLogChoices() {
  const entries = [...logs.values()].sort((a, b) => b.name.localeCompare(a.name));
  logFile.replaceChildren(new Option('新建随记', ''));
  for (const hidden of [false, true]) {
    const group = document.createElement('optgroup');
    group.label = hidden ? '已隐藏' : '已公开';
    for (const log of entries) {
      if (log.hidden === hidden) group.append(new Option(log.entry?.title ?? log.name, log.name));
    }
    if (group.children.length) logFile.append(group);
  }
  logFile.value = activeLog?.name ?? '';
}

function fillLog(entry?: LogEntryInput) {
  const draft: LogEntryInput = entry ?? { title: '', date: localDate(), tag: 'English', body: '' };
  for (const name of ['title', 'date', 'tag', 'project', 'excerpt', 'quote', 'quoteAuthor', 'body'] as const) {
    getLogField(name).value = draft[name] ?? '';
  }
  logFile.value = activeLog?.name ?? '';
  deleteLog.hidden = !activeLog;
  logVisibility.hidden = !activeLog;
  logVisibility.textContent = activeLog?.hidden ? '重新公开' : '隐藏这篇随记';
  dirty.delete(logForm);
  setPreview(false);
}

function readLog(): LogEntryInput {
  const value = (name: keyof LogEntryInput) => getLogField(name).value.trim();
  const title = value('title');
  const date = value('date');
  const tag = logTags.find((item) => item === value('tag'));
  const body = getLogField('body').value;
  if (!title || !isLogDate(date) || !tag || !body.trim()) {
    if (!body.trim() && previewing) {
      setPreview(false);
      getLogField('body').focus();
    }
    throw new Error('请填写标题、有效日期、分类和 Markdown 正文。');
  }
  return {
    title, date, tag, body, hidden: activeLog?.hidden,
    project: value('project') || undefined,
    excerpt: value('excerpt'), quote: value('quote'), quoteAuthor: value('quoteAuthor'),
  };
}

async function connect(candidate: Session) {
  await exclusive(async () => {
    connectionMessage('正在验证仓库并读取最新内容…');
    const { repo, token } = candidate;
    await verifyRepoAccess(repo, token);

    const [notes, files] = await Promise.all([
      listRepoLogs(candidate),
      Promise.all([...editorForms].map(async ([key, form]) => {
        const file = await getRepoFile(repo, token, `src/data/${key}.json`);
        const data: unknown = JSON.parse(file.content.replace(/^\uFEFF/, ''));
        const draft = document.createElement('form');
        const read = createJsonEditor(draft, key, data);
        return { key, file, form, draft, read };
      })),
    ]);

    for (const { key, file, form, draft, read } of files) {
      form.replaceChildren(...draft.children);
      editors.set(key, { file, read });
    }
    session = candidate;
    ++tracking;
    publishStatus.hidden = true;
    publishLinks.replaceChildren();
    dirty.clear();
    logs.clear();
    for (const note of notes) logs.set(note.name, note);
    activeLog = undefined;
    refreshLogChoices();
    fillLog();
    workspace.hidden = false;
    disconnect.hidden = false;
    goInlineStudio.hidden = false;
    openConnection.textContent = '仓库设置';
    connectionDialog.close();

    let status = `已连接 ${repo.owner}/${repo.name}（${repo.branch}），内容已更新。`;
    try {
      localStorage.setItem(storageKey, JSON.stringify(candidate));
    } catch {
      status += ' 当前浏览器无法保存令牌，刷新后需要重新连接。';
    }
    connectionMessage(status);
  }, (error) => {
    const current = session?.repo;
    const previous = current ? ` 当前编辑仍连接到 ${current.owner}/${current.name}（${current.branch}）。` : '';
    connectionMessage(message(error) + previous, true);
  });
}

function clearSession() {
  if (dirty.size && !window.confirm('退出会清除当前未保存的修改。继续退出？')) return;
  ++tracking;
  session = undefined;
  dirty.clear();
  editors.clear();
  for (const form of editorForms.values()) form.replaceChildren();
  logs.clear();
  activeLog = undefined;
  refreshLogChoices();
  fillLog();
  const input = connection.elements.namedItem('token');
  if (input instanceof HTMLInputElement) input.value = '';
  disconnect.hidden = true;
  goInlineStudio.hidden = true;
  openConnection.textContent = '连接仓库';
  workspace.hidden = true;
  publishStatus.hidden = true;
  publishLinks.replaceChildren();
  try {
    localStorage.removeItem(storageKey);
    localStorage.removeItem('he-inline-studio-paused');
    connectionMessage('已退出，已清除本地令牌。');
  } catch {
    connectionMessage('已退出，但浏览器拒绝清除本地存储。', true);
  }
}

type Commit = Awaited<ReturnType<typeof deleteRepoFile>>;

async function monitorDeploy(active: Session, commit: Commit, summary: string) {
  const job = ++tracking;
  publishLinks.replaceChildren();
  statusLink('查看 GitHub 提交', commit.html_url);
  publish(`${summary} · 已提交，正在等候 GitHub Actions。`);

  const deadline = Date.now() + 10 * 60 * 1000;
  while (job === tracking && Date.now() < deadline) {
    try {
      const run = await getLatestDeployRun(active.repo, active.token, commit.sha);
      if (job !== tracking) return;
      if (run === null) {
        publish(`${summary} · ${deployFallback}`);
        return;
      }
      if (run) {
        publishLinks.replaceChildren();
        statusLink('查看 GitHub 提交', commit.html_url);
        statusLink('查看构建记录', run.html_url);
        if (run.status === 'completed') {
          if (run.conclusion === 'success') publish(`${summary} · 已部署上线。`);
          else if (run.conclusion === 'cancelled') publish(`${summary} · 本次部署已取消，请查看构建记录。`, true);
          else publish(`${summary} · 部署未成功，请查看构建记录。`, true);
          return;
        }
        publish(`${summary} · ${run.status === 'in_progress' ? '正在构建或部署…' : '构建已排队…'}`);
      }
    } catch {
      if (job === tracking) publish(`${summary} · GitHub 状态暂不可用，正在重试…`);
    }
    await new Promise<void>((resolve) => window.setTimeout(resolve, 6000));
  }
  if (job === tracking) publish(`${summary} · 部署仍在处理，可在 GitHub Actions 查看进度。`);
}

connection.addEventListener('submit', (event) => {
  event.preventDefault();
  if (dirty.size && !window.confirm('重新连接会清除当前未保存的修改。继续连接？')) return;
  void connect(sessionFromForm());
});
disconnect.addEventListener('click', clearSession);
openConnection.addEventListener('click', () => connectionDialog.showModal());
connectionDialog.addEventListener('cancel', (event) => {
  if (busy) event.preventDefault();
});
connection.addEventListener('input', () => {
  const pending = sessionFromForm();
  if (session && (pending.token !== session.token || pending.repo.owner !== session.repo.owner
    || pending.repo.name !== session.repo.name || pending.repo.branch !== session.repo.branch)) {
    connectionMessage(`当前编辑仍连接到 ${session.repo.owner}/${session.repo.name}（${session.repo.branch}）。`);
  }
});

function selectTab(tab: HTMLButtonElement) {
  for (const candidate of tabs) {
    const active = candidate === tab;
    candidate.tabIndex = active ? 0 : -1;
    candidate.setAttribute('aria-selected', String(active));
    byId(candidate.getAttribute('aria-controls')!).hidden = !active;
  }
}

tabs.forEach((tab, index) => {
  tab.addEventListener('click', () => selectTab(tab));
  tab.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const offset = event.key === 'ArrowLeft' ? -1 : 1;
    const next = event.key === 'Home' ? tabs[0]
      : event.key === 'End' ? tabs[tabs.length - 1]
        : tabs[(index + offset + tabs.length) % tabs.length];
    selectTab(next);
    next.focus();
  });
});

for (const form of [logForm, ...editorForms.values()]) {
  form.addEventListener('input', (event) => {
    if (event.target !== logFile) dirty.add(form);
  });
}

logFile.addEventListener('change', () => {
  const selected = logFile.value;
  const active = session;
  if (dirty.has(logForm) && !window.confirm('切换随记会清除当前未保存的修改。继续切换？')) {
    logFile.value = activeLog?.name ?? '';
    return;
  }
  if (!active) return;
  if (!selected) {
    activeLog = undefined;
    fillLog();
    return;
  }
  void exclusive(async () => {
    const note = await readRepoLog(active, selected);
    const entry = note.entry ?? parseLogMarkdown(note.content);
    activeLog = note;
    logs.set(selected, note);
    refreshLogChoices();
    fillLog(entry);
  }, (error) => {
    logFile.value = activeLog?.name ?? '';
    operationError(error);
  });
});

editMode.addEventListener('click', () => setPreview(false));
previewMode.addEventListener('click', () => setPreview(true));

function setLogToolStatus(text: string, error = false) {
  logToolStatus.textContent = text;
  logToolStatus.dataset.error = error ? 'true' : 'false';
  logToolStatus.hidden = !text;
}

bindImageUploadControls({
  textarea: getLogField('body') as HTMLTextAreaElement,
  uploadButton: uploadLogImage,
  getSession: () => session,
  onStatus: (text, opts) => {
    setLogToolStatus(text, opts?.error);
    if (opts?.commit && session) void monitorDeploy(session, opts.commit, '上传图片');
  },
});

attachAiOrganizeControls({
  triggerButton: aiOrganizeLog,
  panelHost: aiOrganizeHost,
  fields: {
    title: getLogField('title') as HTMLInputElement,
    date: getLogField('date') as HTMLInputElement,
    tag: getLogField('tag') as HTMLSelectElement,
    excerpt: getLogField('excerpt') as HTMLInputElement,
    quote: getLogField('quote') as HTMLTextAreaElement,
    quoteAuthor: getLogField('quoteAuthor') as HTMLInputElement,
    body: getLogField('body') as HTMLTextAreaElement,
  },
  getToken: () => session?.token,
  onStatus: (text, error) => setLogToolStatus(text, error),
});

logForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const active = session;
  if (!active) return;
  void exclusive(async () => {
    const entry = readLog();
    const name = activeLog?.name ?? buildLogFilename(entry.date, entry.title);
    const summary = `${activeLog ? '更新' : '发布'}随记：${entry.title}`;
    const content = serializeLogMarkdown(entry);
    const result = await upsertRepoFile(active.repo, active.token, `${logDirectory}/${name}`, content, summary, activeLog?.sha);
    activeLog = { name, sha: result.sha, content, hidden: entry.hidden === true, entry };
    logs.set(name, activeLog);
    refreshLogChoices();
    fillLog(entry);
    void monitorDeploy(active, result.commit, summary);
  }, operationError);
});

logVisibility.addEventListener('click', () => {
  const source = session;
  const log = activeLog;
  if (!source || !log) return;
  if (dirty.has(logForm)) {
    operationError(new Error('当前随记有未保存的修改。请先保存。'));
    return;
  }
  const label = log.hidden ? '重新公开随记' : '隐藏随记';
  openModal({
    title: label,
    submitLabel: log.hidden ? '重新公开' : '确认隐藏',
    busyLabel: log.hidden ? '正在重新公开…' : '正在隐藏…',
    build(body) {
      body.append(
        el('h3', 'studio-preview-title', getLogField('title').value),
        el('p', 'studio-dialog-note', log.hidden ? '重新公开后，随记会恢复到原来的链接。' : hideLogNotice),
      );
    },
    async onSubmit() {
      await exclusive(async () => {
        const change = log.hidden ? restoreLog : hideLog;
        const { note, commit } = await change(source, log.name, log.sha);
        activeLog = note;
        logs.set(note.name, note);
        refreshLogChoices();
        fillLog(note.entry);
        if (commit) void monitorDeploy(source, commit, log.hidden ? '随记已重新公开' : '随记已隐藏');
      }, (error) => { throw error; });
    },
  });
});

deleteLog.addEventListener('click', () => {
  const active = session;
  const log = activeLog;
  if (!active || !log || !window.confirm(`确定删除「${getLogField('title').value}」并提交到 GitHub？`)) return;
  void exclusive(async () => {
    const summary = `删除随记：${log.name}`;
    const commit = await deleteRepoFile(active.repo, active.token, `${logDirectory}/${log.name}`, summary, log.sha);
    logs.delete(log.name);
    activeLog = undefined;
    refreshLogChoices();
    fillLog();
    void monitorDeploy(active, commit, summary);
  }, operationError);
});

for (const [key, form] of editorForms) {
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const active = session;
    const editor = editors.get(key);
    if (!active || !editor) return;
    void exclusive(async () => {
      const content = JSON.stringify(editor.read(), null, 2) + '\n';
      const summary = editorInfo[key].save;
      const result = await upsertRepoFile(active.repo, active.token, `src/data/${key}.json`, content, summary, editor.file.sha);
      editor.file = { sha: result.sha, content };
      dirty.delete(form);
      void monitorDeploy(active, result.commit, summary);
    }, operationError);
  });
}

const cached = cachedSession();
connectionFields.disabled = false;
disconnect.hidden = !cached;
goInlineStudio.hidden = !cached;
if (cached) {
  fillConnection(cached);
  void connect(cached);
}
