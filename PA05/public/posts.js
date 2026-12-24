import { api, detailOf, el, startPage } from '/page-session.mjs';

const status = document.querySelector('#status');
const content = document.querySelector('#content');
const say = (message, kind = '') => { status.textContent = message; status.className = `alert ${kind}`.trim(); status.hidden = !message; };
const STATES = { pending: 'Waiting for an admin', rejected: 'Rejected' };
let me = null;
let places = new Map();

const when = (time) => new Date(time).toLocaleString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'medium', timeStyle: 'short' });
const who = (userId) => (userId === me.userId ? 'you' : userId);

// Sends one change, then shows the list as the server has it. What was typed
// stays when the server refuses.
async function act(button, path, options, message) {
  button.disabled = true;
  const answer = await api(path, options);
  button.disabled = false;
  if (!answer.ok) { say(detailOf(answer), 'alert-danger'); return false; }
  if (await load()) say(message, 'alert-success');
  return true;
}

function composer() {
  const business = me.role === 'business';
  const kind = el('select', { name: 'kind' }, el('option', { value: 'moment' }, 'Moment'), business ? el('option', { value: 'promotional' }, 'Promotion (needs an admin)') : null);
  const title = el('input', { name: 'title', maxlength: '200', required: true, autocomplete: 'off' });
  const text = el('textarea', { name: 'content', maxlength: '1000', rows: '3', required: true });
  const place = el('select', { name: 'place' }, el('option', { value: '' }, 'No place'), [...places].map(([id, name]) => el('option', { value: id }, name)));
  const send = el('button', { class: 'primary-button', type: 'submit' }, 'Post');
  const form = el('form', { class: 'panel', onsubmit: async (event) => {
    event.preventDefault();
    const promotion = kind.value === 'promotional';
    const done = await act(send, '/posts', { method: 'POST', body: { kind: kind.value, title: title.value, content: text.value, placeId: place.value || null } }, promotion ? 'Sent. Only you and the admins see it until an admin approves it.' : 'Posted. Everyone who is signed in can see it.');
    if (done) form.reset();
  } }, el('h2', {}, 'New post'),
  el('div', { class: 'field-row' }, business ? el('label', {}, 'Kind', kind) : null, el('label', { class: 'grow' }, 'Title', title), el('label', {}, 'Place (optional)', place)),
  el('label', {}, 'Text', text), el('div', { class: 'actions' }, send));
  return form;
}

function commentForm(post) {
  const input = el('input', { name: 'comment', maxlength: '500', required: true, autocomplete: 'off', 'aria-label': `Comment on ${post.title}`, placeholder: 'Write a comment', oninput: () => drafts.set(post.id, input.value) });
  input.value = drafts.get(post.id) ?? '';
  const send = el('button', { class: 'secondary-button', type: 'submit' }, 'Comment');
  return el('form', { class: 'actions', onsubmit: async (event) => {
    event.preventDefault();
    const text = input.value;
    drafts.delete(post.id);
    if (!await act(send, `/posts/${post.id}/comments`, { method: 'POST', body: { text } }, 'Comment added.')) drafts.set(post.id, text);
  } }, input, send);
}

function card(post) {
  const liked = post.likes.includes(me.userId);
  const decide = (state, label, message) => { const node = el('button', { class: state === 'approved' ? 'primary-button' : 'secondary-button', type: 'button' }, label); node.addEventListener('click', () => act(node, `/posts/${post.id}`, { method: 'PATCH', body: { status: state } }, message)); return node; };
  const like = el('button', { class: 'secondary-button', type: 'button', 'aria-pressed': String(liked) }, `${liked ? 'Liked' : 'Like'} (${post.likes.length})`);
  like.addEventListener('click', () => act(like, `/posts/${post.id}/like`, { method: 'POST', body: { liked: !liked } }, liked ? 'Like removed.' : 'Liked.'));
  return el('article', { class: 'panel post' },
    el('h2', {}, post.title),
    el('p', { class: 'post-meta' }, `${who(post.by)}, ${when(post.createdAt)} `, post.kind === 'promotional' ? el('span', { class: 'badge' }, 'Promotion') : null, STATES[post.status] ? el('span', { class: 'badge bad' }, STATES[post.status]) : null),
    el('p', { class: 'post-text' }, post.content),
    post.placeId ? el('p', {}, el('a', { href: `/place.html?id=${encodeURIComponent(post.placeId)}` }, places.get(post.placeId) ?? 'Open the place')) : null,
    me.role === 'admin' && post.status === 'pending' ? el('div', { class: 'actions' }, decide('approved', 'Approve', 'Approved. Everyone can see it now.'), decide('rejected', 'Reject', 'Rejected. Only its author and the admins see it.')) : null,
    post.status === 'approved' ? [el('div', { class: 'actions' }, like),
      post.comments.length ? el('ul', { class: 'comment-list' }, post.comments.map((comment) => el('li', {}, el('strong', {}, who(comment.by)), ` ${comment.text}`))) : null,
      commentForm(post)] : null);
}

const list = el('div', {});
// Comments being written, by post: a like or a new list keeps them.
const drafts = new Map();
async function load() {
  const answer = await api('/posts');
  if (!answer.ok) { say(detailOf(answer), 'alert-danger'); return false; }
  const { posts } = answer.body;
  const waiting = me.role === 'admin' ? posts.filter((post) => post.status === 'pending') : [];
  const others = posts.filter((post) => !waiting.includes(post));
  list.replaceChildren(
    ...(waiting.length ? [el('h2', { class: 'list-heading' }, `Waiting for you (${waiting.length})`), ...waiting.map(card)] : []),
    el('h2', { class: 'list-heading' }, 'Latest posts'),
    ...(others.length ? others.map(card) : [el('p', {}, 'No posts yet. Write the first one.')]));
  return true;
}

startPage({
  title: 'Sign in to read and write posts',
  onSignedIn: async (user) => {
    me = user;
    drafts.clear();
    say('');
    const answer = await api('/places');
    places = new Map(answer.ok ? answer.body.places.map((place) => [place.id, place.name]) : []);
    list.replaceChildren();
    content.replaceChildren(composer(), list);
    await load();
  }
});
