export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : '操作失败，请稍后重试。';
}

export const hideLogNotice = '隐藏后网站前台将不可见，原文仍可从公开仓库读取，随时可重新公开。';

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function button(text: string, className = 'button') {
  const node = el('button', className, text);
  node.type = 'button';
  return node;
}

let dialogCount = 0;

export function createStudioDialog(title: string, wide = false) {
  const dialog = el('dialog', wide ? 'studio-dialog studio-dialog-wide' : 'studio-dialog');
  const head = el('div', 'studio-dialog-head');
  const heading = el('h2', '', title);
  heading.id = `studio-dialog-title-${++dialogCount}`;
  dialog.setAttribute('aria-labelledby', heading.id);
  const closeBtn = button('×', 'studio-dialog-close');
  closeBtn.setAttribute('aria-label', '关闭');
  head.append(heading, closeBtn);
  dialog.append(head);

  function close() {
    if (!closeBtn.disabled) dialog.close();
  }

  closeBtn.addEventListener('click', close);
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) close();
  });
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    close();
  });
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  return { dialog, closeBtn, close };
}

interface ModalOptions {
  title: string;
  submitLabel?: string;
  busyLabel?: string;
  dangerLabel?: string;
  extraAction?: HTMLButtonElement;
  build: (body: HTMLElement) => void;
  prepare?: () => Promise<void>;
  onSubmit?: () => Promise<void>;
  onDanger?: () => Promise<void>;
}

export function openModal(opts: ModalOptions) {
  const { dialog, closeBtn, close } = createStudioDialog(opts.title);
  const form = el('form', 'studio-dialog-form');
  const body = el('div', 'studio-dialog-body');
  const fields = el('fieldset', 'studio-dialog-fields');
  const errorBox = el('p', 'studio-error');
  errorBox.setAttribute('role', 'alert');
  errorBox.hidden = true;
  opts.build(fields);
  body.append(fields, errorBox);

  const foot = el('div', 'studio-dialog-foot');
  const left = el('div', 'studio-foot-actions');
  const dangerBtn = opts.dangerLabel && opts.onDanger ? button(opts.dangerLabel, 'button danger') : undefined;
  if (dangerBtn) left.append(dangerBtn);
  if (opts.extraAction) left.append(opts.extraAction);

  const right = el('div', 'studio-foot-right');
  const cancelBtn = button(opts.onSubmit ? '取消' : '关闭');
  const submitLabel = opts.submitLabel ?? '保存并发布';
  const submitBtn = button(submitLabel, 'button button-primary');
  submitBtn.type = 'submit';
  right.append(cancelBtn);
  if (opts.onSubmit) right.append(submitBtn);
  foot.append(left, right);

  form.append(body, foot);
  dialog.append(form);
  document.body.append(dialog);
  cancelBtn.addEventListener('click', close);

  let ready = !opts.prepare;
  function setBusy(busy: boolean, label = submitLabel) {
    fields.disabled = busy;
    submitBtn.disabled = busy || !ready;
    cancelBtn.disabled = busy;
    closeBtn.disabled = busy;
    if (dangerBtn) dangerBtn.disabled = busy;
    if (opts.extraAction) opts.extraAction.disabled = busy || !ready;
    submitBtn.textContent = label;
  }

  function report(error: unknown) {
    errorBox.textContent = errorText(error);
    errorBox.hidden = false;
  }

  async function run(action: () => Promise<void>, label: string) {
    if (closeBtn.disabled || !ready) return;
    errorBox.hidden = true;
    setBusy(true, label);
    try {
      await action();
      dialog.close();
    } catch (error) {
      report(error);
      setBusy(false);
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (opts.onSubmit) void run(opts.onSubmit, opts.busyLabel ?? '正在保存…');
  });
  dangerBtn?.addEventListener('click', () => {
    if (opts.onDanger) void run(opts.onDanger, '正在删除…');
  });

  if (opts.prepare) {
    setBusy(false);
    void opts.prepare().then(() => {
      ready = true;
      setBusy(false);
    }).catch(report);
  }
  dialog.showModal();
  body.querySelector<HTMLElement>('input:not([type="checkbox"]), textarea:not([hidden]), select')?.focus();
  return dialog;
}

export function makeInput(
  labelText: string,
  value = '',
  opts?: { type?: string; required?: boolean; placeholder?: string; hint?: string; mono?: boolean },
) {
  const label = el('label', '', labelText);
  if (opts?.hint) label.append(el('span', 'studio-hint', opts.hint));
  const input = document.createElement('input');
  input.type = opts?.type ?? 'text';
  input.value = value;
  input.required = opts?.required ?? false;
  if (opts?.placeholder) input.placeholder = opts.placeholder;
  if (opts?.mono) input.className = 'studio-mono';
  label.append(input);
  return { label, input };
}
