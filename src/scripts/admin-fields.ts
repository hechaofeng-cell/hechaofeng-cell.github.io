import { emailUrl, webUrl } from '../lib/public-links';
import { isLogDate } from '../lib/content-format';

type RecordData = Record<string, unknown>;
type FieldKind = 'text' | 'textarea' | 'lines' | 'tags' | 'number' | 'date' | 'url' | 'email' | 'checkbox';

interface Field {
  key: string;
  label: string;
  kind?: FieldKind;
  options?: Record<string, string>;
  optional?: boolean;
}

interface Group {
  key: string;
  title: string;
  item: string;
  fields: Field[];
  fixed?: boolean;
  withId?: boolean;
}

const title = { key: 'title', label: '标题' };
const note = { key: 'note', label: '备注', kind: 'textarea' } satisfies Field;
const projects: Group = {
  key: 'projects', title: '项目列表', item: '项目', withId: true,
  fields: [
    title,
    { key: 'summary', label: '简介', kind: 'textarea' },
    { key: 'tags', label: '技术栈（用逗号分隔）', kind: 'tags', optional: true },
    { key: 'status', label: '状态' },
    { key: 'year', label: '年份', kind: 'number' },
    { key: 'githubUrl', label: 'GitHub 链接', kind: 'url', optional: true },
    { key: 'demoUrl', label: '预览链接', kind: 'url', optional: true },
    { key: 'featured', label: '在首页精选项目中展示', kind: 'checkbox' },
  ],
};

const shelf: Group[] = [
  {
    key: 'books', title: '书单', item: '书籍', withId: true,
    fields: [
      title, { key: 'author', label: '作者' },
      { key: 'status', label: '状态', options: { reading: '在读', finished: '已读', wishlist: '想读' } },
      { key: 'lang', label: '语言', options: { ZH: '中文', EN: '英文' } }, note,
    ],
  },
  {
    key: 'games', title: '游戏', item: '游戏', withId: true,
    fields: [
      title, { key: 'platform', label: '平台' },
      { key: 'status', label: '状态', options: { playing: '在玩', finished: '已通关', favorite: '喜欢' } }, note,
    ],
  },
  {
    key: 'badminton', title: '羽毛球', item: '记录', withId: true,
    fields: [title, { key: 'date', label: '日期', kind: 'date' }, note],
  },
];

const about: Field[] = [
  { key: 'headline', label: '关于页标题' },
  { key: 'paragraphs', label: '自我介绍（每行一段）', kind: 'lines' },
  { key: 'colophon', label: '建站说明', kind: 'textarea' },
];

const aboutGroups: Group[] = [
  { key: 'habits', title: '习惯角落', item: '习惯', fields: [title, note] },
  {
    key: 'skills', title: '技能栈', item: '分组',
    fields: [{ key: 'title', label: '分组名称' }, { key: 'items', label: '技能（用逗号分隔）', kind: 'tags' }],
  },
];

const site: Field[] = [
  { key: 'name', label: '站点署名' },
  { key: 'title', label: '站点标题' },
  { key: 'description', label: '站点简介' },
  { key: 'eyebrow', label: '首页主题行' },
  { key: 'heroTitle', label: '首页主标题' },
  { key: 'heroIntro', label: '首页介绍', kind: 'textarea' },
  { key: 'github', label: 'GitHub 个人主页', kind: 'url' },
  { key: 'email', label: '公开邮箱（留空即隐藏）', kind: 'email', optional: true },
  { key: 'commentsEnvId', label: '评论服务地址（Twikoo，留空即隐藏）', kind: 'url', optional: true },
];

const now: Group = {
  key: 'items', title: '近况卡片', item: '卡片', fixed: true,
  fields: [
    { key: 'label', label: '分类', options: { Reading: 'Reading', Coding: 'Coding', Badminton: 'Badminton', Playing: 'Playing' } },
    title, note,
  ],
};

export const editorInfo = {
  now: { title: '此刻近况', save: '保存近况' },
  shelf: { title: '生活角落', save: '保存角落' },
  projects: { title: '编程项目', save: '保存项目' },
  about: { title: '关于我', save: '保存关于页' },
  site: { title: '站点设置', save: '保存站点设置' },
};

