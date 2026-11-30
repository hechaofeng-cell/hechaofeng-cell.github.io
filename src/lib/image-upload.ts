import { upsertRepoBinaryFile, type Repo } from './github-client.ts';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
};

const localPreviews = new Map<string, string>();

export function resolvePreviewImageUrl(url: string): string {
  return localPreviews.get(url) ?? url;
}

function readFileAsBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('无法读取图片文件。'));
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      if (comma === -1) reject(new Error('图片编码失败。'));
      else resolve(result.slice(comma + 1));
    };
    reader.readAsDataURL(file);
  });
}

function sanitizeAlt(name: string): string {
  const base = name.replace(/\.[^.]+$/, '').replace(/[\[\]()]/g, '').trim();
  return base || '图片';
}

function buildUploadPath(ext: string, now = new Date()): { repoPath: string; publicUrl: string } {
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const stamp = `${String(now.getDate()).padStart(2, '0')}${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;
  const rand = Math.random().toString(36).slice(2, 7);
  const filename = `${stamp}-${rand}.${ext}`;
  return {
    repoPath: `public/uploads/log/${ym}/${filename}`,
    publicUrl: `/uploads/log/${ym}/${filename}`,
  };
}

export async function uploadImageToRepo(
  repo: Repo,
  token: string,
  file: File,
): Promise<{ publicUrl: string; markdown: string; commit: { sha: string; html_url: string } }> {
  const ext = MIME_TO_EXT[file.type];
  if (!ext) {
    throw new Error('仅支持 PNG、JPG、WebP、GIF 或 AVIF 格式的图片。');
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error('单张图片请控制在 5 MB 以内。');
  }

  const base64 = await readFileAsBase64(file);
  const { repoPath, publicUrl } = buildUploadPath(ext);
  const alt = sanitizeAlt(file.name);
  const res = await upsertRepoBinaryFile(repo, token, repoPath, base64, `上传图片：${repoPath.split('/').pop()}`);
  try {
    localPreviews.set(publicUrl, URL.createObjectURL(file));
  } catch {
    // Ignore environments without createObjectURL.
  }

  return {
    publicUrl,
    markdown: `![${alt}](${publicUrl})`,
    commit: res.commit,
  };
}

export function insertTextAtCursor(textarea: HTMLTextAreaElement, snippet: string) {
  const start = textarea.selectionStart ?? textarea.value.length;
  const end = textarea.selectionEnd ?? textarea.value.length;
  const before = textarea.value.slice(0, start);
  const after = textarea.value.slice(end);
  const prefix = before && !before.endsWith('\n') ? '\n' : '';
  const suffix = after && !after.startsWith('\n') ? '\n' : '';
  const inserted = `${prefix}${snippet}${suffix}`;
  textarea.value = `${before}${inserted}${after}`;
  const cursor = before.length + inserted.length;
  textarea.setSelectionRange(cursor, cursor);
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
  textarea.focus();
}

export function bindImageUploadControls(opts: {
  textarea: HTMLTextAreaElement;
  uploadButton: HTMLButtonElement;
  getSession: () => { repo: Repo; token: string } | undefined;
  onStatus: (message: string, opts?: { error?: boolean; commit?: { sha: string; html_url: string } }) => void;
}) {
  const { textarea, uploadButton, getSession, onStatus } = opts;
  const picker = document.createElement('input');
  picker.type = 'file';
  picker.accept = 'image/png,image/jpeg,image/webp,image/gif,image/avif';
  picker.multiple = true;
  picker.hidden = true;
  uploadButton.after(picker);

  const tray = document.createElement('div');
  tray.className = 'studio-image-tray';
  tray.hidden = true;
  textarea.closest('label')?.after(tray);

  function addThumbnail(publicUrl: string, markdown: string, alt: string) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'studio-image-thumb';
    item.title = '点击再次在光标处插入这张图片';
    const img = document.createElement('img');
    img.src = resolvePreviewImageUrl(publicUrl);
    img.alt = alt;
    const caption = document.createElement('span');
    caption.textContent = alt;
    item.append(img, caption);
    item.addEventListener('click', () => insertTextAtCursor(textarea, markdown));
    tray.append(item);
    tray.hidden = false;
  }

  let uploading = false;

  async function handleFiles(files: File[]) {
    const images = files.filter((file) => file.type.startsWith('image/'));
    if (!images.length) return;
    const active = getSession();
    if (!active) {
      onStatus('请先连接 GitHub 仓库后再上传图片。', { error: true });
      return;
    }
    if (uploading) return;
    uploading = true;
    uploadButton.disabled = true;
    const originalLabel = uploadButton.textContent ?? '上传图片';
    try {
      const lines: string[] = [];
      let lastCommit: { sha: string; html_url: string } | undefined;
      for (let i = 0; i < images.length; i++) {
        uploadButton.textContent = images.length > 1 ? `上传中 ${i + 1}/${images.length}…` : '上传图片中…';
        onStatus(`正在上传图片${images.length > 1 ? `（${i + 1}/${images.length}）` : ''}…`);
        const res = await uploadImageToRepo(active.repo, active.token, images[i]);
        lines.push(res.markdown);
        addThumbnail(res.publicUrl, res.markdown, sanitizeAlt(images[i].name));
        lastCommit = res.commit;
      }
      insertTextAtCursor(textarea, lines.join('\n'));
      onStatus(`已上传并插入 ${lines.length} 张图片（下方已显示缩略图）`, { commit: lastCommit });
    } catch (error) {
      onStatus(error instanceof Error ? error.message : '图片上传失败，请稍后重试。', { error: true });
    } finally {
      uploading = false;
      uploadButton.disabled = false;
      uploadButton.textContent = originalLabel;
      picker.value = '';
    }
  }

  uploadButton.addEventListener('click', () => picker.click());
  picker.addEventListener('change', () => {
    if (picker.files?.length) void handleFiles(Array.from(picker.files));
  });

  textarea.addEventListener('paste', (event) => {
    const items = Array.from(event.clipboardData?.items ?? []);
    const files = items
      .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
      .map((item) => item.getAsFile())
      .filter((file): file is File => Boolean(file));
    if (!files.length) return;
    event.preventDefault();
    void handleFiles(files);
  });

  textarea.addEventListener('dragover', (event) => {
    if (event.dataTransfer?.types.includes('Files')) {
      event.preventDefault();
      textarea.dataset.dropActive = 'true';
    }
  });
  textarea.addEventListener('dragleave', () => {
    delete textarea.dataset.dropActive;
  });
  textarea.addEventListener('drop', (event) => {
    delete textarea.dataset.dropActive;
    const files = Array.from(event.dataTransfer?.files ?? []).filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    event.preventDefault();
    void handleFiles(files);
  });
}
