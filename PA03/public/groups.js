// Groups (GET/POST /groups, POST /groups/:id/invites,
// POST /group-invites/:token/join, PATCH /groups/:id/members/:me/cap).
// A member changes only their own cap; only the owner sees the invite link.
import { capSummary, inviteTokenFrom, inviteUrl, parseVnd } from './group-view.mjs';
import { logoutSession } from './session-generation.mjs';

const $ = (selector) => document.querySelector(selector);
const signIn = $('#sign-in');
const signInForm = $('#sign-in-form');
const signInError = $('#sign-in-error');
const workspace = $('#workspace');
const sessionUser = $('#session-user');
const logoutButton = $('#logout');
const status = $('#status');
const joinCard = $('#join-card');
const list = $('#group-list');
const template = $('#group-template');
const createForm = $('#create-form');
const createError = $('#create-error');
let me = null;

// A cap of 0 is a real limit, so amounts here never read as Free.
const formatVnd = (amount) => `${amount.toLocaleString('vi-VN')} ₫`;

function setStatus(message, kind = '') {
  status.textContent = message;
  status.className = `alert ${kind}`.trim();
  status.hidden = !message;
}

function showError(node, message) {
  node.textContent = message;
  node.hidden = !message;
}

async function request(path, options = {}) {
  const response = await fetch(path, options.body === undefined ? options : {
    ...options,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(options.body)
  });
  const body = response.status === 204 ? null : await response.json().catch(() => null);
  if (response.status === 401) {
    showSignIn('Your session ended. Sign in again.');
    throw Object.assign(new Error('signed out'), { handled: true });
  }
  return { response, body };
}

function showSignIn(message = '') {
  me = null;
  workspace.hidden = true;
  signIn.hidden = false;
  logoutButton.hidden = true;
  sessionUser.hidden = true;
  showInviteLede();
  showError(signInError, message);
}

const plainLede = $('#sign-in-lede').textContent;
function showInviteLede() {
  $('#sign-in-lede').textContent = inviteTokenFrom(location.hash)
    ? 'Sign in to join the group you were invited to. Use one of the four public PA#3 test accounts.'
    : plainLede;
}

function showWorkspace(userId) {
  me = userId;
  signIn.hidden = true;
  workspace.hidden = false;
  sessionUser.textContent = `Signed in as ${userId}`;
  sessionUser.hidden = false;
  logoutButton.hidden = false;
}

const memberName = (userId) => (userId === me ? `${userId} (you)` : userId);

function card(group) {
  const node = template.content.firstElementChild.cloneNode(true);
  const summary = capSummary(group);
  node.querySelector('.group-role').textContent = group.isOwner ? 'You own this group' : `Owner: ${group.ownerId}`;
  node.querySelector('.group-title').textContent = `${summary.members} ${summary.members === 1 ? 'member' : 'members'}`;
  node.querySelector('.group-total').textContent = formatVnd(group.totalCapVnd);
  const waiting = summary.members - summary.capsSet;
  node.querySelector('.group-caps').textContent = waiting
    ? `${summary.capsSet} of ${summary.members} members have set their own cap. The group can plan once every member has set one.`
    : `Every member has set their own cap, ${formatVnd(summary.capsVnd)} in all. The group is ready to plan.`;
  if (summary.overTotal) {
    const over = node.querySelector('.group-over');
    over.textContent = `The caps add up to more than the group total. Plans stay within ${formatVnd(group.totalCapVnd)} in all.`;
    over.hidden = false;
  }

  const rows = node.querySelector('.group-members');
  for (const member of group.members) {
    const row = document.createElement('tr');
    const name = document.createElement('th');
    name.scope = 'row';
    name.textContent = memberName(member.userId) + (member.userId === group.ownerId ? ' · owner' : '');
    const cap = document.createElement('td');
    cap.textContent = Number.isInteger(member.spendingCapVnd) ? formatVnd(member.spendingCapVnd) : 'Not set';
    row.append(name, cap);
    rows.append(row);
  }

  const capForm = node.querySelector('.cap-form');
  const capError = node.querySelector('.cap-error');
  const own = group.members.find((member) => member.userId === me);
  if (Number.isInteger(own?.spendingCapVnd)) capForm.elements.spendingCapVnd.value = String(own.spendingCapVnd);
  capForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const amount = parseVnd(capForm.elements.spendingCapVnd.value);
    if (amount === null) {
      showError(capError, 'Enter your cap as a whole number of VND, for example 1.000.000.');
      return;
    }
    showError(capError, '');
    const button = capForm.querySelector('button');
    button.disabled = true;
    try {
      const { response, body } = await request(`/groups/${encodeURIComponent(group.id)}/members/${encodeURIComponent(me)}/cap`, { method: 'PATCH', body: { spendingCapVnd: amount } });
      if (!response.ok) showError(capError, body?.detail ?? 'The cap could not be saved.');
      else {
        setStatus(`Your cap is now ${formatVnd(amount)}.`, 'alert-success');
        await load();
      }
    } catch (error) {
      if (!error.handled) showError(capError, 'The server could not be reached. Try again.');
    } finally {
      button.disabled = false;
    }
  });

  if (group.isOwner) {
    const show = node.querySelector('.show-invite');
    const invite = node.querySelector('.invite');
    const field = node.querySelector('.invite-url');
    show.hidden = false;
    show.addEventListener('click', async () => {
      show.disabled = true;
      try {
        const { response, body } = await request(`/groups/${encodeURIComponent(group.id)}/invites`, { method: 'POST' });
        if (!response.ok) {
          setStatus(body?.detail ?? 'The invite link could not be made.', 'alert-danger');
          show.disabled = false;
          return;
        }
        field.value = inviteUrl(location.origin, body.inviteToken);
        invite.hidden = false;
        show.hidden = true;
        field.select();
      } catch (error) {
        if (!error.handled) setStatus('The server could not be reached. Try again.', 'alert-danger');
        show.disabled = false;
      }
    });
    node.querySelector('.copy-invite').addEventListener('click', async (event) => {
      try {
        await navigator.clipboard.writeText(field.value);
        event.target.textContent = 'Copied';
      } catch {
        field.select();
        event.target.textContent = 'Press Ctrl+C';
      }
      setTimeout(() => { event.target.textContent = 'Copy'; }, 2000);
    });
  }
  return node;
}

