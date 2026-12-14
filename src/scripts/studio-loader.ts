import { cachedSession } from '../lib/studio-session';

const load = () => import('./inline-studio');
if (cachedSession()) void load();
window.addEventListener('keydown', event => {
  if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === 'e') {
    event.preventDefault();
    if (!document.querySelector('dialog[open]')) void load().then(studio => studio.activate(true));
  }
});
document.querySelector('.wordmark')?.addEventListener('click', event => {
  if (!(event instanceof MouseEvent) || !event.shiftKey) return;
  event.preventDefault();
  void load().then(studio => studio.activate(false));
});
