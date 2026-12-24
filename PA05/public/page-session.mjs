// Sign-in and small helpers for a page with <div id="workspace" hidden>. The
// page keeps only its own content:
//
//   import { startPage, api, el } from '/page-session.mjs';
//   startPage({ title: 'Sign in to …', onSignedIn: async (user) => { … } });
//
// user is { userId, role }. Text always goes in as text, never as HTML.
import { logoutSession } from './session-generation.mjs';

export function el(tag, properties = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(properties)) {
    if (value === undefined || value === null) continue;
    if (key === 'class') node.className = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key in node && typeof value !== 'string') node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}

let signedOut = () => {};

// → { ok, status, body }, also when the network fails (status 0), so a page
// always has something to show. A session that ended brings the sign-in form
// back.
export async function api(path, { method = 'GET', body } = {}) {
  let response;
  try {
    response = await fetch(path, body === undefined ? { method } : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    return { ok: false, status: 0, body: { detail: 'The server could not be reached. Check your connection and try again.' } };
  }
  const answer = await response.json().catch(() => null);
  if (response.status === 401) signedOut('Your session ended. Sign in again.');
  return { ok: response.ok && answer !== null, status: response.status, body: answer };
}

export const detailOf = (answer) => answer.body?.detail ?? 'The server did not accept the request. Try again.';

export function startPage({ title, onSignedIn }) {
  const workspace = document.querySelector('#workspace');
  const user = el('span', { hidden: true });
  const logout = el('button', { class: 'text-button', type: 'button', hidden: true }, 'Sign out');
  document.querySelector('.site-header').append(el('div', { class: 'header-actions' }, user, logout));
  const error = el('p', { class: 'form-error', role: 'alert', hidden: true });
  const submit = el('button', { class: 'primary-button', type: 'submit' }, 'Sign in');
  const form = el('form', {},
    el('label', { for: 'email' }, 'Email'), el('input', { id: 'email', name: 'email', type: 'email', autocomplete: 'email', required: true }),
    el('label', { for: 'password' }, 'Password'), el('input', { id: 'password', name: 'password', type: 'password', autocomplete: 'current-password', required: true }),
    error, submit);
  const section = el('section', { class: 'sign-in', hidden: true }, el('p', { class: 'eyebrow' }, 'Account'), el('h1', {}, title), form);
  document.querySelector('main').prepend(section);

  function show(message = '') {
    workspace.hidden = true;
    section.hidden = false;
    user.hidden = true;
    logout.hidden = true;
    error.textContent = message;
    error.hidden = !message;
  }
  signedOut = show;

  async function open() {
    const response = await fetch('/session');
    if (!response.ok) { show(); return; }
    const { userId, role = 'member' } = await response.json();
    user.textContent = userId;
    section.hidden = true;
    user.hidden = false;
    logout.hidden = false;
    workspace.hidden = false;
    await onSignedIn({ userId, role });
  }
  const run = () => open().catch(() => show('The server could not be reached. Try again.'));

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    submit.disabled = true;
    const data = new FormData(form);
    try {
      const response = await fetch('/session/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: data.get('email'), password: data.get('password') }) });
      if (!response.ok) { show((await response.json()).detail ?? 'The email or password is incorrect.'); return; }
      form.reset();
      await run();
    } catch { show('The server could not be reached. Try again.'); } finally { submit.disabled = false; }
  });
  logout.addEventListener('click', async () => { if (await logoutSession()) show(); });
  run();
}
