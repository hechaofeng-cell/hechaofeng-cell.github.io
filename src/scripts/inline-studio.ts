import {
  buildLogFilename, extractMarkdownImages, isLogDate, logTags, parseLogMarkdown, renderSimpleMarkdown, serializeLogMarkdown,
  type LogEntryInput,
} from '../lib/content-format';
import {
  deleteRepoFile, getLatestDeployRun, getRepoFile, upsertRepoFile, verifyRepoAccess,
  type Repo,
} from '../lib/github-client';
import { logDirectory as LOG_DIR, type RepoLog } from '../lib/log-visibility';
import { bindImageUploadControls, resolvePreviewImageUrl } from '../lib/image-upload';
import { emailUrl, webUrl } from '../lib/public-links';
import type { About, Project, Shelf, ShelfCustomCategory, ShelfCustomItem } from '../lib/site-data';
import { attachAiOrganizeControls } from './ai-organize-panel';
import { button, el, errorText, makeInput, openModal } from './studio-dialog';
import { createLogManager, placeLogTimelineRow, refreshLogFilter, type PublishedNote } from './studio-log-manager';

const SESSION_KEY = 'he-publishing-session';
const PAUSED_KEY = 'he-inline-studio-paused';

interface Session {
  repo: Repo;
  token: string;
}

interface SiteData {
  name: string;
  title: string;
  description: string;
  eyebrow: string;
  heroTitle: string;
  heroIntro: string;
  github: string;
  email: string;
  commentsEnvId?: string;
  repo: Repo;
}

interface NowData {
  updatedAt: string;
  items: { label: string; title: string; note: string }[];
}

const BOOK_STATUS: Record<string, string> = { reading: '在读', finished: '已读', wishlist: '想读' };
const GAME_STATUS: Record<string, string> = { playing: '在玩', finished: '已通关', favorite: '喜欢' };

let session: Session | undefined;
let mounted = false;
let deployJob = 0;
const pendingPublishedLogs = new Map<string, PublishedNote>();
let dockEl: HTMLElement | undefined;
let dockDot: HTMLElement | undefined;
let dockStatus: HTMLElement | undefined;
let dockToggleBtn: HTMLButtonElement | undefined;
let dockStudioBtn: HTMLButtonElement | undefined;
let dockLink: HTMLAnchorElement | undefined;
let logManager: ReturnType<typeof createLogManager> | undefined;
let logEditorRequest = 0;

function readSession(): Session | undefined {
  try {
    const raw = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null') as Session | null;
    if (
      typeof raw?.token === 'string' && raw.token.trim()
      && typeof raw.repo?.owner === 'string' && raw.repo.owner.trim()
      && typeof raw.repo?.name === 'string' && raw.repo.name.trim()
      && typeof raw.repo?.branch === 'string' && raw.repo.branch.trim()
    ) {
      return raw;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function defaultRepo(): Repo {
  const attr = document.documentElement.dataset;
  return {
    owner: attr.repoOwner || 'hechaofeng-cell',
    name: attr.repoName || 'hechaofeng-cell.github.io',
    branch: attr.repoBranch || 'main',
  };
}

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function currentMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function flashElement(node: Element | null | undefined) {
  if (!(node instanceof HTMLElement)) return;
  node.classList.remove('studio-flash');
  void node.offsetWidth;
  node.classList.add('studio-flash');
}

function setDockMessage(text: string, opts?: { error?: boolean; linkHref?: string; linkText?: string }) {
  if (!dockStatus || !dockLink) return;
  dockStatus.textContent = text;
  dockStatus.dataset.error = opts?.error ? 'true' : 'false';
  if (opts?.linkHref && opts.linkText) {
    const safe = webUrl(opts.linkHref);
    if (safe) {
      dockLink.href = safe;
      dockLink.textContent = opts.linkText;
      dockLink.hidden = false;
      return;
    }
  }
  dockLink.hidden = true;
}

async function trackDeploy(active: Session, commitSha: string, commitUrl: string, label: string) {
  const job = ++deployJob;
  setDockMessage(`${label} · 正在构建…`, { linkHref: commitUrl, linkText: '提交' });

  const deadline = Date.now() + 5 * 60 * 1000;
  while (job === deployJob && Date.now() < deadline) {
    await new Promise<void>((r) => window.setTimeout(r, 5000));
    if (job !== deployJob) return;
    try {
      const run = await getLatestDeployRun(active.repo, active.token, commitSha);
      if (job !== deployJob) return;
      if (run === null) {
        setDockMessage(`${label} · 约 30~60 秒同步上线`, { linkHref: commitUrl, linkText: '提交' });
        return;
      }
      if (run) {
        if (run.status === 'completed') {
          if (run.conclusion === 'success') {
            clearPendingLogBadges();
            setDockMessage(`✓ ${label} · 已同步上线`, { linkHref: run.html_url, linkText: '记录' });
          } else {
            setDockMessage(`${label} · 构建未成功`, { error: true, linkHref: run.html_url, linkText: '查看' });
          }
          return;
        }
        setDockMessage(`${label} · ${run.status === 'in_progress' ? '部署中…' : '排队中…'}`, {
          linkHref: run.html_url,
          linkText: '进度',
        });
      }
    } catch {
      setDockMessage(`${label} · 已提交到 GitHub`, { linkHref: commitUrl, linkText: '提交' });
      return;
    }
  }
}

async function fetchJson<T>(active: Session, path: string): Promise<{ data: T; sha: string }> {
  const file = await getRepoFile(active.repo, active.token, path);
  const data = JSON.parse(file.content.replace(/^\uFEFF/, '')) as T;
  return { data, sha: file.sha };
}

async function saveJson<T>(
  active: Session,
  path: string,
  updater: (current: T) => T,
  commitMessage: string,
): Promise<{ data: T; commit: { sha: string; html_url: string } }> {
  const { data: current, sha } = await fetchJson<T>(active, path);
  const updated = updater(current);
  const content = JSON.stringify(updated, null, 2) + '\n';
  const result = await upsertRepoFile(active.repo, active.token, path, content, commitMessage, sha);
  return { data: updated, commit: result.commit };
}

function makeTextarea(
  labelText: string,
  value = '',
  opts?: { rows?: number; required?: boolean; placeholder?: string; hint?: string; mono?: boolean },
) {
  const label = el('label', '', labelText);
  if (opts?.hint) label.append(el('span', 'studio-hint', opts.hint));
  const textarea = document.createElement('textarea');
  textarea.rows = opts?.rows ?? 3;
  textarea.value = value;
  textarea.required = opts?.required ?? false;
  if (opts?.placeholder) textarea.placeholder = opts.placeholder;
  if (opts?.mono) textarea.className = 'studio-mono';
  label.append(textarea);
  return { label, textarea };
}

function makeSelect(labelText: string, options: Record<string, string>, selected: string) {
  const label = el('label', '', labelText);
  const select = document.createElement('select');
  for (const [val, text] of Object.entries(options)) {
    select.add(new Option(text, val, false, val === selected));
  }
  label.append(select);
  return { label, select };
}

function makeCheckbox(labelText: string, checked: boolean) {
  const label = el('label', 'studio-check');
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = checked;
  label.append(input, document.createTextNode(labelText));
  return { label, input };
}

/* ---------- Small inline button helpers ---------- */

function createAddButton(label: string, onClick: () => void): HTMLButtonElement {
  const btn = el('button', 'studio-add-btn');
  btn.type = 'button';
  btn.title = label;
  btn.setAttribute('aria-label', label);
  btn.append(el('span', 'studio-plus', '+'), el('span', '', label));
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    onClick();
  });
  return btn;
}

function createIconButton(
  text: string,
  ariaLabel: string,
  onClick: () => void,
  danger = false,
): HTMLButtonElement {
  const btn = el('button', `studio-icon-btn${danger ? ' studio-danger' : ''}`, text);
  btn.type = 'button';
  btn.title = ariaLabel;
  btn.setAttribute('aria-label', ariaLabel);
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    onClick();
  });
  return btn;
}

function attachCardActions(host: HTMLElement, buttons: HTMLButtonElement[]) {
  host.classList.add('studio-editable-host');
  const bar = el('div', 'studio-item-actions');
  bar.append(...buttons);
  host.append(bar);
}

/* ---------- Modal editors for each section ---------- */