export type EditorKey = keyof typeof editorInfo;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text: string, className = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function isRecord(value: unknown): value is RecordData {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseRecords(value: unknown, group: Group): RecordData[] {
  if (!Array.isArray(value) || !value.every(isRecord) || (group.fixed && value.length !== 4)) {
    throw new Error(`「${group.title}」的数据格式有误。`);
  }
  return value;
}

function fieldValue(field: Field, value: unknown, isNew: boolean): string {
  if (isNew) return '';
  if ((field.kind === 'lines' || field.kind === 'tags') && Array.isArray(value)
    && value.every((item) => typeof item === 'string')) {
    return value.join(field.kind === 'lines' ? '\n' : ', ');
  }
  if (field.kind === 'checkbox' && typeof value === 'boolean') return String(value);
  if (field.kind === 'number' && typeof value === 'number') return String(value);
  if (typeof value === 'string' && (!field.options || Object.hasOwn(field.options, value))) return value;
  throw new Error(`「${field.label}」字段格式有误。`);
}

function createField(parent: HTMLElement, field: Field, value: unknown, isNew: boolean) {
  const label = element('label', field.label);
  const initial = fieldValue(field, value, isNew);
  let control: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

  if (field.options) {
    control = document.createElement('select');
    for (const [key, text] of Object.entries(field.options)) control.add(new Option(text, key));
    if (!isNew) control.value = initial;
  } else if (field.kind === 'textarea' || field.kind === 'lines') {
    control = document.createElement('textarea');
    control.rows = field.kind === 'lines' ? 6 : 2;
    control.value = initial;
  } else {
    control = document.createElement('input');
    control.type = field.kind === 'tags' ? 'text' : field.kind ?? 'text';
    control.value = initial;
    control.checked = initial === 'true';
    if (field.kind === 'number') {
      control.min = '1000';
      control.max = '9999';
      control.step = '1';
      if (isNew) control.value = String(new Date().getFullYear());
    }
  }

  control.required = field.kind !== 'checkbox' && !field.optional;
  if (field.kind === 'checkbox') label.prepend(control);
  else label.append(control);
  parent.append(label);

  return () => {
    const value = control.value.trim();
    if (field.kind === 'checkbox' && control instanceof HTMLInputElement) return control.checked;
    if (control.required && !value) throw new Error(`请填写「${field.label}」。`);
    if (field.kind === 'number') return Number(value);
    if (field.kind === 'date' && !isLogDate(value)) throw new Error('请选择有效日期。');
    if (field.kind === 'url' && value && !webUrl(value)) throw new Error('请填写以 HTTP 或 HTTPS 开头的链接。');
    if (field.kind === 'email' && value && !emailUrl(value)) throw new Error('请填写有效的公开邮箱。');
    if (field.kind === 'tags' || field.kind === 'lines') {
      const list = value.split(field.kind === 'tags' ? /[,，]/ : /\r?\n/).map((item) => item.trim()).filter(Boolean);
      if (control.required && list.length === 0) throw new Error(`请填写「${field.label}」。`);
      return list;
    }
    return value;
  };
}

function itemFields(parent: HTMLElement, source: RecordData, fields: Field[], isNew = false) {
  const inputs = fields.map((field) => [field.key, createField(parent, field, source[field.key], isNew)] as const);
  return (): RecordData => ({ ...source, ...Object.fromEntries(inputs.map(([key, read]) => [key, read()])) });
}

function recordGroup(parent: HTMLElement, group: Group, data: unknown) {
  const container = element('div', '', 'record-group');
  container.append(element('h3', group.title));
  const list = element('div', '');
  container.append(list);
  const entries = new Map<HTMLElement, () => RecordData>();
  const add = element('button', `新增${group.item}`, 'button');
  add.type = 'button';

  function appendRecord(record: RecordData, isNew = false) {
    const item = element('fieldset', '', 'record');
    const legend = element('legend', typeof record.title === 'string' ? record.title : `新增${group.item}`);
    item.append(legend);
    const read = itemFields(item, record, group.fields, isNew);
    if (!group.fixed) {
      const remove = element('button', `移除${group.item}`, 'button danger');
      remove.type = 'button';
      remove.addEventListener('click', () => {
        entries.delete(item);
        item.remove();
        add.focus();
        container.dispatchEvent(new Event('input', { bubbles: true }));
      });
      item.append(remove);
    }
    entries.set(item, read);
    list.append(item);
    if (isNew) item.querySelector('input, select, textarea')?.dispatchEvent(new Event('input', { bubbles: true }));
    if (isNew) item.querySelector<HTMLElement>('input, select, textarea')?.focus();
  }

  for (const record of parseRecords(data, group)) appendRecord(record);
  if (!group.fixed) {
    add.addEventListener('click', () => appendRecord(group.withId ? { id: crypto.randomUUID() } : {}, true));
    container.append(add);
  }
  parent.append(container);
  return () => [...entries.values()].map((read) => read());
}

export function createJsonEditor(form: HTMLFormElement, key: EditorKey, data: unknown): () => unknown {
  const info = editorInfo[key];
  const fragment = element('div', '', 'admin-stack');
  fragment.append(element('h2', info.title));
  let read: () => unknown;

  if (key === 'projects') {
    read = recordGroup(fragment, projects, data);
  } else {
    if (!isRecord(data)) throw new Error(`「${info.title}」的 JSON 数据格式有误。`);
    if (key === 'now') {
      const items = recordGroup(fragment, now, data.items);
      read = () => {
        const values = items();
        if (new Set(values.map((item) => item.label)).size !== 4) throw new Error('四张近况卡片需要使用不同分类。');
        const today = new Date();
        const updatedAt = `${today.getFullYear()}.${String(today.getMonth() + 1).padStart(2, '0')}`;
        return { ...data, updatedAt, items: values };
      };
    } else if (key === 'shelf') {
      const groups = shelf.map((group) => [group.key, recordGroup(fragment, group, data[group.key])] as const);
      read = () => ({ ...data, ...Object.fromEntries(groups.map(([group, values]) => [group, values()])) });
    } else if (key === 'about') {
      const fields = itemFields(fragment, data, about);
      const habits = recordGroup(fragment, aboutGroups[0], data.habits);
      const skills = recordGroup(fragment, aboutGroups[1], data.skills);
      read = () => ({ ...fields(), habits: habits(), skills: skills() });
    } else {
      read = itemFields(fragment, data, site);
    }
  }

  const actions = element('div', '', 'admin-actions');
  const save = element('button', info.save, 'button button-primary');
  save.type = 'submit';
  actions.append(save);
  form.replaceChildren(...fragment.children, actions);
  return read;
}