async function load() {
  const { response, body } = await request('/groups');
  if (!response.ok) {
    setStatus(body?.detail ?? 'Your groups could not be loaded.', 'alert-danger');
    return;
  }
  list.replaceChildren(...body.groups.map(card));
  if (!body.groups.length) {
    const empty = document.createElement('p');
    empty.className = 'empty-note';
    empty.textContent = 'You are not in a group yet. Create one below, or open an invite link from a group owner.';
    list.append(empty);
  }
  joinCard.hidden = !inviteTokenFrom(location.hash);
}

function clearInvite() {
  history.replaceState(null, '', location.pathname + location.search);
  joinCard.hidden = true;
}

$('#join-group').addEventListener('click', async (event) => {
  const token = inviteTokenFrom(location.hash);
  if (!token) return clearInvite();
  event.target.disabled = true;
  try {
    const { response, body } = await request(`/group-invites/${encodeURIComponent(token)}/join`, { method: 'POST' });
    clearInvite();
    if (response.status === 404) setStatus('This invite link is invalid or has expired. Ask the group owner for a new one.', 'alert-danger');
    else if (!response.ok) setStatus(body?.detail ?? 'You could not join the group.', 'alert-danger');
    else {
      setStatus(`You joined ${body.ownerId}'s group. Set your own spending cap below.`, 'alert-success');
      await load();
    }
  } catch (error) {
    if (!error.handled) setStatus('The server could not be reached. Try again.', 'alert-danger');
  } finally {
    event.target.disabled = false;
  }
});

$('#dismiss-join').addEventListener('click', clearInvite);

createForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const amount = parseVnd(createForm.elements.totalCapVnd.value);
  if (amount === null) {
    showError(createError, 'Enter the total as a whole number of VND, for example 4.000.000.');
    return;
  }
  showError(createError, '');
  const button = createForm.querySelector('button');
  button.disabled = true;
  try {
    const { response, body } = await request('/groups', { method: 'POST', body: { totalCapVnd: amount } });
    if (!response.ok) showError(createError, body?.detail ?? 'The group could not be created.');
    else {
      createForm.reset();
      setStatus('Group created. Show its invite link and send it to your group.', 'alert-success');
      await load();
    }
  } catch (error) {
    if (!error.handled) showError(createError, 'The server could not be reached. Try again.');
  } finally {
    button.disabled = false;
  }
});

signInForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = signInForm.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const form = new FormData(signInForm);
    const response = await fetch('/session/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: form.get('email'), password: form.get('password') })
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      showError(signInError, body.detail ?? 'The email or password is incorrect.');
      return;
    }
    signInForm.reset();
    setStatus('');
    showWorkspace(body.userId);
    await load();
  } catch (error) {
    if (!error.handled) showError(signInError, 'The server could not be reached. Try again.');
  } finally {
    button.disabled = false;
  }
});

logoutButton.addEventListener('click', async () => {
  logoutButton.disabled = true;
  const loggedOut = await logoutSession();
  logoutButton.disabled = false;
  if (!loggedOut) {
    setStatus('Sign out could not be confirmed. Try again.', 'alert-danger');
    return;
  }
  list.replaceChildren();
  showSignIn();
});

window.addEventListener('hashchange', () => {
  if (me) joinCard.hidden = !inviteTokenFrom(location.hash);
  else showInviteLede();
});

async function boot() {
  try {
    const response = await fetch('/session');
    if (!response.ok) {
      showSignIn();
      return;
    }
    showWorkspace((await response.json()).userId);
    await load();
  } catch (error) {
    if (!error.handled) showSignIn('The server could not be reached. Try again.');
  }
}

boot();