async function openHeroEditor() {
  const active = session;
  if (!active) return;
  setDockMessage('正在读取站点信息…');
  let current: SiteData;
  try {
    current = (await fetchJson<SiteData>(active, 'src/data/site.json')).data;
    setDockMessage('编辑模式');
  } catch (err) {
    setDockMessage(errorText(err), { error: true });
    return;
  }

  const name = makeInput('站点署名', current.name, { required: true });
  const eyebrow = makeInput('顶部英文主题行', current.eyebrow, { required: true, mono: true });
  const heroTitle = makeInput('首页主标题', current.heroTitle, { required: true });
  const heroIntro = makeTextarea('首页介绍', current.heroIntro, { rows: 3, required: true });
  const github = makeInput('GitHub 主页链接', current.github, { type: 'url', required: true });
  const email = makeInput('公开邮箱', current.email, { type: 'email', hint: '留空即隐藏' });

  openModal({
    title: '编辑首页介绍与站点署名',
    build(body) {
      body.append(name.label, eyebrow.label, heroTitle.label, heroIntro.label, github.label, email.label);
    },
    async onSubmit() {
      const nextEmail = email.input.value.trim();
      if (nextEmail && !emailUrl(nextEmail)) throw new Error('请填写有效的邮箱地址。');
      const nextGithub = github.input.value.trim();
      if (!webUrl(nextGithub)) throw new Error('请填写有效的 GitHub 链接。');

      const { data, commit } = await saveJson<SiteData>(
        active,
        'src/data/site.json',
        (prev) => ({
          ...prev,
          name: name.input.value.trim(),
          eyebrow: eyebrow.input.value.trim(),
          heroTitle: heroTitle.input.value.trim(),
          heroIntro: heroIntro.textarea.value.trim(),
          github: nextGithub,
          email: nextEmail,
        }),
        '更新首页介绍与站点信息',
      );

      // Update live DOM immediately
      const wordmark = document.querySelector('.wordmark');
      if (wordmark) wordmark.textContent = data.name;
      const hero = document.querySelector<HTMLElement>('[data-studio-hero]');
      if (hero) {
        const eb = hero.querySelector('.eyebrow');
        const h1 = hero.querySelector('h1');
        const p = hero.querySelector('.hero-lead');
        if (eb) eb.textContent = data.eyebrow;
        if (h1) h1.textContent = data.heroTitle;
        if (p) p.textContent = data.heroIntro;
        flashElement(hero);
      }
      void trackDeploy(active, commit.sha, commit.html_url, '首页介绍已保存');
    },
  });
}

async function openNowEditor(labelKey: string, cardEl: HTMLElement) {
  const active = session;
  if (!active) return;
  setDockMessage('正在读取近况…');
  let nowData: NowData;
  try {
    nowData = (await fetchJson<NowData>(active, 'src/data/now.json')).data;
    setDockMessage('编辑模式');
  } catch (err) {
    setDockMessage(errorText(err), { error: true });
    return;
  }

  const target = nowData.items.find((i) => i.label === labelKey);
  if (!target) {
    setDockMessage('未找到该近况卡片', { error: true });
    return;
  }

  const title = makeInput('标题', target.title, { required: true });
  const note = makeTextarea('一句话备注', target.note, { rows: 2, required: true });

  openModal({
    title: `编辑近况 · ${labelKey}`,
    build(body) {
      body.append(title.label, note.label);
    },
    async onSubmit() {
      const nextTitle = title.input.value.trim();
      const nextNote = note.textarea.value.trim();
      const { commit } = await saveJson<NowData>(
        active,
        'src/data/now.json',
        (prev) => ({
          ...prev,
          updatedAt: currentMonth(),
          items: prev.items.map((item) =>
            item.label === labelKey ? { ...item, title: nextTitle, note: nextNote } : item,
          ),
        }),
        `更新近况：${labelKey}`,
      );

      const h3 = cardEl.querySelector('h3');
      const p = cardEl.querySelector('.card-note');
      if (h3) h3.textContent = nextTitle;
      if (p) p.textContent = nextNote;
      flashElement(cardEl);
      void trackDeploy(active, commit.sha, commit.html_url, `近况 ${labelKey} 已保存`);
    },
  });
}

async function openProjectEditor(projectId?: string, cardEl?: HTMLElement) {
  const active = session;
  if (!active) return;
  let existing: Project | undefined;
  if (projectId) {
    setDockMessage('正在读取项目…');
    try {
      const list = (await fetchJson<Project[]>(active, 'src/data/projects.json')).data;
      existing = list.find((p) => p.id === projectId);
      setDockMessage('编辑模式');
    } catch (err) {
      setDockMessage(errorText(err), { error: true });
      return;
    }
    if (!existing) {
      setDockMessage('未找到该项目', { error: true });
      return;
    }
  }

  const title = makeInput('项目名称', existing?.title ?? '', { required: true, placeholder: '例如：个人数字客厅' });
  const summary = makeTextarea('简介', existing?.summary ?? '', { rows: 3, required: true });
  const tags = makeInput('技术栈', existing?.tags.join(', ') ?? '', { hint: '用逗号分隔，如 Python, TypeScript' });
  const row = el('div', 'studio-row-2');
  const status = makeInput('状态', existing?.status ?? '进行中', { required: true });
  const year = makeInput('年份', String(existing?.year ?? new Date().getFullYear()), { type: 'number', required: true });
  row.append(status.label, year.label);
  const githubUrl = makeInput('GitHub 链接', existing?.githubUrl ?? '', { type: 'url', hint: '可选' });
  const demoUrl = makeInput('在线预览链接', existing?.demoUrl ?? '', { type: 'url', hint: '可选' });
  const featured = makeCheckbox('在首页「精选项目」中展示', existing?.featured ?? true);

  openModal({
    title: existing ? '编辑项目' : '新增项目',
    dangerLabel: existing ? '删除项目' : undefined,
    build(body) {
      body.append(title.label, summary.label, tags.label, row, githubUrl.label, demoUrl.label, featured.label);
    },
    async onSubmit() {
      const gh = githubUrl.input.value.trim();
      const dm = demoUrl.input.value.trim();
      if (gh && !webUrl(gh)) throw new Error('GitHub 链接需以 http:// 或 https:// 开头。');
      if (dm && !webUrl(dm)) throw new Error('预览链接需以 http:// 或 https:// 开头。');

      const nextProject: Project = {
        id: existing?.id ?? crypto.randomUUID().slice(0, 8),
        title: title.input.value.trim(),
        summary: summary.textarea.value.trim(),
        tags: tags.input.value.split(/[,，]/).map((s) => s.trim()).filter(Boolean),
        status: status.input.value.trim(),
        year: Number(year.input.value) || new Date().getFullYear(),
        githubUrl: gh,
        demoUrl: dm,
        featured: featured.input.checked,
      };

      const { commit } = await saveJson<Project[]>(
        active,
        'src/data/projects.json',
        (prev) => existing
          ? prev.map((p) => (p.id === existing.id ? nextProject : p))
          : [nextProject, ...prev],
        `${existing ? '更新' : '新增'}项目：${nextProject.title}`,
      );

      updateProjectDom(nextProject, cardEl, !existing);
      void trackDeploy(active, commit.sha, commit.html_url, `项目「${nextProject.title}」已保存`);
    },
    onDanger: existing
      ? async () => {
          if (!window.confirm(`确定删除项目「${existing.title}」？`)) return;
          const { commit } = await saveJson<Project[]>(
            active,
            'src/data/projects.json',
            (prev) => prev.filter((p) => p.id !== existing.id),
            `删除项目：${existing.title}`,
          );
          cardEl?.remove();
          void trackDeploy(active, commit.sha, commit.html_url, `项目「${existing.title}」已删除`);
        }
      : undefined,
  });
}

function renderTagListDom(tags: string[]): HTMLUListElement | null {
  if (!tags.length) return null;
  const ul = el('ul', 'tag-list');
  for (const tag of tags) ul.append(el('li', 'tag', tag));
  return ul;
}

function updateProjectDom(project: Project, existingEl: HTMLElement | undefined, isNew: boolean) {
  const onHome = Boolean(document.querySelector('[data-studio-home-projects]'));
  const projectsList = document.querySelector<HTMLElement>('[data-studio-projects-list]');
  const homeGrid = document.querySelector<HTMLElement>('[data-studio-home-projects]');

  if (existingEl && !isNew) {
    const heading = existingEl.querySelector('h2, h3');
    if (heading) {
      const link = heading.querySelector('a');
      if (link) link.textContent = project.title;
      else heading.textContent = project.title;
    }
    const desc = existingEl.querySelector('.entry-description, .card-note');
    if (desc) desc.textContent = project.summary;
    const metaTime = existingEl.querySelector('.entry-meta time');
    const metaStatus = existingEl.querySelector('.entry-meta span');
    if (metaTime) metaTime.textContent = String(project.year);
    if (metaStatus) metaStatus.textContent = project.status;

    const oldTags = existingEl.querySelector('.tag-list');
    const nextTags = renderTagListDom(project.tags);
    if (oldTags && nextTags) oldTags.replaceWith(nextTags);
    else if (oldTags) oldTags.remove();
    else if (nextTags && desc) desc.after(nextTags);

    flashElement(existingEl);
    return;
  }

  if (projectsList) {
    const li = el('li');
    li.id = project.id;
    li.dataset.studioProject = project.id;
    const article = el('article');
    const meta = el('div', 'entry-meta');
    const t = el('time', '', String(project.year));
    t.setAttribute('datetime', String(project.year));
    meta.append(t, el('span', '', project.status));
    article.append(meta, el('h2', '', project.title), el('p', 'entry-description', project.summary));
    const tagList = renderTagListDom(project.tags);
    if (tagList) article.append(tagList);
    if (project.githubUrl || project.demoUrl) {
      const links = el('div', 'entry-links');
      if (webUrl(project.githubUrl)) {
        const a = el('a', 'text-link', 'GitHub');
        a.href = project.githubUrl;
        links.append(a);
      }
      if (webUrl(project.demoUrl)) {
        const a = el('a', 'text-link', '预览');
        a.href = project.demoUrl;
        links.append(a);
      }
      article.append(links);
    }
    li.append(article);
    decorateProjectItem(li);
    projectsList.prepend(li);
    flashElement(li);
  } else if (onHome && homeGrid && project.featured) {
    const card = el('article', 'card');
    card.dataset.studioProject = project.id;
    const h3 = el('h3');
    const a = el('a', '', project.title);
    a.href = `/projects/#${encodeURIComponent(project.id)}`;
    h3.append(a);
    card.append(h3, el('p', 'card-note', project.summary));
    const tagList = renderTagListDom(project.tags);
    if (tagList) card.append(tagList);
    decorateProjectItem(card);
    homeGrid.prepend(card);
    flashElement(card);
  }
}

