import type { Project } from '../lib/site-data';
import { webUrl } from '../lib/public-links';
import { el, errorText, makeInput, openModal } from './studio-dialog';
import { flashElement, fetchJson, saveJson, makeTextarea, makeCheckbox, createIconButton, attachCardActions } from './studio-utils';
import type { StudioApi } from './inline-studio';

export function createProjectEditors(api: StudioApi) {
  const { setDockMessage, trackDeploy } = api;
  async function openProjectEditor(projectId?: string, cardEl?: HTMLElement) {
    const active = api.session;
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

  function decorateProjectItem(node: HTMLElement) {
    const id = node.dataset.studioProject;
    if (!id) return;
    attachCardActions(node, [
      createIconButton('✎', '编辑项目', () => { void openProjectEditor(id, node); }),
    ]);
  }


  return { openProjectEditor, decorateProjectItem };
}
