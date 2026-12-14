import { getRepoFile, listRepoDir, upsertRepoFile, upsertRepoBinaryFile } from '../lib/github-client';
import { parseLogMarkdown, serializeLogMarkdown, type LogEntryInput } from '../lib/content-format';
import { cookieSession } from '../lib/studio-session';
import { todayIso } from './studio-utils';

const repo = {owner:'hechaofeng-cell', name:'myweb-private-notes', branch:'main'};
const token = cookieSession;
type Note = {path:string; sha:string; entry:LogEntryInput};

export function privateNotebook() {
  const pane = document.querySelector<HTMLFieldSetElement>('#vault')!;
  const title = pane.querySelector<HTMLInputElement>('#private-title')!;
  const text = pane.querySelector<HTMLTextAreaElement>('textarea')!;
  const folder = pane.querySelector('select')!;
  const status = pane.querySelector<HTMLElement>('[role=status]')!;
  const list = pane.querySelector<HTMLElement>('#private-list')!;
  const photos = pane.querySelector<HTMLElement>('#private-photos')!;
  const file = pane.querySelector<HTMLInputElement>('input[type=file]')!;
  let current: Note | undefined;
  let loaded = false;
  let dirty = false;
  let notes: Note[] = [];

  async function run(task: () => Promise<void>) {
    if (pane.disabled) return;
    pane.disabled = true;
    status.textContent = '正在访问私有仓库…';
    try {
      await task();
    } catch (err) {
      status.textContent = err instanceof Error ? err.message : '读取失败，请重试。';
    } finally { pane.disabled = false; }
  }
  function choose(note?: Note) {
    if (dirty && !confirm('放弃未保存的修改？')) return;
    current = note;
    title.value = note?.entry.title ?? '';
    text.value = note?.entry.body ?? '';
    folder.value = note?.path.split('/')[0] ?? 'notes';
    folder.disabled = Boolean(note);
    photos.replaceChildren();
    dirty = false;
    status.textContent = note ? '已打开 · ' + note.entry.date : '新建私人笔记';
    if (note) void run(async () => {
      for (const [path] of text.value.matchAll(/assets\/[\w-]+\.(?:png|jpg|webp|gif|avif)\b/g)) {
        const image = await readImage(path);
        photos.append(image);
      }
      status.textContent = '已打开 · ' + note.entry.date;
    });
  }

  function render() {
    list.replaceChildren();
    for (const note of notes) {
      const link = document.createElement('button');
      link.className = 'button';
      link.type = 'button';
      link.textContent = (note.path.startsWith('drafts/') ? '草稿 · ' : '') + note.entry.title;
      link.onclick = () => choose(note);
      list.append(link);
    }
  }

  function load() {
    if (loaded) return;
    void run(async () => {
      const items: Note[] = [];
      for (const dir of ['notes','drafts']) {
        for (const item of await listRepoDir(repo,token,dir)) {
          if (item.type !== 'file' || !/^[\w-]+\.md$/.test(item.name)) continue;
          const path = dir + '/' + item.name;
          const {content,sha} = await getRepoFile(repo,token,path);
          items.push({path,sha,entry:parseLogMarkdown(content)});
        }
      }
      notes = items.sort((a,b) => b.entry.date.localeCompare(a.entry.date));
      render();
      loaded = true;
      status.textContent = notes.length ? '点击标题查看或编辑' : '这里还没有私人笔记。';
    });
  }

  pane.querySelector('#private-new')!.addEventListener('click', () => choose());
  pane.querySelector('#private-refresh')!.addEventListener('click', () => { loaded = false; load(); });
  pane.addEventListener('input', () => { dirty = true; });
  window.addEventListener('beforeunload', e => { if (dirty) e.preventDefault(); });
  pane.querySelector('#private-save')!.addEventListener('click', () => void run(async () => {
    if (!title.value.trim() || !text.value.trim()) throw new Error('请填写标题和正文。');
    const path = current?.path ?? folder.value + '/' + crypto.randomUUID() + '.md';
    const entry: LogEntryInput = {date:todayIso(), tag:'Life', ...current?.entry, title:title.value.trim(), body:text.value};
    const content = serializeLogMarkdown(entry);
    if (new Blob([content]).size > 950000) throw new Error('单篇请控制在 950 KB 内。');
    const {sha} = await upsertRepoFile(repo,token,path,content,'保存私人记录',current?.sha);
    current = {path,entry,sha};
    notes = [current,...notes.filter(note => note.path !== path)];
    folder.disabled = true;
    dirty = false;
    render();
    status.textContent = '已保存到私有仓库。';
  }));

  file.onchange = () => void run(async () => {
    const image = file.files?.[0];
    file.value = '';
    if (!image || !/^image\/(png|jpeg|webp|gif|avif)$/.test(image.type) || image.size > 950000) {
      throw new Error('请选择 950 KB 以内的 PNG、JPEG、WebP、GIF 或 AVIF 图片。');
    }
    const path = 'assets/' + crypto.randomUUID() + '.' + image.type.slice(6).replace('jpeg','jpg');
    const data = await new Promise<string>((resolve,reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(image);
    });
    await upsertRepoBinaryFile(repo,token,path,data.split(',')[1],'上传私人图片');
    text.setRangeText('![私人图片](' + path + ')',text.selectionStart,text.selectionEnd,'end');
    dirty = true;
    photos.append(makeImage(data));
    status.textContent = '私人图片已上传，请保存正文。';
  });
  return {load, isDirty: () => dirty};
}

function makeImage(data: string) {
  const img = new Image();
  img.alt = '私人图片';
  img.src = data;
  img.style.maxWidth = '100%';
  return img;
}

async function readImage(path:string) {
  const {getRepoBinary} = await import('../lib/github-client');
  const content = await getRepoBinary(repo,token,path);
  return makeImage('data:image/' + path.split('.').pop()?.replace('jpg','jpeg') + ';base64,' + content);
}
