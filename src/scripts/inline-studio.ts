import { getLatestDeployRun, verifyRepoAccess, type Repo } from '../lib/github-client';
import { webUrl } from '../lib/public-links';
import { button, el, makeInput, openModal } from './studio-dialog';
import { createLogManager, refreshLogFilter } from './studio-log-manager';
import { type Session, createAddButton, createIconButton, attachCardActions } from './studio-utils';
import { createShelfEditors } from './studio-shelf';
import { createLogEditors } from './studio-log';
import { createProjectEditors } from './studio-project';
import { createProfileEditors } from './studio-profile';

const SESSION_KEY = 'he-publishing-session';
const PAUSED_KEY = 'he-inline-studio-paused';


let session: Session | undefined;
let mounted = false;
let deployJob = 0;
let dockEl: HTMLElement | undefined;
let dockDot: HTMLElement | undefined;
let dockStatus: HTMLElement | undefined;
let dockToggleBtn: HTMLButtonElement | undefined;
let dockStudioBtn: HTMLButtonElement | undefined;
let dockLink: HTMLAnchorElement | undefined;
let logManager: ReturnType<typeof createLogManager> | undefined;

const api = {
  get session() { return session; },
  get logManager() { return logManager; },
  trackDeploy,
  setDockMessage,
};
export type StudioApi = typeof api;
const { openShelfEditor, decorateCustomShelfItem, decorateCustomCategoryHeading, openShelfCustomCategoryEditor, decorateShelfItem } = createShelfEditors(api);
const { openLogEditor, clearPendingLogBadges, updateLogDom, decorateLogRow } = createLogEditors(api);
const { openProjectEditor, decorateProjectItem } = createProjectEditors(api);
const { openHeroEditor, openNowEditor, openAboutIntroEditor, openAboutHabitEditor, openAboutSkillEditor } = createProfileEditors(api);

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