async function openShelfEditor(kind: 'books' | 'games' | 'badminton', itemId?: string, itemEl?: HTMLElement) {
  const active = session;
  if (!active) return;

  let shelfData: Shelf | undefined;
  if (itemId) {
    setDockMessage('正在读取记录…');
    try {
      shelfData = (await fetchJson<Shelf>(active, 'src/data/shelf.json')).data;
      setDockMessage('编辑模式');
    } catch (err) {
      setDockMessage(errorText(err), { error: true });
      return;
    }
  }

  if (kind === 'books') {
    const existing = shelfData?.books.find((b) => b.id === itemId);
    const title = makeInput('书名', existing?.title ?? '', { required: true });
    const author = makeInput('作者', existing?.author ?? '', { required: true });
    const row = el('div', 'studio-row-2');
    const status = makeSelect('状态', BOOK_STATUS, existing?.status ?? 'reading');
    const lang = makeSelect('语言', { ZH: '中文', EN: '英文' }, existing?.lang ?? 'ZH');
    row.append(status.label, lang.label);
    const note = makeTextarea('短评 / 笔记', existing?.note ?? '', { rows: 3, required: true });

    openModal({
      title: existing ? '编辑书籍' : '添加一本书',
      dangerLabel: existing ? '移除书籍' : undefined,
      build(body) {
        body.append(title.label, author.label, row, note.label);
      },
      async onSubmit() {
        const entry = {
          id: existing?.id ?? crypto.randomUUID().slice(0, 8),
          title: title.input.value.trim(),
          author: author.input.value.trim(),
          status: status.select.value,
          lang: lang.select.value,
          note: note.textarea.value.trim(),
        };
        const { commit } = await saveJson<Shelf>(
          active,
          'src/data/shelf.json',
          (prev) => ({
            ...prev,
            books: existing ? prev.books.map((b) => (b.id === existing.id ? entry : b)) : [entry, ...prev.books],
          }),
          `${existing ? '更新' : '添加'}书单：${entry.title}`,
        );
        updateShelfBookDom(entry, itemEl, !existing);
        void trackDeploy(active, commit.sha, commit.html_url, `书单「${entry.title}」已保存`);
      },
      onDanger: existing
        ? async () => {
            if (!window.confirm(`确定移除《${existing.title}》？`)) return;
            const { commit } = await saveJson<Shelf>(
              active,
              'src/data/shelf.json',
              (prev) => ({ ...prev, books: prev.books.filter((b) => b.id !== existing.id) }),
              `移除书单：${existing.title}`,
            );
            itemEl?.remove();
            void trackDeploy(active, commit.sha, commit.html_url, `已移除「${existing.title}」`);
          }
        : undefined,
    });
    return;
  }

  if (kind === 'games') {
    const existing = shelfData?.games.find((g) => g.id === itemId);
    const title = makeInput('游戏名', existing?.title ?? '', { required: true });
    const row = el('div', 'studio-row-2');
    const platform = makeInput('平台', existing?.platform ?? 'PC', { required: true });
    const status = makeSelect('状态', GAME_STATUS, existing?.status ?? 'playing');
    row.append(platform.label, status.label);
    const note = makeTextarea('感受 / 备注', existing?.note ?? '', { rows: 3, required: true });

    openModal({
      title: existing ? '编辑游戏' : '添加一款游戏',
      dangerLabel: existing ? '移除游戏' : undefined,
      build(body) {
        body.append(title.label, row, note.label);
      },
      async onSubmit() {
        const entry = {
          id: existing?.id ?? crypto.randomUUID().slice(0, 8),
          title: title.input.value.trim(),
          platform: platform.input.value.trim(),
          status: status.select.value,
          note: note.textarea.value.trim(),
        };
        const { commit } = await saveJson<Shelf>(
          active,
          'src/data/shelf.json',
          (prev) => ({
            ...prev,
            games: existing ? prev.games.map((g) => (g.id === existing.id ? entry : g)) : [entry, ...prev.games],
          }),
          `${existing ? '更新' : '添加'}游戏：${entry.title}`,
        );
        updateShelfGameDom(entry, itemEl, !existing);
        void trackDeploy(active, commit.sha, commit.html_url, `游戏「${entry.title}」已保存`);
      },
      onDanger: existing
        ? async () => {
            if (!window.confirm(`确定移除「${existing.title}」？`)) return;
            const { commit } = await saveJson<Shelf>(
              active,
              'src/data/shelf.json',
              (prev) => ({ ...prev, games: prev.games.filter((g) => g.id !== existing.id) }),
              `移除游戏：${existing.title}`,
            );
            itemEl?.remove();
            void trackDeploy(active, commit.sha, commit.html_url, `已移除「${existing.title}」`);
          }
        : undefined,
    });
    return;
  }

  const existing = shelfData?.badminton.find((b) => b.id === itemId);
  const title = makeInput('标题', existing?.title ?? '', { required: true, placeholder: '例如：周五晚上双打两小时' });
  const date = makeInput('日期', existing?.date ?? todayIso(), { type: 'date', required: true });
  const note = makeTextarea('球局心得 / 记录', existing?.note ?? '', { rows: 3, required: true });

  openModal({
    title: existing ? '编辑羽毛球记录' : '记一条羽毛球小记',
    dangerLabel: existing ? '删除记录' : undefined,
    build(body) {
      body.append(title.label, date.label, note.label);
    },
    async onSubmit() {
      const dateVal = date.input.value.trim();
      if (!isLogDate(dateVal)) throw new Error('请选择有效日期。');
      const entry = {
        id: existing?.id ?? crypto.randomUUID().slice(0, 8),
        title: title.input.value.trim(),
        date: dateVal,
        note: note.textarea.value.trim(),
      };
      const { commit } = await saveJson<Shelf>(
        active,
        'src/data/shelf.json',
        (prev) => ({
          ...prev,
          badminton: existing
            ? prev.badminton.map((b) => (b.id === existing.id ? entry : b))
            : [entry, ...prev.badminton],
        }),
        `${existing ? '更新' : '添加'}羽毛球记录：${entry.title}`,
      );
      updateShelfBadmintonDom(entry, itemEl, !existing);
      void trackDeploy(active, commit.sha, commit.html_url, `羽毛球记录已保存`);
    },
    onDanger: existing
      ? async () => {
          if (!window.confirm(`确定删除「${existing.title}」？`)) return;
          const { commit } = await saveJson<Shelf>(
            active,
            'src/data/shelf.json',
            (prev) => ({ ...prev, badminton: prev.badminton.filter((b) => b.id !== existing.id) }),
            `删除羽毛球记录：${existing.title}`,
          );
          itemEl?.remove();
          void trackDeploy(active, commit.sha, commit.html_url, '记录已删除');
        }
      : undefined,
  });
}

function updateShelfBookDom(
  entry: Shelf['books'][number],
  existingEl: HTMLElement | undefined,
  isNew: boolean,
) {
  const fill = (li: HTMLElement) => {
    li.replaceChildren(
      el('h3', '', entry.title),
      (() => {
        const p = el('p', 'entry-meta');
        p.append(
          el('span', '', entry.author),
          el('span', '', BOOK_STATUS[entry.status] ?? entry.status),
          el('span', 'tag', entry.lang),
        );
        return p;
      })(),
      el('p', 'entry-description', entry.note),
    );
    li.dataset.studioBook = entry.id;
    decorateShelfItem(li, 'books', entry.id);
  };

  if (existingEl && !isNew) {
    fill(existingEl);
    flashElement(existingEl);
    return;
  }
  const list = document.querySelector<HTMLElement>('[data-studio-shelf-list="books"]');
  if (list) {
    const li = el('li');
    fill(li);
    list.prepend(li);
    flashElement(li);
  }
}

function updateShelfGameDom(
  entry: Shelf['games'][number],
  existingEl: HTMLElement | undefined,
  isNew: boolean,
) {
  const fill = (li: HTMLElement) => {
    li.replaceChildren(
      el('h3', '', entry.title),
      (() => {
        const p = el('p', 'entry-meta');
        p.append(el('span', '', entry.platform), el('span', '', GAME_STATUS[entry.status] ?? entry.status));
        return p;
      })(),
      el('p', 'entry-description', entry.note),
    );
    li.dataset.studioGame = entry.id;
    decorateShelfItem(li, 'games', entry.id);
  };

  if (existingEl && !isNew) {
    fill(existingEl);
    flashElement(existingEl);
    return;
  }
  const list = document.querySelector<HTMLElement>('[data-studio-shelf-list="games"]');
  if (list) {
    const li = el('li');
    fill(li);
    list.prepend(li);
    flashElement(li);
  }
}

function updateShelfBadmintonDom(
  entry: Shelf['badminton'][number],
  existingEl: HTMLElement | undefined,
  isNew: boolean,
) {
  const fill = (li: HTMLElement) => {
    const t = el('time', '', entry.date.replaceAll('-', '.'));
    t.setAttribute('datetime', entry.date);
    const p = el('p', 'entry-meta');
    p.append(t);
    li.replaceChildren(el('h3', '', entry.title), p, el('p', 'entry-description', entry.note));
    li.dataset.studioBadminton = entry.id;
    decorateShelfItem(li, 'badminton', entry.id);
  };

  if (existingEl && !isNew) {
    fill(existingEl);
    flashElement(existingEl);
    return;
  }
  const list = document.querySelector<HTMLElement>('[data-studio-shelf-list="badminton"]');
  if (list) {
    const li = el('li');
    fill(li);
    list.prepend(li);
    flashElement(li);
  }
}

