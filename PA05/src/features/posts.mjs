import { randomUUID } from 'node:crypto';

// Posts (brief, scope 9): moment posts appear immediately; promotional posts require business role and admin approval.
//   GET    /posts                : visible posts (approved/moments, plus own pending or all for admin)
//   POST   /posts                : { title, content, kind?: 'moment' | 'promotional', placeId? }
//   POST   /posts/:id/like       : toggle/add like
//   POST   /posts/:id/comments   : { text }
//   PATCH  /posts/:id            : { status: 'approved' | 'rejected' }, admin only

export const prefix = '/posts';

const problemBase = 'https://ai-travel-planner.example/problems/';
function problem(status, type, detail) {
  return {
    status,
    headers: { 'content-type': 'application/problem+json' },
    body: { status, type: `${problemBase}${type}`, title: type.replaceAll('-', ' '), detail }
  };
}
const json = (status, body) => ({
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  body
});

export function createFeature({ store, now = () => Date.now(), newId = randomUUID }) {
  const posts = store('posts');

  return {
    handle({ method, path, userId, role, body }) {
      if (path !== '/posts' && !/^\/posts\/[^/]+(\/(like|comments))?$/.test(path)) return null;
      if (!userId) return problem(401, 'authentication-required', 'Sign in to view or create posts.');

      if (method === 'GET' && path === '/posts') {
        const visible = [...posts.values()]
          .filter((p) => p.status === 'approved' || role === 'admin' || p.by === userId)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        return json(200, { posts: visible });
      }

      if (method === 'POST' && path === '/posts') {
        const { title, content, kind = 'moment', placeId = null } = body || {};
        if (kind !== 'moment' && kind !== 'promotional') {
          return problem(422, 'invalid-post', 'kind must be moment or promotional.');
        }
        if (kind === 'promotional' && role !== 'business' && role !== 'admin') {
          return problem(403, 'business-required', 'Only a business account can create a promotional post.');
        }
        if (typeof title !== 'string' || title.trim().length === 0 || title.length > 200) {
          return problem(422, 'invalid-post', 'title must be 1 to 200 characters.');
        }
        if (typeof content !== 'string' || content.trim().length === 0 || content.length > 1000) {
          return problem(422, 'invalid-post', 'content must be 1 to 1000 characters.');
        }

        const post = {
          id: newId(),
          kind,
          status: kind === 'promotional' ? 'pending' : 'approved',
          title: title.trim(),
          content: content.trim(),
          placeId,
          by: userId,
          createdAt: new Date(now()).toISOString(),
          likes: [],
          comments: []
        };
        posts.set(post.id, post);
        return json(201, post);
      }

      const likeMatch = path.match(/^\/posts\/([^/]+)\/like$/);
      if (method === 'POST' && likeMatch) {
        const post = posts.get(likeMatch[1]);
        if (!post) return problem(404, 'post-not-found', 'Post not found.');
        const likes = new Set(post.likes ?? []);
        if (likes.has(userId)) likes.delete(userId);
        else likes.add(userId);
        const next = { ...post, likes: [...likes] };
        posts.set(post.id, next);
        return json(200, next);
      }

      const commentMatch = path.match(/^\/posts\/([^/]+)\/comments$/);
      if (method === 'POST' && commentMatch) {
        const post = posts.get(commentMatch[1]);
        if (!post) return problem(404, 'post-not-found', 'Post not found.');
        const text = body?.text;
        if (typeof text !== 'string' || text.trim().length === 0 || text.length > 500) {
          return problem(422, 'invalid-comment', 'Comment text must be 1 to 500 characters.');
        }
        const comment = { id: newId(), by: userId, text: text.trim(), createdAt: new Date(now()).toISOString() };
        const next = { ...post, comments: [...(post.comments ?? []), comment] };
        posts.set(post.id, next);
        return json(201, next);
      }

      const patchMatch = path.match(/^\/posts\/([^/]+)$/);
      if (method === 'PATCH' && patchMatch) {
        if (role !== 'admin') return problem(403, 'admin-required', 'Only an admin can approve or reject posts.');
        const post = posts.get(patchMatch[1]);
        if (!post) return problem(404, 'post-not-found', 'Post not found.');
        const status = body?.status;
        if (status !== 'approved' && status !== 'rejected') {
          return problem(422, 'invalid-post', 'status must be approved or rejected.');
        }
        const next = { ...post, status };
        posts.set(post.id, next);
        return json(200, next);
      }

      return null;
    }
  };
}
