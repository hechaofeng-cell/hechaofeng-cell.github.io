import type { Project } from '../lib/site-data';
import { buildLogFilename, extractMarkdownImages, isLogDate, logTags, parseLogMarkdown, renderSimpleMarkdown, serializeLogMarkdown, type LogEntryInput } from '../lib/content-format';
import { deleteRepoFile, getRepoFile, upsertRepoFile } from '../lib/github-client';
import { logDirectory as LOG_DIR, type RepoLog } from '../lib/log-visibility';
import { bindImageUploadControls, resolvePreviewImageUrl } from '../lib/image-upload';
import { attachAiOrganizeControls } from './ai-organize-panel';
import { button, el, errorText, makeInput, openModal } from './studio-dialog';
import { placeLogTimelineRow, type PublishedNote } from './studio-log-manager';
import { todayIso, flashElement, fetchJson, makeTextarea, makeSelect, createIconButton, attachCardActions } from './studio-utils';
import type { StudioApi } from './inline-studio';

export function createLogEditors(api: StudioApi) {
  const { setDockMessage, trackDeploy } = api;
  const pendingPublishedLogs = new Map<string, PublishedNote>();
  let logEditorRequest = 0;
  async function openLogEditor(filename?: string) {
    const active = api.session;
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
      getSession: () => api.session,
      onStatus: (msg, statusOpts) => {
        setToolStatus(msg, statusOpts?.error);
        if (statusOpts?.commit && api.session) {
          void trackDeploy(api.session, statusOpts.commit.sha, statusOpts.commit.html_url, '图片已上传');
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
      getToken: () => api.session?.token,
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
          ...existing,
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
        api.logManager?.update(note);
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
            api.logManager?.remove(filename);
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
      hideAction.addEventListener('click', () => api.logManager?.hide(filename, savedTitle, {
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

  function decorateLogRow(node: HTMLElement) {
    const filename = node.dataset.studioLog;
    if (!filename) return;
    attachCardActions(node, [
      createIconButton('✎', '编辑随记', () => { void openLogEditor(filename); }),
      createIconButton('隐藏', '隐藏随记', () => {
        api.logManager?.hide(filename, node.querySelector('a')?.textContent ?? filename);
      }),
    ]);
  }


  return { openLogEditor, clearPendingLogBadges, updateLogDom, decorateLogRow };
}