function updateCustomCategoryCount(categoryId: string, count: number) {
  const meta = document.querySelector<HTMLElement>(`[data-studio-custom-count="${CSS.escape(categoryId)}"]`);
  if (meta) meta.textContent = `${String(count).padStart(2, '0')} ITEMS`;
  const section = document.querySelector<HTMLElement>(`[data-studio-custom-category="${CSS.escape(categoryId)}"]`);
  if (!section) return;
  const emptyHint = section.querySelector<HTMLElement>('[data-empty-hint]');
  if (count === 0 && !emptyHint) {
    const p = el('p', 'card-note', '还没有记录。');
    p.dataset.emptyHint = '';
    section.append(p);
  } else if (count > 0 && emptyHint) {
    emptyHint.remove();
  }
}

function decorateCustomShelfItem(node: HTMLElement, categoryId: string, itemId: string) {
  attachCardActions(node, [
    createIconButton('✎', '编辑记录', () => { void openShelfCustomItemEditor(categoryId, itemId, node); }),
  ]);
}

function decorateCustomCategoryHeading(section: HTMLElement, categoryId: string) {
  const heading = section.querySelector<HTMLElement>(`[data-studio-custom-heading="${CSS.escape(categoryId)}"]`);
  if (!heading) return;
  heading.classList.add('studio-heading-wrap');
  const existingControls = heading.querySelectorAll('.studio-add-btn, .studio-inline-actions');
  for (const node of existingControls) node.remove();
  heading.append(
    createAddButton('添加记录', () => { void openShelfCustomItemEditor(categoryId); }),
    (() => {
      const actions = el('span', 'studio-inline-actions');
      actions.append(createIconButton('✎', '编辑分类', () => { void openShelfCustomCategoryEditor(categoryId, section); }));
      return actions;
    })(),
  );
}

function renderCustomCategorySection(category: ShelfCustomCategory): HTMLElement {
  const section = el('section');
  section.dataset.category = category.id;
  section.dataset.studioCustomCategory = category.id;
  section.setAttribute('aria-labelledby', `shelf-${category.id}`);

  const head = el('div', 'shelf-section-head');
  const h2 = el('h2', '', category.title);
  h2.id = `shelf-${category.id}`;
  h2.dataset.studioCustomHeading = category.id;

  const meta = el('span', 'section-meta', `${String(category.items.length).padStart(2, '0')} ITEMS`);
  meta.lang = 'en';
  meta.dataset.studioCustomCount = category.id;
  head.append(h2, meta);

  const ul = el('ul', 'entry-list entry-grid');
  ul.dataset.studioShelfList = category.id;

  section.append(head, ul);
  if (category.items.length === 0) {
    const empty = el('p', 'card-note', '还没有记录。');
    empty.dataset.emptyHint = '';
    section.append(empty);
  }
  decorateCustomCategoryHeading(section, category.id);
  return section;
}

function updateShelfCustomItemDom(
  categoryId: string,
  entry: ShelfCustomItem,
  existingEl: HTMLElement | undefined,
  isNew: boolean,
  totalCount: number,
) {
  const fill = (li: HTMLElement) => {
    const nodes: HTMLElement[] = [el('h3', '', entry.title)];
    if (entry.tag || entry.meta) {
      const p = el('p', 'entry-meta');
      if (entry.tag) p.append(el('span', 'tag', entry.tag));
      if (entry.meta) p.append(el('span', '', entry.meta));
      nodes.push(p);
    }
    nodes.push(el('p', 'entry-description', entry.note));
    li.replaceChildren(...nodes);
    li.dataset.studioCustomItem = entry.id;
    li.dataset.studioCustomCat = categoryId;
    decorateCustomShelfItem(li, categoryId, entry.id);
  };

  if (existingEl && !isNew) {
    fill(existingEl);
    flashElement(existingEl);
    updateCustomCategoryCount(categoryId, totalCount);
    return;
  }
  const list = document.querySelector<HTMLElement>(`[data-studio-shelf-list="${CSS.escape(categoryId)}"]`);
  if (list) {
    const li = el('li');
    fill(li);
    list.prepend(li);
    flashElement(li);
  }
  updateCustomCategoryCount(categoryId, totalCount);
}

async function openShelfCustomCategoryEditor(categoryId?: string, sectionEl?: HTMLElement) {
  const active = session;
  if (!active) return;

  let existing: ShelfCustomCategory | undefined;
  if (categoryId) {
    setDockMessage('正在读取生活角落…');
    try {
      const shelfData = (await fetchJson<Shelf>(active, 'src/data/shelf.json')).data;
      existing = (shelfData.custom ?? []).find((c) => c.id === categoryId);
      setDockMessage('编辑模式');
    } catch (err) {
      setDockMessage(errorText(err), { error: true });
      return;
    }
    if (!existing) {
      setDockMessage('未找到该自定义分类。', { error: true });
      return;
    }
  }

  const title = makeInput('分类名称', existing?.title ?? '', { required: true, placeholder: '例如：影视、装备、音乐' });
  const label = makeInput('英文副标（选填）', existing?.label ?? '', { placeholder: '例如：Watch、Gear、Audio' });

  openModal({
    title: existing ? `编辑分类：${existing.title}` : '新增生活角落分类',
    dangerLabel: existing ? '删除分类' : undefined,
    build(body) {
      body.append(title.label, label.label);
    },
    async onSubmit() {
      const nextTitle = title.input.value.trim();
      const nextLabel = label.input.value.trim();
      const nextId = existing?.id ?? `c-${crypto.randomUUID().slice(0, 8)}`;

      const { data, commit } = await saveJson<Shelf>(
        active,
        'src/data/shelf.json',
        (prev) => {
          const list = prev.custom ?? [];
          if (existing) {
            return {
              ...prev,
              custom: list.map((cat) => (
                cat.id === existing.id
                  ? { ...cat, title: nextTitle, ...(nextLabel ? { label: nextLabel } : { label: undefined }) }
                  : cat
              )),
            };
          }
          const created: ShelfCustomCategory = {
            id: nextId,
            title: nextTitle,
            ...(nextLabel ? { label: nextLabel } : {}),
            items: [],
          };
          return { ...prev, custom: [...list, created] };
        },
        `${existing ? '更新' : '新增'}生活角落分类：${nextTitle}`,
      );

      const saved = (data.custom ?? []).find((c) => c.id === nextId);
      const bar = document.querySelector<HTMLElement>('[data-studio-shelf-scope] [data-filter-bar]');
      const sections = document.querySelector<HTMLElement>('[data-studio-shelf-sections]');
      const btnText = nextLabel ? `${nextTitle} ${nextLabel}` : nextTitle;

      if (existing && sectionEl) {
        const heading = sectionEl.querySelector<HTMLElement>(`[data-studio-custom-heading="${CSS.escape(existing.id)}"]`);
        if (heading) {
          heading.textContent = nextTitle;
          decorateCustomCategoryHeading(sectionEl, existing.id);
        }
        const filterBtn = bar?.querySelector<HTMLButtonElement>(`[data-filter="${CSS.escape(existing.id)}"]`);
        if (filterBtn) filterBtn.textContent = btnText;
        flashElement(sectionEl);
      } else if (saved && sections) {
        const createdSection = renderCustomCategorySection(saved);
        sections.append(createdSection);
        if (bar) {
          const filterBtn = document.createElement('button');
          filterBtn.type = 'button';
          filterBtn.dataset.filter = saved.id;
          filterBtn.setAttribute('aria-pressed', 'false');
          filterBtn.textContent = btnText;
          const addBtn = bar.querySelector('.studio-add-btn');
          if (addBtn) bar.insertBefore(filterBtn, addBtn);
          else bar.append(filterBtn);
          filterBtn.click();
        }
        flashElement(createdSection);
      }

      void trackDeploy(active, commit.sha, commit.html_url, `分类「${nextTitle}」已保存`);
    },
    onDanger: existing
      ? async () => {
          const count = existing.items.length;
          const msg = count > 0
            ? `确定删除分类「${existing.title}」及其中的 ${count} 条记录？`
            : `确定删除分类「${existing.title}」？`;
          if (!window.confirm(msg)) return;
          const { commit } = await saveJson<Shelf>(
            active,
            'src/data/shelf.json',
            (prev) => ({
              ...prev,
              custom: (prev.custom ?? []).filter((cat) => cat.id !== existing.id),
            }),
            `删除生活角落分类：${existing.title}`,
          );
          const bar = document.querySelector<HTMLElement>('[data-studio-shelf-scope] [data-filter-bar]');
          const filterBtn = bar?.querySelector<HTMLButtonElement>(`[data-filter="${CSS.escape(existing.id)}"]`);
          const wasActive = filterBtn?.getAttribute('aria-pressed') === 'true';
          filterBtn?.remove();
          sectionEl?.remove();
          if (wasActive) bar?.querySelector<HTMLButtonElement>('[data-filter="all"]')?.click();
          void trackDeploy(active, commit.sha, commit.html_url, `已删除分类「${existing.title}」`);
        }
      : undefined,
  });
}

