import { aiEndpointStorageKey, getAiEndpoint, organizeNoteWithAi, type OrganizedNoteDraft } from '../lib/ai-client';
import { renderSimpleMarkdown } from '../lib/content-format';
import { resolvePreviewImageUrl } from '../lib/image-upload';
import { button, el, errorText } from './studio-dialog';

export interface LogEditorFields {
  title: HTMLInputElement;
  date: HTMLInputElement;
  tag: HTMLSelectElement;
  excerpt: HTMLInputElement;
  quote: HTMLTextAreaElement;
  quoteAuthor: HTMLInputElement;
  body: HTMLTextAreaElement;
}

export function attachAiOrganizeControls(opts: {
  triggerButton: HTMLButtonElement;
  panelHost: HTMLElement;
  fields: LogEditorFields;
  getToken: () => string | undefined;
  onStatus: (message: string, error?: boolean) => void;
}) {
  const { triggerButton, panelHost, fields, getToken, onStatus } = opts;
  const panel = el('section', 'studio-ai-panel');
  panel.hidden = true;
  panel.setAttribute('aria-label', 'AI 整理建议对照');
  panelHost.append(panel);

  let busy = false;

  function renderDraft(draft: OrganizedNoteDraft) {
    panel.replaceChildren();
    const head = el('div', 'studio-ai-head');
    head.append(
      el('strong', '', 'AI 整理建议（勾选需要采纳的项，原文不会被自动覆盖）'),
    );
    const closeBtn = button('放弃建议');
    closeBtn.addEventListener('click', () => {
      panel.hidden = true;
      panel.replaceChildren();
    });
    head.append(closeBtn);

    const list = el('div', 'studio-ai-fields');
    const picks: Array<{ key: keyof OrganizedNoteDraft; label: string; value: string; checked: boolean; isBody?: boolean }> = [
      { key: 'title', label: '标题', value: draft.title, checked: !fields.title.value.trim() || draft.title !== fields.title.value.trim() },
      { key: 'tag', label: '分类', value: draft.tag, checked: draft.tag !== fields.tag.value },
      { key: 'excerpt', label: '简介', value: draft.excerpt, checked: Boolean(draft.excerpt && !fields.excerpt.value.trim()) },
      { key: 'quote', label: '摘录', value: draft.quote, checked: Boolean(draft.quote && !fields.quote.value.trim()) },
      { key: 'quoteAuthor', label: '摘录出处', value: draft.quoteAuthor, checked: Boolean(draft.quoteAuthor && !fields.quoteAuthor.value.trim()) },
      { key: 'body', label: 'Markdown 正文草稿', value: draft.body, checked: true, isBody: true },
    ];

    const checkboxes = new Map<keyof OrganizedNoteDraft, HTMLInputElement>();
    for (const item of picks) {
      if (!item.value) continue;
      const row = el('label', 'studio-ai-pick');
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = item.checked;
      checkboxes.set(item.key, box);

      const content = el('div', 'studio-ai-pick-content');
      content.append(el('span', 'studio-ai-pick-label', item.label));
      if (item.isBody) {
        const preview = el('div', 'prose studio-ai-body-preview');
        preview.innerHTML = renderSimpleMarkdown(item.value, resolvePreviewImageUrl);
        content.append(preview);
      } else {
        content.append(el('p', 'studio-ai-pick-value', item.value));
      }
      row.append(box, content);
      list.append(row);
    }

    const foot = el('div', 'studio-ai-foot');
    const applyBtn = button('应用所选项', 'button button-primary');
    applyBtn.addEventListener('click', () => {
      if (checkboxes.get('title')?.checked && draft.title) fields.title.value = draft.title;
      if (checkboxes.get('tag')?.checked && draft.tag) fields.tag.value = draft.tag;
      if (checkboxes.get('excerpt')?.checked && draft.excerpt) fields.excerpt.value = draft.excerpt;
      if (checkboxes.get('quote')?.checked && draft.quote) fields.quote.value = draft.quote;
      if (checkboxes.get('quoteAuthor')?.checked && draft.quoteAuthor) fields.quoteAuthor.value = draft.quoteAuthor;
      if (checkboxes.get('body')?.checked && draft.body) {
        fields.body.value = draft.body;
        fields.body.dispatchEvent(new Event('input', { bubbles: true }));
      }
      panel.hidden = true;
      panel.replaceChildren();
      onStatus('已应用所选的 AI 整理建议，可继续微调后再保存。');
    });
    foot.append(applyBtn);

    panel.append(head, list, foot);
    panel.hidden = false;
  }

  function renderEndpointConfig() {
    panel.replaceChildren();
    const head = el('div', 'studio-ai-head');
    head.append(el('strong', '', '先配置 Vercel AI 服务地址'));
    const closeBtn = button('关闭');
    closeBtn.addEventListener('click', () => {
      panel.hidden = true;
      panel.replaceChildren();
    });
    head.append(closeBtn);

    const tip = el(
      'p',
      'studio-hint',
      '请先部署仓库里的 vercel-ai 目录并在 Vercel 环境变量填好自定义模型 URL、API Key 与模型名，然后把服务地址填在下方（或写入 src/data/site.json 的 aiEndpoint）。',
    );
    const input = document.createElement('input');
    input.type = 'url';
    input.placeholder = 'https://ai.02123456.xyz';
    input.value = getAiEndpoint();
    input.className = 'studio-mono';

    const saveBtn = button('保存地址并继续整理', 'button button-primary');
    saveBtn.addEventListener('click', () => {
      const val = input.value.trim().replace(/\/+$/, '');
      if (!/^https?:\/\//i.test(val)) {
        onStatus('请填写以 http:// 或 https:// 开头的 Vercel 服务地址。', true);
        return;
      }
      try { localStorage.setItem(aiEndpointStorageKey, val); } catch {}
      panel.hidden = true;
      panel.replaceChildren();
      triggerButton.click();
    });

    const foot = el('div', 'studio-ai-foot');
    foot.append(saveBtn);
    panel.append(head, tip, input, foot);
    panel.hidden = false;
    input.focus();
  }

  triggerButton.addEventListener('click', () => {
    if (busy) return;
    const token = getToken();
    if (!token) {
      onStatus('请先连接 GitHub 仓库后再使用 AI 整理。', true);
      return;
    }
    const notes = fields.body.value.trim();
    if (!notes) {
      onStatus('请先在正文框里贴入几句速记，再点「AI 整理」。', true);
      fields.body.focus();
      return;
    }
    const endpoint = getAiEndpoint();
    if (!endpoint) {
      renderEndpointConfig();
      return;
    }

    busy = true;
    const prevLabel = triggerButton.textContent ?? '✦ AI 整理';
    triggerButton.disabled = true;
    triggerButton.textContent = '整理中…';
    onStatus('正在用 AI 整理速记…');

    void organizeNoteWithAi(endpoint, token, {
      notes,
      existingTitle: fields.title.value.trim() || undefined,
      existingTag: fields.tag.value || undefined,
      date: fields.date.value.trim() || undefined,
    })
      .then((draft) => {
        renderDraft(draft);
        onStatus('AI 整理完成，请对照勾选需要采纳的内容。');
      })
      .catch((error) => {
        onStatus(errorText(error), true);
      })
      .finally(() => {
        busy = false;
        triggerButton.disabled = false;
        triggerButton.textContent = prevLabel;
      });
  });
}
