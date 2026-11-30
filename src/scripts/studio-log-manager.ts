import { logTags, renderSimpleMarkdown, type LogEntryInput } from '../lib/content-format';
import { askMemoryTree, getAiEndpoint } from '../lib/ai-client';
import { resolvePreviewImageUrl } from '../lib/image-upload';
import {
  hideLog, listRepoLogs, readRepoLog, restoreLog, type RepoConnection, type RepoLog,
} from '../lib/log-visibility';
import { button, createStudioDialog, el, errorText, hideLogNotice, openModal } from './studio-dialog';

export type PublishedNote = Pick<LogEntryInput, 'title'> & Partial<LogEntryInput>;
type Commit = NonNullable<Awaited<ReturnType<typeof hideLog>>['commit']>;

interface LogManagerHooks {
  edit: (name?: string) => Promise<void>;
  showPublished: (entry: PublishedNote, name: string) => void;
  track: (commit: Commit, label: string) => void;
  report: (message: string) => void;
}

export function refreshLogFilter(list = document.querySelector('[data-studio-log-list]')) {
  list?.closest('[data-filter-scope]')?.dispatchEvent(new Event('filter:refresh'));
}

function compareNotes(date: string, name: string, otherDate: string, otherName: string) {
  return otherDate.localeCompare(date) || otherName.localeCompare(name);
}

export function placeLogTimelineRow(list: HTMLElement, row: HTMLElement, name: string, date: string) {
  row.dataset.logDate = date;
  const next = [...list.children].find((item) => {
    if (!(item instanceof HTMLElement) || item === row) return false;
    const otherName = item.dataset.studioLog ?? item.dataset.hiddenName ?? '';
    const otherDate = item.dataset.logDate ?? item.querySelector('time')?.dateTime ?? '';
    return compareNotes(date, name, otherDate, otherName) < 0;
  });
  list.insertBefore(row, next ?? null);
}

function summarize(note: RepoLog): PublishedNote {
  if (note.entry) return note.entry;
  const name = CSS.escape(note.name);
  const row = document.querySelector<HTMLElement>(`[data-studio-log="${name}"], [data-studio-log-article="${name}"]`);
  return {
    title: row?.querySelector('h1, h2 a, .log-row > a')?.textContent ?? note.name.replace(/\.md$/, ''),
    date: row?.querySelector('time')?.dateTime ?? note.name.match(/^\d{4}-\d{2}-\d{2}/)?.[0],
    tag: logTags.find((value) => value === row?.querySelector('.tag')?.textContent),
  };
}