async function openShelfCustomItemEditor(categoryId: string, itemId?: string, itemEl?: HTMLElement) {
  const active = session;
  if (!active) return;

  setDockMessage('正在读取生活角落…');
  let category: ShelfCustomCategory | undefined;
  try {
    const shelfData = (await fetchJson<Shelf>(active, 'src/data/shelf.json')).data;
    category = (shelfData.custom ?? []).find((c) => c.id === categoryId);
    setDockMessage('编辑模式');
  } catch (err) {
    setDockMessage(errorText(err), { error: true });
    return;
  }
  if (!category) {
    setDockMessage('未找到对应分类。', { error: true });
    return;
  }

  const existing = itemId ? category.items.find((item) => item.id === itemId) : undefined;
  const title = makeInput('标题', existing?.title ?? '', { required: true, placeholder: '写下名称或标题' });
  const row = el('div', 'studio-row-2');
  const tag = makeInput('小标签（选填）', existing?.tag ?? '', { placeholder: '例如：看过、常用、喜欢' });
  const meta = makeInput('副信息（选填）', existing?.meta ?? '', { placeholder: '例如：2026.11、型号、作者' });
  row.append(tag.label, meta.label);
  const note = makeTextarea('简短记录 / 感受', existing?.note ?? '', { rows: 3, required: true });

  openModal({
    title: existing ? `编辑「${category.title}」记录` : `添加「${category.title}」记录`,
    dangerLabel: existing ? '删除记录' : undefined,
    build(body) {
      body.append(title.label, row, note.label);
    },
    async onSubmit() {
      const nextTag = tag.input.value.trim();
      const nextMeta = meta.input.value.trim();
      const entry: ShelfCustomItem = {
        id: existing?.id ?? crypto.randomUUID().slice(0, 8),
        title: title.input.value.trim(),
        ...(nextTag ? { tag: nextTag } : {}),
        ...(nextMeta ? { meta: nextMeta } : {}),
        note: note.textarea.value.trim(),
      };
      const { data, commit } = await saveJson<Shelf>(
        active,
        'src/data/shelf.json',
        (prev) => ({
          ...prev,
          custom: (prev.custom ?? []).map((cat) => {
            if (cat.id !== categoryId) return cat;
            return {
              ...cat,
              items: existing
                ? cat.items.map((item) => (item.id === existing.id ? entry : item))
                : [entry, ...cat.items],
            };
          }),
        }),
        `${existing ? '更新' : '添加'}${category.title}：${entry.title}`,
      );
      const updatedCat = (data.custom ?? []).find((c) => c.id === categoryId);
      updateShelfCustomItemDom(categoryId, entry, itemEl, !existing, updatedCat?.items.length ?? 1);
      void trackDeploy(active, commit.sha, commit.html_url, `「${entry.title}」已保存`);
    },
    onDanger: existing
      ? async () => {
          if (!window.confirm(`确定删除「${existing.title}」？`)) return;
          const { data, commit } = await saveJson<Shelf>(
            active,
            'src/data/shelf.json',
            (prev) => ({
              ...prev,
              custom: (prev.custom ?? []).map((cat) => (
                cat.id === categoryId
                  ? { ...cat, items: cat.items.filter((item) => item.id !== existing.id) }
                  : cat
              )),
            }),
            `删除${category.title}：${existing.title}`,
          );
          itemEl?.remove();
          const updatedCat = (data.custom ?? []).find((c) => c.id === categoryId);
          updateCustomCategoryCount(categoryId, updatedCat?.items.length ?? 0);
          void trackDeploy(active, commit.sha, commit.html_url, `已删除「${existing.title}」`);
        }
      : undefined,
  });
}

async function openLogEditor(filename?: string) {
  const active = session;
  if (!active) return;
  const request = ++logEditorRequest;
  const parentDialog = document.activeElement?.closest<HTMLDialogElement>('dialog.studio-dialog-wide');

  let existing: LogEntryInput | undefined;
  let existingSha: string | undefined;
  if (filename) {
    setDockMessage('正在读取随记…');
    try {
      const file = await getRepoFile(active.repo, active.token, `${LOG_DIR}/${filename}`);
      if (request !== logEditorRequest || parentDialog?.open === false || document.documentElement.dataset.studioPaused === 'true') return;
      existing = parseLogMarkdown(file.content);
      existingSha = file.sha;
      setDockMessage('编辑模式');
    } catch (err) {
      if (request !== logEditorRequest || parentDialog?.open === false) return;
      if (parentDialog) {
        openModal({ title: '无法打开随记', build: (body) => body.append(el('p', 'studio-error', errorText(err))) });
      } else {
        setDockMessage(errorText(err), { error: true });
      }
      return;
    }
  }

  let projectList: Project[] = [];
  try {
    projectList = (await fetchJson<Project[]>(active, 'src/data/projects.json')).data;
  } catch {
    projectList = [];
  }
  const defaultProject = !existing
    ? (document.querySelector<HTMLElement>('[data-studio-default-project]')?.dataset.studioDefaultProject ?? '')
    : (existing.project ?? '');
  const projectOpts: Record<string, string> = { '': '不归属项目' };
  for (const item of projectList) projectOpts[item.id] = item.title;
  if (defaultProject && !projectOpts[defaultProject]) projectOpts[defaultProject] = defaultProject;

  const title = makeInput('标题', existing?.title ?? '', { required: true, placeholder: '写下这则随记的标题' });
  const row = el('div', 'studio-row-2');
  const date = makeInput('日期', existing?.date ?? todayIso(), { type: 'date', required: true });
  const tagOpts = Object.fromEntries(logTags.map((t) => [t, t]));
  const tag = makeSelect('分类', tagOpts, existing?.tag ?? (defaultProject ? 'Code' : 'English'));
  row.append(date.label, tag.label);
  const projectSelect = makeSelect('归属项目（可选，不选则为普通随记）', projectOpts, defaultProject);

  const excerpt = makeInput('简短摘要', existing?.excerpt ?? '', { hint: '可选，显示在列表中' });
  const quoteRow = el('div', 'studio-row-2');
  const quote = makeTextarea('摘录句子', existing?.quote ?? '', { rows: 2, hint: '可选（英文好句等）' });
  const quoteAuthor = makeInput('摘录出处 / 作者', existing?.quoteAuthor ?? '', { hint: '可选' });
  quoteRow.append(quote.label, quoteAuthor.label);

  const modeWrap = el('div');
  const switchBar = el('div', 'studio-mode-switch');
  const editTab = el('button', 'button button-primary', '编辑正文');
  editTab.type = 'button';
  const prevTab = el('button', 'button', '预览');
  prevTab.type = 'button';
  const uploadBtn = el('button', 'button', '上传图片');
  uploadBtn.type = 'button';
  uploadBtn.title = '选择图片文件，或直接在正文框粘贴截图 / 拖入图片';
  const aiBtn = el('button', 'button studio-ai-btn', '✦ AI 整理');
  aiBtn.type = 'button';
  aiBtn.title = '根据正文速记自动生成标题、分类、简介和 Markdown 草稿';
  const toolGroup = el('div', 'studio-mode-tools');
  toolGroup.append(uploadBtn, aiBtn);
  switchBar.append(editTab, prevTab, toolGroup);

  const toolStatus = el('p', 'studio-tool-status');
  toolStatus.setAttribute('role', 'status');
  toolStatus.hidden = true;

  const bodyField = makeTextarea('正文（支持 Markdown · 可直接粘贴或拖入图片）', existing?.body ?? '', {
    rows: 7,
    required: true,
    mono: true,
    placeholder: '记下今天的想法、贴几句速记点「✦ AI 整理」，或直接粘贴截图上传图片…',
  });
  const previewBox = el('div', 'prose studio-preview-box');
  previewBox.hidden = true;

  const setToolStatus = (msg: string, error = false) => {
    toolStatus.textContent = msg;
    toolStatus.dataset.error = error ? 'true' : 'false';
    toolStatus.hidden = !msg;
  };

  bindImageUploadControls({
    textarea: bodyField.textarea,
    uploadButton: uploadBtn,
    getSession: () => session,
    onStatus: (msg, statusOpts) => {
      setToolStatus(msg, statusOpts?.error);
      if (statusOpts?.commit && session) {
        void trackDeploy(session, statusOpts.commit.sha, statusOpts.commit.html_url, '图片已上传');
      }
    },
  });

  attachAiOrganizeControls({
    triggerButton: aiBtn,
    panelHost: modeWrap,
    fields: {
      title: title.input,
      date: date.input,
      tag: tag.select,
      excerpt: excerpt.input,
      quote: quote.textarea,
      quoteAuthor: quoteAuthor.input,
      body: bodyField.textarea,
    },
    getToken: () => session?.token,
    onStatus: (msg, error) => setToolStatus(msg, error),
  });

  editTab.addEventListener('click', () => {
    bodyField.label.hidden = false;
    bodyField.textarea.required = true;
    previewBox.hidden = true;
    editTab.classList.add('button-primary');
    prevTab.classList.remove('button-primary');
  });
  prevTab.addEventListener('click', () => {
    bodyField.label.hidden = true;
    bodyField.textarea.required = false;
    previewBox.hidden = false;
    previewBox.innerHTML = renderSimpleMarkdown(bodyField.textarea.value, resolvePreviewImageUrl);
    if (!previewBox.hasChildNodes()) previewBox.textContent = '正文预览会显示在这里。';
    prevTab.classList.add('button-primary');
    editTab.classList.remove('button-primary');
  });

  modeWrap.prepend(switchBar, toolStatus, bodyField.label, previewBox);

  const hideAction = existing && !existing.hidden && filename ? button('隐藏随记') : undefined;
  const editor = openModal({
    title: existing?.hidden ? '编辑隐藏随记' : existing ? '编辑随记' : '写一条新随记',
    submitLabel: existing ? '保存修改' : '发布随记',
    dangerLabel: existing ? '删除随记' : undefined,
    extraAction: hideAction,
    build(body) {
      body.append(title.label, row, projectSelect.label, excerpt.label, quoteRow, modeWrap);
    },
    async onSubmit() {
      const dateVal = date.input.value.trim();
      if (!isLogDate(dateVal)) throw new Error('请选择有效日期。');
      const bodyText = bodyField.textarea.value;
      if (!bodyText.trim()) throw new Error('请填写正文内容。');

      const entry: LogEntryInput = {
        title: title.input.value.trim(),
        date: dateVal,
        tag: (logTags.find((t) => t === tag.select.value) ?? 'Life'),
        project: projectSelect.select.value || undefined,
        excerpt: excerpt.input.value.trim(),
        quote: quote.textarea.value.trim(),
        quoteAuthor: quoteAuthor.input.value.trim(),
        hidden: existing?.hidden,
        body: bodyText,
      };

      const targetName = filename ?? buildLogFilename(entry.date, entry.title);
      const md = serializeLogMarkdown(entry);
      const res = await upsertRepoFile(
        active.repo,
        active.token,
        `${LOG_DIR}/${targetName}`,
        md,
        `${existing ? '更新' : '发布'}随记：${entry.title}`,
        existingSha,
      );

      const note: RepoLog = { name: targetName, sha: res.sha, content: md, hidden: entry.hidden === true, entry };
      if (!existing && !note.hidden) pendingPublishedLogs.set(targetName, entry);
      logManager?.update(note);
      void trackDeploy(active, res.commit.sha, res.commit.html_url, `随记「${entry.title}」已保存`);
    },
    onDanger: existing && filename && existingSha
      ? async () => {
          if (!window.confirm(`确定删除随记「${existing.title}」？`)) return;
          const commit = await deleteRepoFile(
            active.repo,
            active.token,
            `${LOG_DIR}/${filename}`,
            `删除随记：${existing.title}`,
            existingSha,
          );
          logManager?.remove(filename);
          if (document.querySelector(`[data-studio-log-article="${CSS.escape(filename)}"]`)) {
            void trackDeploy(active, commit.sha, commit.html_url, '随记已删除');
            window.setTimeout(() => { window.location.href = '/log/'; }, 900);
          } else {
            void trackDeploy(active, commit.sha, commit.html_url, '随记已删除');
          }
        }
      : undefined,
  });
  if (hideAction && filename && existing && existingSha) {
    const savedTitle = existing.title;
    let dirty = false;
    editor.addEventListener('input', () => { dirty = true; });
    const sha = existingSha;
    hideAction.addEventListener('click', () => logManager?.hide(filename, savedTitle, {
      sha, onHidden: () => editor.close(), dirty,
    }));
  }
}

