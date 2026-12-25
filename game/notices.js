// Small transient messages over the game: a toast ("Resynced with the host") and the online
// "waiting for your partner" bar.
const toastEl = () => document.getElementById('toast');
const netbarEl = () => document.getElementById('netbar');
let toastTimer = 0;

export function toast(text, ms = 2500) {
  const el = toastEl();
  el.textContent = text;
  el.classList.remove('hide');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hide'), ms);
}

/** Shows the bar with text, or hides it for null. */
export function netbar(text) {
  const el = netbarEl();
  el.hidden = !text;
  el.textContent = text || '';
}
