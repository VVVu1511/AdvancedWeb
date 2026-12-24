// What a signed-in member can do on a place: want to go, check in, review.
// The backend refuses a review without a check-in; the form stays open here so
// that the refusal, and its reason, can be seen.
import { api, detailOf, el } from './page-session.mjs';

export async function showMemberPart(place, holder) {
  const status = el('p', { class: 'alert', role: 'status', hidden: true });
  const body = el('div', {});
  const say = (message, kind = '') => { status.textContent = message; status.className = `alert ${kind}`.trim(); status.hidden = !message; };
  holder.replaceChildren(status, body);
  let draft = null; // a review being written: a check-in keeps it
  const path = `/my-places/${encodeURIComponent(place.id)}`;

  async function refresh() {
    const session = await fetch('/session').catch(() => null);
    if (!session) { body.replaceChildren(el('p', {}, 'The server could not be reached, so the reviews are not shown.')); return false; }
    if (!session.ok) {
      body.replaceChildren(el('p', {}, el('a', { href: '/my-places.html' }, 'Sign in'), ' to save this place, check in, or read and write reviews. Then come back to this page.'));
      return false;
    }
    const { userId } = await session.json();
    const [mine, reviews] = await Promise.all([api('/my-places'), api(`/reviews?placeId=${encodeURIComponent(place.id)}`)]);
    const failed = [mine, reviews].find((answer) => !answer.ok);
    if (failed) { body.replaceChildren(); say(detailOf(failed), 'alert-danger'); return false; }
    render(userId, mine.body, reviews.body.reviews);
    return true;
  }

  async function act(button, url, options, message, onDone = () => {}) {
    button.disabled = true;
    const answer = await api(url, options);
    button.disabled = false;
    if (!answer.ok) { say(detailOf(answer), 'alert-danger'); return; }
    onDone();
    if (await refresh()) say(message, 'alert-success');
  }
  const button = (text, kind, change, message) => { const node = el('button', { class: kind, type: 'button' }, text); node.addEventListener('click', () => act(node, path, { method: 'PUT', body: change }, message)); return node; };

  function render(userId, mine, reviews) {
    const [wanted, visited] = [mine.wantToGoIds.includes(place.id), mine.visitedPlaceIds.includes(place.id)];
    const own = reviews.find((review) => review.by === userId);
    const rating = el('select', { name: 'rating' }, [5, 4, 3, 2, 1].map((stars) => el('option', { value: String(stars) }, `${stars} of 5`)));
    rating.value = draft?.rating ?? String(own?.rating ?? 5);
    const comment = el('textarea', { name: 'comment', rows: '3', maxlength: '500', required: true });
    comment.value = draft?.comment ?? own?.comment ?? '';
    const keep = () => { draft = { rating: rating.value, comment: comment.value }; };
    rating.addEventListener('change', keep);
    comment.addEventListener('input', keep);
    const send = el('button', { class: 'primary-button', type: 'submit' }, own ? 'Change my review' : 'Send the review');
    const average = reviews.length ? (reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length).toFixed(1) : null;
    body.replaceChildren(
      el('div', { class: 'actions' },
        visited ? el('span', { class: 'badge good' }, 'You checked in') : button('Check in', 'primary-button', { visited: true }, 'You checked in. You can review this place now.'),
        visited ? button('Undo the check-in', 'secondary-button', { visited: false }, 'Your check-in is undone.') : null,
        wanted ? button('Remove from want to go', 'secondary-button', { want: false }, 'It is off your list.') : visited ? null : button('I want to go', 'secondary-button', { want: true }, 'It is on your want-to-go list.'),
        el('a', { href: '/my-places.html' }, 'My places')),
      el('h3', { id: 'reviews' }, average ? `Reviews: ${average} of 5 from ${reviews.length}` : 'No reviews yet'),
      reviews.length ? el('ul', { class: 'comment-list' }, reviews.map((review) => el('li', {}, el('strong', {}, `${review.rating} of 5, ${review.by === userId ? 'you' : review.by}`), ` ${review.comment}`))) : '',
      el('form', { class: 'panel', onsubmit: (event) => { event.preventDefault(); act(send, '/reviews', { method: 'POST', body: { placeId: place.id, rating: Number(rating.value), comment: comment.value } }, 'Your review is saved.', () => { draft = null; }); } },
        el('p', {}, visited ? 'You have checked in, so you can review this place.' : 'A review needs a check-in first.'),
        el('div', { class: 'field-row' }, el('label', {}, 'Rating', rating)), el('label', {}, 'Your review', comment), el('div', { class: 'actions' }, send)));
  }
  await refresh();
  if (location.hash === '#reviews') holder.scrollIntoView();
}