function clearPendingLogBadges() {
  pendingPublishedLogs.clear();
  for (const node of document.querySelectorAll<HTMLElement>('[data-studio-pending-deploy]')) {
    delete node.dataset.studioPendingDeploy;
    node.querySelector('.studio-pending-badge')?.remove();
  }
}

function openPendingLogPreview(entry: PublishedNote) {
  openModal({
    title: entry.title,
    build(body) {
      const meta = [entry.date?.replaceAll('-', '.'), entry.tag].filter(Boolean).join(' · ');
      if (meta) body.append(el('p', 'studio-note-meta', meta));
      body.append(el('p', 'studio-dialog-note', '这篇随记正在 GitHub Pages 构建上线（约 30 秒），先为你展示本地实时预览；右下角显示「已同步上线」后即可正常打开正式链接。'));
      if (entry.quote) {
        const bq = el('blockquote', 'quote', entry.quote);
        body.append(bq);
      }
      const box = el('div', 'prose studio-preview-box');
      box.innerHTML = renderSimpleMarkdown(entry.body ?? '', resolvePreviewImageUrl);
      body.append(box);
    },
  });
}

function wirePendingLink(row: HTMLElement, link: HTMLAnchorElement, filename: string) {
  if (!pendingPublishedLogs.has(filename)) return;
  row.dataset.studioPendingDeploy = 'true';
  if (!row.querySelector('.studio-pending-badge')) {
    link.after(el('span', 'studio-pending-badge', '部署中 · 点此预览'));
  }
  link.addEventListener('click', (event) => {
    const pending = pendingPublishedLogs.get(filename);
    if (!pending) return;
    event.preventDefault();
    openPendingLogPreview(pending);
  });
}

function buildLogCardMedia(entry: PublishedNote, slug: string): HTMLAnchorElement | undefined {
  const images = extractMarkdownImages(entry.body ?? '');
  if (!images.length) return undefined;
  const link = el('a', 'log-card-media');
  link.href = `/log/${encodeURIComponent(slug)}/`;
  link.setAttribute('aria-label', `查看「${entry.title}」中的 ${images.length} 张图片`);
  const stack = el('div', 'log-photo-stack');
  stack.dataset.stacked = images.length > 1 ? 'true' : 'false';
  images.slice(0, 3).forEach((image, idx) => {
    const fig = el('figure', 'log-photo-frame');
    fig.dataset.layer = String(idx);
    const img = document.createElement('img');
    img.src = resolvePreviewImageUrl(image.url);
    img.alt = image.alt;
    img.loading = 'lazy';
    img.decoding = 'async';
    fig.append(img);
    stack.append(fig);
  });
  if (images.length > 1) stack.append(el('span', 'log-photo-count', `${images.length} 张`));
  link.append(stack);
  return link;
}

function updateLogDom(
  entry: PublishedNote,
  filename: string,
) {
  const slug = filename.replace(/\.md$/, '');
  const dateLabel = entry.date?.replaceAll('-', '.') ?? '';
  const article = document.querySelector<HTMLElement>(`[data-studio-log-article="${CSS.escape(filename)}"]`);
  if (article) {
    const h1 = article.querySelector('h1');
    const timeEl = article.querySelector('.entry-meta time');
    const tagEl = article.querySelector('.entry-meta .tag');
    const prose = article.querySelector('.prose');
    if (h1) h1.textContent = entry.title;
    if (timeEl && entry.date) {
      timeEl.textContent = dateLabel;
      timeEl.setAttribute('datetime', entry.date);
    }
    if (tagEl && entry.tag) tagEl.textContent = entry.tag;
    if (prose && entry.body !== undefined) prose.innerHTML = renderSimpleMarkdown(entry.body);
    flashElement(article);
    return;
  }

  const rowEl = document.querySelector<HTMLElement>(`[data-studio-log="${CSS.escape(filename)}"]`) ?? undefined;
  if (rowEl) {
    const t = rowEl.querySelector('time');
    const tagEl = rowEl.querySelector('.tag');
    const link = rowEl.querySelector('a');
    if (t && entry.date) {
      t.textContent = dateLabel;
      t.dateTime = entry.date;
    }
    if (tagEl && entry.tag) tagEl.textContent = entry.tag;
    if (link) link.textContent = entry.title;
    if (rowEl.hasAttribute('data-category')) {
      rowEl.dataset.category = entry.tag ?? '';
      const card = rowEl.querySelector<HTMLElement>('.log-timeline-card');
      const contentHost = card?.querySelector<HTMLElement>('.log-timeline-body') ?? card;
      for (const [selector, name, className, value] of [
        ['.entry-description', 'p', 'entry-description', entry.excerpt],
        ['.quote-preview', 'blockquote', 'quote quote-preview', entry.quote],
      ] as const) {
        contentHost?.querySelector(selector)?.remove();
        if (value) {
          const detail = el(name, className, value);
          if (name === 'blockquote' && entry.tag === 'English') detail.lang = 'en';
          contentHost?.append(detail);
        }
      }
      if (card && entry.body !== undefined) {
        card.querySelector('.log-card-media')?.remove();
        const media = buildLogCardMedia(entry, slug);
        card.classList.toggle('has-media', Boolean(media));
        if (media) {
          wirePendingLink(rowEl, media, filename);
          card.append(media);
        }
      }
    }
    if (rowEl.parentElement?.matches('[data-studio-log-list]')) {
      placeLogTimelineRow(rowEl.parentElement, rowEl, filename, entry.date ?? '');
    }
    flashElement(rowEl);
    return;
  }

  const homeLogList = document.querySelector<HTMLElement>('[data-studio-home-logs]');
  if (homeLogList) {
    const li = el('li', 'log-row');
    li.dataset.studioLog = filename;
    const t = el('time', '', dateLabel);
    if (entry.date) t.dateTime = entry.date;
    const a = el('a', '', entry.title);
    a.href = `/log/${encodeURIComponent(slug)}/`;
    li.append(t, el('span', entry.tag ? 'tag' : '', entry.tag), a);
    wirePendingLink(li, a, filename);
    decorateLogRow(li);
    homeLogList.prepend(li);
    flashElement(li);
    return;
  }

  const fullLogList = document.querySelector<HTMLElement>('[data-studio-log-list]');
  if (fullLogList) {
    const li = el('li', 'log-timeline-item');
    li.dataset.category = entry.tag ?? '';
    li.dataset.studioLog = filename;
    const dot = el('span', 'log-timeline-dot');
    dot.setAttribute('aria-hidden', 'true');
    const art = el('article', 'log-timeline-card');
    const bodyWrap = el('div', 'log-timeline-body');
    const meta = el('p', 'entry-meta');
    if (entry.date) {
      const t = el('time', '', dateLabel);
      t.dateTime = entry.date;
      meta.append(t);
    }
    if (entry.tag) meta.append(el('span', 'tag', entry.tag));
    const h2 = el('h2');
    const a = el('a', '', entry.title);
    a.href = `/log/${encodeURIComponent(slug)}/`;
    h2.append(a);
    if (meta.hasChildNodes()) bodyWrap.append(meta);
    bodyWrap.append(h2);
    wirePendingLink(li, a, filename);
    if (entry.excerpt) bodyWrap.append(el('p', 'entry-description', entry.excerpt));
    if (entry.quote) {
      const quote = el('blockquote', 'quote quote-preview', entry.quote);
      if (entry.tag === 'English') quote.lang = 'en';
      bodyWrap.append(quote);
    }
    art.append(bodyWrap);
    const media = buildLogCardMedia(entry, slug);
    if (media) {
      art.classList.add('has-media');
      wirePendingLink(li, media, filename);
      art.append(media);
    }
    li.append(dot, art);
    decorateLogRow(li);
    placeLogTimelineRow(fullLogList, li, filename, entry.date ?? '');
    flashElement(art);
  }
}

