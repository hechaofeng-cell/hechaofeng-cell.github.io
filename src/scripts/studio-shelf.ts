import type { Shelf,ShelfCustomCategory,ShelfCustomItem } from '../lib/site-data';
import { isLogDate } from '../lib/content-format';
import { el, errorText, makeInput, openModal } from './studio-dialog';
import { todayIso, flashElement, fetchJson, saveJson, makeTextarea, makeSelect, createAddButton, createIconButton, attachCardActions } from './studio-utils';
import type { StudioApi } from './inline-studio';

export function createShelfEditors(api: StudioApi) {
  const { setDockMessage, trackDeploy } = api;
  const BOOK_STATUS: Record<string, string> = { reading: '在读', finished: '已读', wishlist: '想读' };
  const GAME_STATUS: Record<string, string> = { playing: '在玩', finished: '已通关', favorite: '喜欢' };

  async function openShelfEditor(kind: 'books' | 'games' | 'badminton', itemId?: string, itemEl?: HTMLElement) {
    const active = api.session;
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
    const active = api.session;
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
    const active = api.session;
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

  function decorateShelfItem(node: HTMLElement, kind: 'books' | 'games' | 'badminton', id: string) {
    attachCardActions(node, [
      createIconButton('✎', '编辑', () => { void openShelfEditor(kind, id, node); }),
    ]);
  }


  return { openShelfEditor, decorateCustomShelfItem, decorateCustomCategoryHeading, openShelfCustomCategoryEditor, decorateShelfItem };
}
