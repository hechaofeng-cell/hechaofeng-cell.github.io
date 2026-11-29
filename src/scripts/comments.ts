import type { TwikooInitOptions } from 'twikoo';

type TwikooInit = (options: TwikooInitOptions) => Promise<void>;

function resolveTwikooInit(mod: unknown): TwikooInit | null {
  if (!mod || typeof mod !== 'object') return null;
  const record = mod as { init?: unknown; default?: unknown };
  if (typeof record.init === 'function') return record.init as TwikooInit;
  if (typeof record.default === 'function') return record.default as TwikooInit;
  if (record.default && typeof record.default === 'object') {
    const nested = record.default as { init?: unknown; default?: unknown };
    if (typeof nested.init === 'function') return nested.init as TwikooInit;
    if (typeof nested.default === 'function') return nested.default as TwikooInit;
  }
  return null;
}

function mountComments(container: HTMLElement) {
  if (container.dataset.twikooState === 'loading' || container.dataset.twikooState === 'ready') {
    return;
  }

  const envId = container.dataset.envId?.trim();
  const commentPath = container.dataset.commentPath?.trim() || window.location.pathname;
  const target = container.querySelector<HTMLElement>('[data-twikoo-target]');
  const status = container.querySelector<HTMLElement>('[data-comments-status]');
  if (!envId || !target) return;

  const setStatus = (message: string, withRetry = false) => {
    if (!status) return;
    status.hidden = false;
    status.replaceChildren();
    const text = document.createElement('span');
    text.textContent = message;
    status.append(text);
    if (withRetry) {
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'button comments-retry';
      retry.textContent = '重试';
      retry.addEventListener('click', () => {
        container.dataset.twikooState = '';
        mountComments(container);
      });
      status.append(retry);
    }
  };

  container.dataset.twikooState = 'loading';
  setStatus('正在连接留言板…');

  void (async () => {
    try {
      const mod = await import('twikoo');
      const init = resolveTwikooInit(mod);
      if (!init) throw new Error('Twikoo 初始化入口不可用。');

      await init({
        envId,
        el: target,
        path: commentPath,
        lang: 'zh-CN',
        onCommentLoaded: () => {
          if (status) status.hidden = true;
        },
      });

      container.dataset.twikooState = 'ready';
      if (status) status.hidden = true;
    } catch {
      container.dataset.twikooState = 'error';
      setStatus('留言板暂时未能连接，请稍后再试。', true);
    }
  })();
}

function initComments() {
  const containers = Array.from(document.querySelectorAll<HTMLElement>('[data-twikoo-mount]'));
  if (!containers.length) return;

  if (!('IntersectionObserver' in window)) {
    for (const container of containers) mountComments(container);
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const container = entry.target as HTMLElement;
        observer.unobserve(container);
        mountComments(container);
      }
    },
    { rootMargin: '320px 0px' },
  );

  for (const container of containers) observer.observe(container);
}

initComments();