async function openAboutIntroEditor() {
  const active = session;
  if (!active) return;
  setDockMessage('正在读取关于页…');
  let about: About;
  try {
    about = (await fetchJson<About>(active, 'src/data/about.json')).data;
    setDockMessage('编辑模式');
  } catch (err) {
    setDockMessage(errorText(err), { error: true });
    return;
  }

  const headline = makeInput('标题', about.headline, { required: true });
  const paragraphs = makeTextarea('自我介绍', about.paragraphs.join('\n\n'), {
    rows: 7,
    required: true,
    hint: '按换行分段',
  });
  const colophon = makeTextarea('关于这个小站', about.colophon, { rows: 3, required: true });

  openModal({
    title: '编辑关于页简介',
    build(body) {
      body.append(headline.label, paragraphs.label, colophon.label);
    },
    async onSubmit() {
      const nextParas = paragraphs.textarea.value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      if (!nextParas.length) throw new Error('请至少写一段自我介绍。');
      const { data, commit } = await saveJson<About>(
        active,
        'src/data/about.json',
        (prev) => ({
          ...prev,
          headline: headline.input.value.trim(),
          paragraphs: nextParas,
          colophon: colophon.textarea.value.trim(),
        }),
        '更新关于页自我介绍',
      );

      const h1 = document.querySelector('[data-studio-about-intro] h1');
      if (h1) h1.textContent = data.headline;
      const prose = document.querySelector('[data-studio-about-prose]');
      if (prose) {
        prose.replaceChildren(...data.paragraphs.map((p) => el('p', '', p)));
        flashElement(prose);
      }
      const col = document.querySelector('[data-studio-about-colophon] p');
      if (col) col.textContent = data.colophon;
      void trackDeploy(active, commit.sha, commit.html_url, '关于页已保存');
    },
  });
}

async function openAboutHabitEditor(index?: number, cardEl?: HTMLElement) {
  const active = session;
  if (!active) return;
  let about: About | undefined;
  if (index !== undefined) {
    about = (await fetchJson<About>(active, 'src/data/about.json')).data;
  }
  const existing = index !== undefined ? about?.habits[index] : undefined;

  const title = makeInput('习惯名称', existing?.title ?? '', { required: true, placeholder: '例如：看书 / 学英语' });
  const note = makeTextarea('说明', existing?.note ?? '', { rows: 3, required: true });

  openModal({
    title: existing ? '编辑习惯' : '新增习惯',
    dangerLabel: existing ? '删除习惯' : undefined,
    build(body) {
      body.append(title.label, note.label);
    },
    async onSubmit() {
      const entry = { title: title.input.value.trim(), note: note.textarea.value.trim() };
      const { commit } = await saveJson<About>(
        active,
        'src/data/about.json',
        (prev) => ({
          ...prev,
          habits: index !== undefined
            ? prev.habits.map((h, i) => (i === index ? entry : h))
            : [...prev.habits, entry],
        }),
        `${existing ? '更新' : '新增'}习惯：${entry.title}`,
      );
      if (cardEl && index !== undefined) {
        const h3 = cardEl.querySelector('h3');
        const p = cardEl.querySelector('.card-note');
        if (h3) h3.textContent = entry.title;
        if (p) p.textContent = entry.note;
        flashElement(cardEl);
      } else {
        const grid = document.querySelector<HTMLElement>('[data-studio-habits-list]');
        if (grid) {
          const card = el('article', 'card');
          card.append(el('h3', '', entry.title), el('p', 'card-note', entry.note));
          grid.append(card);
          flashElement(card);
        }
      }
      void trackDeploy(active, commit.sha, commit.html_url, `习惯「${entry.title}」已保存`);
    },
    onDanger: existing && index !== undefined
      ? async () => {
          if (!window.confirm(`确定删除习惯「${existing.title}」？`)) return;
          const { commit } = await saveJson<About>(
            active,
            'src/data/about.json',
            (prev) => ({ ...prev, habits: prev.habits.filter((_, i) => i !== index) }),
            `删除习惯：${existing.title}`,
          );
          cardEl?.remove();
          void trackDeploy(active, commit.sha, commit.html_url, '习惯已删除');
        }
      : undefined,
  });
}

async function openAboutSkillEditor(index?: number, itemEl?: HTMLElement) {
  const active = session;
  if (!active) return;
  let about: About | undefined;
  if (index !== undefined) {
    about = (await fetchJson<About>(active, 'src/data/about.json')).data;
  }
  const existing = index !== undefined ? about?.skills[index] : undefined;

  const title = makeInput('分组名称', existing?.title ?? '', { required: true, placeholder: '例如：网页 / 实验与日常' });
  const items = makeInput('工具列表', existing?.items.join(', ') ?? '', { required: true, hint: '用逗号分隔' });

  openModal({
    title: existing ? '编辑工具分组' : '新增工具分组',
    dangerLabel: existing ? '删除分组' : undefined,
    build(body) {
      body.append(title.label, items.label);
    },
    async onSubmit() {
      const list = items.input.value.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
      if (!list.length) throw new Error('请填写至少一项工具。');
      const entry = { title: title.input.value.trim(), items: list };
      const { commit } = await saveJson<About>(
        active,
        'src/data/about.json',
        (prev) => ({
          ...prev,
          skills: index !== undefined
            ? prev.skills.map((s, i) => (i === index ? entry : s))
            : [...prev.skills, entry],
        }),
        `${existing ? '更新' : '新增'}常用工具：${entry.title}`,
      );
      if (itemEl && index !== undefined) {
        const h3 = itemEl.querySelector('h3');
        const p = itemEl.querySelector('.entry-description');
        if (h3) h3.textContent = entry.title;
        if (p) p.textContent = entry.items.join(' · ');
        flashElement(itemEl);
      } else {
        const ul = document.querySelector<HTMLElement>('[data-studio-skills-list]');
        if (ul) {
          const li = el('li');
          li.append(el('h3', '', entry.title), el('p', 'entry-description', entry.items.join(' · ')));
          ul.append(li);
          flashElement(li);
        }
      }
      void trackDeploy(active, commit.sha, commit.html_url, '常用工具已保存');
    },
    onDanger: existing && index !== undefined
      ? async () => {
          if (!window.confirm(`确定删除分组「${existing.title}」？`)) return;
          const { commit } = await saveJson<About>(
            active,
            'src/data/about.json',
            (prev) => ({ ...prev, skills: prev.skills.filter((_, i) => i !== index) }),
            `删除常用工具：${existing.title}`,
          );
          itemEl?.remove();
          void trackDeploy(active, commit.sha, commit.html_url, '分组已删除');
        }
      : undefined,
  });
}

/* ---------- Quick login modal (Cmd/Ctrl + Shift + E or Shift+click footer) ---------- */

function openQuickLoginModal() {
  const repo = defaultRepo();
  const token = makeInput('GitHub Fine-grained PAT', '', {
    type: 'password',
    required: true,
    placeholder: 'github_pat_...',
    mono: true,
  });
  const tip = el(
    'p',
    'studio-hint',
    `仅保存在本机浏览器，用于直接提交到 ${repo.owner}/${repo.name}（${repo.branch}）。连接后页面上会出现「+」与编辑按钮。`,
  );

  openModal({
    title: '开启站内编辑模式',
    submitLabel: '连接并开启',
    build(body) {
      body.append(token.label, tip);
    },
    async onSubmit() {
      const candidate: Session = { repo, token: token.input.value.trim() };
      await verifyRepoAccess(candidate.repo, candidate.token);
      localStorage.setItem(SESSION_KEY, JSON.stringify(candidate));
      localStorage.removeItem(PAUSED_KEY);
      session = candidate;
      mountStudio();
      setDockMessage('已连接 · 点击页面上的「+」或「✎」即可编辑');
    },
  });
}

/* ---------- DOM decorators ---------- */

function decorateProjectItem(node: HTMLElement) {
  const id = node.dataset.studioProject;
  if (!id) return;
  attachCardActions(node, [
    createIconButton('✎', '编辑项目', () => { void openProjectEditor(id, node); }),
  ]);
}

function decorateShelfItem(node: HTMLElement, kind: 'books' | 'games' | 'badminton', id: string) {
  attachCardActions(node, [
    createIconButton('✎', '编辑', () => { void openShelfEditor(kind, id, node); }),
  ]);
}

function decorateLogRow(node: HTMLElement) {
  const filename = node.dataset.studioLog;
  if (!filename) return;
  attachCardActions(node, [
    createIconButton('✎', '编辑随记', () => { void openLogEditor(filename); }),
    createIconButton('隐藏', '隐藏随记', () => {
      logManager?.hide(filename, node.querySelector('a')?.textContent ?? filename);
    }),
  ]);
}

