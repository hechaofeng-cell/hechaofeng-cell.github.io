import { getRepoFile, upsertRepoFile, type Repo } from '../lib/github-client';
import { el } from './studio-dialog';

export interface Session {
  repo: Repo;
  token: string;
}
export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function currentMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function flashElement(node: Element | null | undefined) {
  if (!(node instanceof HTMLElement)) return;
  node.classList.remove('studio-flash');
  void node.offsetWidth;
  node.classList.add('studio-flash');
}

export async function fetchJson<T>(active: Session, path: string): Promise<{ data: T; sha: string }> {
  const file = await getRepoFile(active.repo, active.token, path);
  const data = JSON.parse(file.content.replace(/^\uFEFF/, '')) as T;
  return { data, sha: file.sha };
}

export async function saveJson<T>(
  active: Session,
  path: string,
  updater: (current: T) => T,
  commitMessage: string,
): Promise<{ data: T; commit: { sha: string; html_url: string } }> {
  const { data: current, sha } = await fetchJson<T>(active, path);
  const updated = updater(current);
  const content = JSON.stringify(updated, null, 2) + '\n';
  const result = await upsertRepoFile(active.repo, active.token, path, content, commitMessage, sha);
  return { data: updated, commit: result.commit };
}

export function makeTextarea(
  labelText: string,
  value = '',
  opts?: { rows?: number; required?: boolean; placeholder?: string; hint?: string; mono?: boolean },
) {
  const label = el('label', '', labelText);
  if (opts?.hint) label.append(el('span', 'studio-hint', opts.hint));
  const textarea = document.createElement('textarea');
  textarea.rows = opts?.rows ?? 3;
  textarea.value = value;
  textarea.required = opts?.required ?? false;
  if (opts?.placeholder) textarea.placeholder = opts.placeholder;
  if (opts?.mono) textarea.className = 'studio-mono';
  label.append(textarea);
  return { label, textarea };
}

export function makeSelect(labelText: string, options: Record<string, string>, selected: string) {
  const label = el('label', '', labelText);
  const select = document.createElement('select');
  for (const [val, text] of Object.entries(options)) {
    select.add(new Option(text, val, false, val === selected));
  }
  label.append(select);
  return { label, select };
}

export function makeCheckbox(labelText: string, checked: boolean) {
  const label = el('label', 'studio-check');
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = checked;
  label.append(input, document.createTextNode(labelText));
  return { label, input };
}

/* ---------- Small inline button helpers ---------- */

export function createAddButton(label: string, onClick: () => void): HTMLButtonElement {
  const btn = el('button', 'studio-add-btn');
  btn.type = 'button';
  btn.title = label;
  btn.setAttribute('aria-label', label);
  btn.append(el('span', 'studio-plus', '+'), el('span', '', label));
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    onClick();
  });
  return btn;
}

export function createIconButton(
  text: string,
  ariaLabel: string,
  onClick: () => void,
  danger = false,
): HTMLButtonElement {
  const btn = el('button', `studio-icon-btn${danger ? ' studio-danger' : ''}`, text);
  btn.type = 'button';
  btn.title = ariaLabel;
  btn.setAttribute('aria-label', ariaLabel);
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    onClick();
  });
  return btn;
}

export function attachCardActions(host: HTMLElement, buttons: HTMLButtonElement[]) {
  host.classList.add('studio-editable-host');
  const bar = el('div', 'studio-item-actions');
  bar.append(...buttons);
  host.append(bar);
}

