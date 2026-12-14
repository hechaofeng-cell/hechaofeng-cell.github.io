import type { About } from '../lib/site-data';
import { type Repo } from '../lib/github-client';
import { emailUrl, webUrl } from '../lib/public-links';
import { el, errorText, makeInput, openModal } from './studio-dialog';
import { currentMonth, flashElement, fetchJson, saveJson, makeTextarea } from './studio-utils';
import type { StudioApi } from './inline-studio';

export function createProfileEditors(api: StudioApi) {
  const { setDockMessage, trackDeploy } = api;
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

  async function openHeroEditor() {
    const active = api.session;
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
    const active = api.session;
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

  async function openAboutIntroEditor() {
    const active = api.session;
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
    const active = api.session;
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
    const active = api.session;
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


  return { openHeroEditor, openNowEditor, openAboutIntroEditor, openAboutHabitEditor, openAboutSkillEditor };
}