function injectInlineControls() {
  // 1. Hero edit button
  const hero = document.querySelector<HTMLElement>('[data-studio-hero]');
  if (hero) {
    attachCardActions(hero, [
      createIconButton('✎ 编辑介绍', '编辑首页介绍与站点署名', () => { void openHeroEditor(); }),
    ]);
  }

  // 2. Now cards
  for (const card of document.querySelectorAll<HTMLElement>('[data-studio-now-item]')) {
    const label = card.dataset.studioNowItem;
    if (!label) continue;
    attachCardActions(card, [
      createIconButton('✎', `编辑 ${label}`, () => { void openNowEditor(label, card); }),
    ]);
  }

  // 3. "+" Add buttons on headings
  const addConfigs: Record<string, { label: string; action: () => void }> = {
    project: { label: '新增项目', action: () => { void openProjectEditor(); } },
    log: { label: '写随记', action: () => { void openLogEditor(); } },
    book: { label: '加一本书', action: () => { void openShelfEditor('books'); } },
    game: { label: '加款游戏', action: () => { void openShelfEditor('games'); } },
    badminton: { label: '记次打球', action: () => { void openShelfEditor('badminton'); } },
    habit: { label: '新增习惯', action: () => { void openAboutHabitEditor(); } },
    skill: { label: '新增工具', action: () => { void openAboutSkillEditor(); } },
  };

  for (const host of document.querySelectorAll<HTMLElement>('[data-studio-add]')) {
    const kind = host.dataset.studioAdd ?? '';
    const cfg = addConfigs[kind];
    if (!cfg) continue;
    host.classList.add('studio-heading-wrap');
    host.append(createAddButton(cfg.label, cfg.action));
  }

  // 4. Existing project cards
  for (const node of document.querySelectorAll<HTMLElement>('[data-studio-project]')) {
    decorateProjectItem(node);
  }

  // 5. Existing shelf items
  for (const node of document.querySelectorAll<HTMLElement>('[data-studio-book]')) {
    if (node.dataset.studioBook) decorateShelfItem(node, 'books', node.dataset.studioBook);
  }
  for (const node of document.querySelectorAll<HTMLElement>('[data-studio-game]')) {
    if (node.dataset.studioGame) decorateShelfItem(node, 'games', node.dataset.studioGame);
  }
  for (const node of document.querySelectorAll<HTMLElement>('[data-studio-badminton]')) {
    if (node.dataset.studioBadminton) decorateShelfItem(node, 'badminton', node.dataset.studioBadminton);
  }
  const shelfFilterBar = document.querySelector<HTMLElement>('[data-studio-shelf-scope] [data-filter-bar]');
  if (shelfFilterBar) {
    shelfFilterBar.append(createAddButton('新增分类', () => { void openShelfCustomCategoryEditor(); }));
  }
  for (const section of document.querySelectorAll<HTMLElement>('[data-studio-custom-category]')) {
    const catId = section.dataset.studioCustomCategory;
    if (catId) decorateCustomCategoryHeading(section, catId);
  }
  for (const node of document.querySelectorAll<HTMLElement>('[data-studio-custom-item]')) {
    const itemId = node.dataset.studioCustomItem;
    const catId = node.dataset.studioCustomCat;
    if (itemId && catId) decorateCustomShelfItem(node, catId, itemId);
  }

  // 6. Log rows & detail article
  for (const node of document.querySelectorAll<HTMLElement>('[data-studio-log]')) {
    decorateLogRow(node);
  }
  const article = document.querySelector<HTMLElement>('[data-studio-log-article]');
  if (article?.dataset.studioLogArticle) {
    const file = article.dataset.studioLogArticle;
    const header = article.querySelector<HTMLElement>('.article-header');
    if (header) {
      const actions = el('span', 'studio-inline-actions');
      actions.append(
        createIconButton('✎ 编辑这篇', '编辑这篇随记', () => { void openLogEditor(file); }),
        createIconButton('隐藏这篇', '隐藏这篇随记', () => {
          logManager?.hide(file, article.querySelector('h1')?.textContent ?? file);
        }),
      );
      header.querySelector('.entry-meta')?.append(actions);
    }
  }

  // 7. About page sections
  const aboutIntro = document.querySelector<HTMLElement>('[data-studio-about-intro]');
  if (aboutIntro) {
    const h1 = aboutIntro.querySelector('h1');
    if (h1) {
      const wrap = el('span', 'studio-inline-actions');
      wrap.append(createIconButton('✎ 编辑简介', '编辑关于页简介', () => { void openAboutIntroEditor(); }));
      h1.append(wrap);
    }
  }

  for (const card of document.querySelectorAll<HTMLElement>('[data-studio-habit]')) {
    const idx = Number(card.dataset.studioHabit);
    if (Number.isNaN(idx)) continue;
    attachCardActions(card, [
      createIconButton('✎', '编辑习惯', () => { void openAboutHabitEditor(idx, card); }),
    ]);
  }

  for (const item of document.querySelectorAll<HTMLElement>('[data-studio-skill]')) {
    const idx = Number(item.dataset.studioSkill);
    if (Number.isNaN(idx)) continue;
    attachCardActions(item, [
      createIconButton('✎', '编辑工具分组', () => { void openAboutSkillEditor(idx, item); }),
    ]);
  }

  const contactHeading = document.querySelector<HTMLElement>('[data-studio-contact]');
  if (contactHeading) {
    contactHeading.classList.add('studio-heading-wrap');
    contactHeading.append(
      createIconButton('✎ 编辑', '编辑联系方式与站点设置', () => { void openHeroEditor(); }),
    );
  }
}

function setPaused(paused: boolean) {
  document.documentElement.dataset.studioPaused = paused ? 'true' : 'false';
  try {
    if (paused) localStorage.setItem(PAUSED_KEY, '1');
    else localStorage.removeItem(PAUSED_KEY);
  } catch {}
  if (dockDot) dockDot.dataset.off = paused ? 'true' : 'false';
  if (dockToggleBtn) {
    dockToggleBtn.textContent = paused ? '开启编辑' : '预览效果';
    dockToggleBtn.dataset.active = paused ? 'false' : 'true';
  }
  if (dockStatus && (dockStatus.textContent === '编辑模式' || dockStatus.textContent === '预览中')) {
    dockStatus.textContent = paused ? '预览中' : '编辑模式';
  }
  if (dockStudioBtn) dockStudioBtn.hidden = paused;
  if (paused) refreshLogFilter();
  else logManager?.resume();
}

function mountDock() {
  dockEl = el('aside', 'studio-dock');
  dockEl.setAttribute('aria-label', '站内编辑状态');
  dockDot = el('span', 'studio-dock-dot');
  dockStatus = el('span', 'studio-dock-status', '编辑模式');
  dockStatus.setAttribute('role', 'status');
  dockLink = el('a', 'studio-dock-link');
  dockLink.target = '_blank';
  dockLink.rel = 'noopener noreferrer';
  dockLink.hidden = true;

  dockToggleBtn = el('button', 'studio-dock-btn', '预览效果');
  dockToggleBtn.type = 'button';
  dockToggleBtn.addEventListener('click', () => {
    const isPaused = document.documentElement.dataset.studioPaused === 'true';
    setPaused(!isPaused);
  });

  dockStudioBtn = button('发布台', 'studio-dock-btn studio-dock-publish');
  dockStudioBtn.setAttribute('aria-haspopup', 'dialog');
  dockStudioBtn.addEventListener('click', () => logManager?.open());

  const logoutBtn = el('button', 'studio-dock-btn', '退出');
  logoutBtn.type = 'button';
  logoutBtn.title = '退出编辑并清除本机令牌';
  logoutBtn.addEventListener('click', () => {
    if (!window.confirm('退出编辑模式并清除本机保存的 GitHub 令牌？')) return;
    try {
      localStorage.removeItem(SESSION_KEY);
      localStorage.removeItem(PAUSED_KEY);
    } catch {}
    window.location.reload();
  });

  dockEl.append(dockDot, dockStatus, dockLink, dockStudioBtn, dockToggleBtn, logoutBtn);
  document.body.append(dockEl);

  let savedPaused = false;
  try { savedPaused = localStorage.getItem(PAUSED_KEY) === '1'; } catch {}
  setPaused(savedPaused);
}

function mountStudio() {
  if (mounted || !session) return;
  const active = session;
  mounted = true;
  logManager = createLogManager(active, {
    edit: openLogEditor,
    showPublished: updateLogDom,
    track: (commit, label) => { void trackDeploy(active, commit.sha, commit.html_url, label); },
    report: (message) => setDockMessage(message, { error: true }),
  });
  injectInlineControls();
  mountDock();
}

/* ---------- Boot ---------- */

session = readSession();
if (session) {
  mountStudio();
}

// Secret owner trigger on any public page (no UI footprint for normal visitors):
// 1. Cmd/Ctrl + Shift + E
// 2. Shift + Click on the header wordmark
window.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'e') {
    e.preventDefault();
    if (document.querySelector('dialog[open]')) return;
    if (session) {
      setPaused(document.documentElement.dataset.studioPaused !== 'true');
    } else {
      openQuickLoginModal();
    }
  }
});

document.querySelector('.wordmark')?.addEventListener('click', (e) => {
  if (!(e instanceof MouseEvent) || !e.shiftKey) return;
  e.preventDefault();
  if (session) setPaused(false);
  else openQuickLoginModal();
});
