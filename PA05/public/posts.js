// One posts (GET /posts): current member's travel posts.
// Public: no sign-in required for viewing.

const $ = (selector) => document.querySelector(selector);
const status = $('#posts-status');

function fail(message) {
  status.textContent = message;
  status.className = 'alert alert-danger';
}

function renderPosts(posts) {
  document.title = `${posts.length} posts | AI Travel Planner`;
  $('#posts-meta').textContent = `${posts.length} posts`;
  $('#posts-name').textContent = 'My posts';

  const postsList = $('#posts-list');
  postsList.innerHTML = '';
  for (const post of posts) {
    const item = document.createElement('div');
    item.className = 'post-item';
    item.innerHTML = `
      <h3>${post.title}</h3>
      <p>${post.content}</p>
      <p><small>Posted ${new Date(post.createdAt).toLocaleDateString()}</small></p>
    `;
    postsList.append(item);
  }
}

async function load() {
  try {
    const response = await fetch('/posts');
    if (response.status === 401) {
      status.textContent = 'Sign in to view your posts.';
      status.className = 'alert alert-info';
      $('#posts').hidden = true;
      return;
    }
    if (response.status === 404) {
      fail('No posts found. Your posts may not be initialized yet.');
      return;
    }
    if (!response.ok) {
      fail('Posts could not be loaded. Try again.');
      return;
    }
    const posts = await response.json();
    renderPosts(posts);
    status.hidden = true;
    $('#posts').hidden = false;
  } catch (error) {
    fail('The server could not be reached. Try again.');
  }
}

load();