export function createLogManager(source: RepoConnection, hooks: LogManagerHooks) {
  const timeline = document.querySelector<HTMLElement>('[data-studio-log-list]');
  const detail = document.querySelector<HTMLElement>('[data-studio-log-article]');
  let detailCard: HTMLElement | undefined;
  let detailUnavailable: HTMLElement | undefined;
  const notes = new Map<string, RepoLog>();
  let changesDuringLoad: Set<string> | undefined;
  let pending: Promise<void> | undefined;
  let loaded = false;
  let loadError = '';
  let renderManager: (() => void) | undefined;

  function hide(name: string, title: string, options?: { sha: string; onHidden: () => void; dirty: boolean }) {
    let expectedSha = options?.sha;
    openModal({
      title: '隐藏随记',
      submitLabel: '确认隐藏',
      busyLabel: '正在隐藏…',
      build(body) {
        body.append(el('h3', 'studio-preview-title', title), el('p', 'studio-dialog-note', hideLogNotice));
        if (options?.dirty) body.append(el('p', 'studio-dialog-note', '确认后会关闭编辑窗口并丢弃未保存的修改。'));
      },
      prepare: options ? undefined : async () => { expectedSha = (await readRepoLog(source, name)).sha; },
      async onSubmit() {
        if (!expectedSha) return;
        const { note, commit } = await hideLog(source, name, expectedSha);
        update(note);
        options?.onHidden();
        if (commit) hooks.track(commit, '随记已隐藏');
      },
    });
  }

  function preview(selected: RepoLog) {
    const { name, hidden } = selected;
    const summary = summarize(selected);
    const heading = el('h3', 'studio-preview-title', summary.title);
    const status = el('p', 'studio-note-meta', '正在读取随记…');
    status.setAttribute('role', 'status');
    const modes = el('div', 'studio-mode-switch');
    modes.setAttribute('role', 'group');
    modes.setAttribute('aria-label', '随记显示方式');
    modes.hidden = true;
    const renderedBtn = button('渲染预览');
    const rawBtn = button('Markdown 原文');
    modes.append(renderedBtn, rawBtn);

    const rendered = el('div', 'prose studio-preview-box');
    const raw = el('textarea', 'studio-mono');
    raw.rows = 9;
    raw.readOnly = true;
    raw.setAttribute('aria-label', 'Markdown 原文');
    rendered.hidden = raw.hidden = true;
    const edit = button('编辑随记');
    let note = selected;

    function setRaw(showRaw: boolean) {
      rendered.hidden = showRaw;
      raw.hidden = !showRaw;
      renderedBtn.classList.toggle('button-primary', !showRaw);
      rawBtn.classList.toggle('button-primary', showRaw);
      renderedBtn.setAttribute('aria-pressed', String(!showRaw));
      rawBtn.setAttribute('aria-pressed', String(showRaw));
    }
    renderedBtn.addEventListener('click', () => setRaw(false));
    rawBtn.addEventListener('click', () => setRaw(true));

    const hiddenAskWrap = hidden ? el('section', 'studio-hidden-ask') : undefined;
    if (hiddenAskWrap) {
      const askHeading = el('p', 'studio-hidden-ask-label', '带着这篇隐藏随记问 AI（仅本次主动发送，不会进入首页公开索引）');
      const askRow = el('div', 'studio-hidden-ask-row');
      const askInput = document.createElement('input');
      askInput.type = 'text';
      askInput.placeholder = '例如：帮我总结这篇隐藏随记里的核心想法…';
      const askBtn = button('提问', 'button');
      const askStatus = el('p', 'studio-tool-status');
      askStatus.hidden = true;
      const askAnswer = el('div', 'prose studio-preview-box');
      askAnswer.hidden = true;
      askRow.append(askInput, askBtn);
      hiddenAskWrap.append(askHeading, askRow, askStatus, askAnswer);

      const runAsk = () => {
        const question = askInput.value.trim();
        if (!question) {
          askInput.focus();
          return;
        }
        const endpoint = getAiEndpoint();
        if (!endpoint) {
          askStatus.textContent = '尚未配置 AI 服务地址，请先在「AI 整理」或站点设置中填入 Vercel 地址。';
          askStatus.dataset.error = 'true';
          askStatus.hidden = false;
          return;
        }
        askBtn.disabled = true;
        askBtn.textContent = '思考中…';
        askStatus.textContent = '正在结合这篇隐藏随记作答…';
        askStatus.dataset.error = 'false';
        askStatus.hidden = false;
        const summary = summarize(note);
        void askMemoryTree(endpoint, {
          question,
          contexts: [{
            id: name.replace(/\.md$/, ''),
            title: summary.title,
            date: summary.date ?? '',
            tag: summary.tag,
            content: note.entry?.body ?? note.content,
            hidden: true,
          }],
        }, source.token)
          .then((res) => {
            askStatus.hidden = true;
            askAnswer.innerHTML = renderSimpleMarkdown(res.answer, resolvePreviewImageUrl);
            askAnswer.hidden = false;
          })
          .catch((error) => {
            askStatus.textContent = errorText(error);
            askStatus.dataset.error = 'true';
            askStatus.hidden = false;
          })
          .finally(() => {
            askBtn.disabled = false;
            askBtn.textContent = '提问';
          });
      };
      askBtn.addEventListener('click', runAsk);
      askInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          runAsk();
        }
      });
    }

    const dialog = openModal({
      title: hidden ? '隐藏随记' : '随记预览',
      submitLabel: '重新公开',
      busyLabel: '正在重新公开…',
      extraAction: edit,
      build(body) {
        body.append(heading, status, modes, rendered, raw);
        if (hiddenAskWrap) body.append(hiddenAskWrap);
        if (hidden) body.append(el('p', 'studio-dialog-note', '重新公开后，随记会恢复到原来的链接。'));
      },
      async prepare() {
        try {
          note = await readRepoLog(source, name);
          if (note.hidden !== hidden) {
            update(note);
            throw new Error('随记的可见性已更新，请重新打开随记。');
          }
          const { title, date, tag } = summarize(note);
          heading.textContent = title;
          status.textContent = [date?.replaceAll('-', '.'), tag].filter(Boolean).join(' · ');
          raw.value = note.content;
          modes.hidden = false;
          renderedBtn.hidden = !note.entry;
          if (note.entry) rendered.innerHTML = renderSimpleMarkdown(note.entry.body, resolvePreviewImageUrl);
          setRaw(!note.entry);
        } catch (error) {
          status.hidden = true;
          throw error;
        }
      },
      onSubmit: hidden ? async () => {
        const result = await restoreLog(source, name, note.sha);
        update(result.note);
        if (result.commit) hooks.track(result.commit, '随记已重新公开');
      } : undefined,
    });
    edit.addEventListener('click', () => {
      dialog.close();
      void hooks.edit(name);
    });
  }

  function noteCard(note: RepoLog) {
    const { name, hidden } = note;
    const { title, date, tag } = summarize(note);
    const card = el('article', hidden ? 'studio-note-card studio-note-hidden' : 'studio-note-card');
    const open = () => preview(note);
    const titleButton = button(title, 'studio-note-title');
    titleButton.addEventListener('click', open);
    const heading = el('h3', 'studio-note-heading');
    heading.append(titleButton);
    const details = el('div', 'studio-note-details');
    if (hidden) details.append(el('span', 'studio-hidden-badge', '已隐藏 · 仅管理员可见'));
    details.append(heading, el('p', 'studio-note-meta', [date?.replaceAll('-', '.'), tag].filter(Boolean).join(' · ')));
    card.append(details);
    if (!hidden) {
      const edit = button('编辑');
      edit.addEventListener('click', () => { void hooks.edit(name); });
      const hideButton = button('隐藏');
      hideButton.addEventListener('click', () => hide(name, title));
      const actions = el('div', 'studio-note-actions');
      actions.append(edit, hideButton);
      card.append(actions);
    }
    card.addEventListener('click', (event) => {
      if (event.target instanceof Element && !event.target.closest('button, a')) open();
    });
    return card;
  }

  function renderVisibility(note: RepoLog, showPublished = false) {
    const { name, hidden } = note;
    const filename = CSS.escape(name);
    if (hidden) {
      if (timeline) {
        const summary = summarize(note);
        const row = timeline.querySelector<HTMLElement>(`[data-hidden-name="${filename}"]`)
          ?? el('li', 'log-timeline-item studio-hidden-timeline-item');
        const dot = el('span', 'log-timeline-dot');
        dot.setAttribute('aria-hidden', 'true');
        row.dataset.hiddenName = name;
        row.dataset.category = summary.tag ?? '';
        row.replaceChildren(dot, noteCard(note));
        timeline.querySelector(`[data-studio-log="${filename}"]`)?.remove();
        placeLogTimelineRow(timeline, row, name, summary.date ?? '');
      }
      document.querySelector(`[data-studio-home-logs] [data-studio-log="${filename}"]`)?.remove();
      if (detail?.dataset.studioLogArticle === name) {
        detail.hidden = true;
        detailCard?.remove();
        detailCard = el('div', 'page-content page-body studio-hidden-detail');
        detailCard.append(noteCard(note));
        detail.before(detailCard);
        if (!detailUnavailable) {
          detailUnavailable = el('div', 'page-content page-body studio-hidden-unavailable');
          const back = el('a', 'text-link', '← 返回随记');
          back.href = '/log/';
          detailUnavailable.append(el('p', 'card-note', '这篇随记暂不可见。'), back);
          detail.before(detailUnavailable);
        }
      }
      return;
    }

    const hiddenRow = timeline?.querySelector(`[data-hidden-name="${filename}"]`);
    const hiddenDetail = detail?.dataset.studioLogArticle === name && detail.hidden;
    if (showPublished || hiddenRow || hiddenDetail) hooks.showPublished(summarize(note), name);
    hiddenRow?.remove();
    if (hiddenDetail && detail) {
      detail.hidden = false;
      detailCard?.remove();
      detailUnavailable?.remove();
      detailUnavailable = undefined;
    }
  }

  function update(note: RepoLog) {
    changesDuringLoad?.add(note.name);
    notes.set(note.name, note);
    renderVisibility(note, !note.hidden);
    refreshLogFilter(timeline);
    renderManager?.();
  }

  function remove(name: string) {
    changesDuringLoad?.add(name);
    notes.delete(name);
    const filename = CSS.escape(name);
    document.querySelector(`[data-studio-log="${filename}"], [data-hidden-name="${filename}"]`)?.remove();
    refreshLogFilter(timeline);
    renderManager?.();
  }

  function load() {
    if (pending) return;
    const changes = new Set<string>();
    changesDuringLoad = changes;
    loadError = '';
    pending = listRepoLogs(source).then((entries) => {
      const incoming = new Set(entries.map((note) => note.name));
      for (const name of notes.keys()) {
        if (!incoming.has(name) && !changes.has(name)) {
          notes.delete(name);
          timeline?.querySelector(`[data-hidden-name="${CSS.escape(name)}"]`)?.remove();
        }
      }
      for (const note of entries) {
        if (changes.has(note.name)) continue;
        notes.set(note.name, note);
        renderVisibility(note);
      }
      loaded = true;
      refreshLogFilter(timeline);
    }).catch((error) => {
      loadError = errorText(error);
      if (timeline) hooks.report(loadError);
    }).finally(() => {
      pending = undefined;
      changesDuringLoad = undefined;
      renderManager?.();
    });
    renderManager?.();
  }

  function open() {
    const { dialog } = createStudioDialog('发布台', true);
    const panel = el('div', 'studio-manager-panel');
    const toolbar = el('div', 'studio-manager-toolbar');
    const status = el('p', 'studio-dialog-note');
    status.setAttribute('role', 'status');
    const newNote = button('+ 写新随记', 'button button-primary');
    newNote.addEventListener('click', () => { void hooks.edit(); });
    toolbar.append(status, newNote);
    const sections = el('div', 'studio-note-sections');
    const groups = ([['已公开', false], ['已隐藏', true]] as const).map(([label, hidden]) => {
      const section = el('section', 'studio-note-section');
      const list = el('div', 'studio-note-list');
      section.append(el('h3', 'studio-note-section-title', label), list);
      sections.append(section);
      return { hidden, list };
    });
    panel.append(toolbar, sections);
    dialog.append(panel);

    function render() {
      status.textContent = pending ? '正在读取随记…' : loadError;
      status.classList.toggle('studio-error', Boolean(loadError));
      const ordered = [...notes.values()].sort((a, b) =>
        compareNotes(a.entry?.date ?? a.name.slice(0, 10), a.name, b.entry?.date ?? b.name.slice(0, 10), b.name));
      for (const { hidden, list } of groups) {
        const cards = ordered.filter((note) => note.hidden === hidden).map(noteCard);
        list.replaceChildren(...cards);
        if (loaded && !cards.length) {
          list.append(el('p', 'studio-dialog-note', hidden ? '还没有隐藏随记。' : '还没有公开随记。'));
        }
      }
    }

    dialog.addEventListener('close', () => {
      if (renderManager === render) renderManager = undefined;
    }, { once: true });
    renderManager = render;
    document.body.append(dialog);
    dialog.showModal();
    newNote.focus();
    load();
    render();
  }

  return {
    open,
    hide,
    update,
    remove,
    resume() {
      if (timeline && !loaded) load();
      refreshLogFilter(timeline);
    },
  };
}
