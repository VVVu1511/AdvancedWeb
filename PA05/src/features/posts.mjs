import { randomUUID } from 'node:crypto';

// Posts (brief, scope 9): moment posts appear immediately; promotional posts require business role and admin approval.
//   GET    /posts                : visible posts (approved/moments, plus own pending or all for admin)
//   POST   /posts                : { title, content, kind?: 'moment' | 'promotional', placeId? }
//   POST   /posts/:id/like       : { liked: boolean }, or a toggle without a body
//   POST   /posts/:id/comments   : { text }
//   PATCH  /posts/:id            : { status: 'approved' | 'rejected' }, admin only
// A post nobody may see yet answers 404 to the others, and takes no like or comment.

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

export function createFeature({ store, data, now = () => Date.now(), newId = randomUUID }) {
  const posts = store('posts');
  const canSee = (post, userId, role) => post.status === 'approved' || role === 'admin' || post.by === userId;
  // The post to like or comment on, or the answer that refuses it.
  function open(id, userId, role) {
    const post = posts.get(id);
    if (!post || !canSee(post, userId, role)) return { refusal: problem(404, 'post-not-found', 'Post not found.') };
    if (post.status !== 'approved') return { refusal: problem(409, 'post-not-published', 'This post is not published, so it takes no likes or comments.') };
    return { post };
  }

  return {
    handle({ method, path, userId, role, body }) {
      if (path !== '/posts' && !/^\/posts\/[^/]+(\/(like|comments))?$/.test(path)) return null;
      if (!userId) return problem(401, 'authentication-required', 'Sign in to view or create posts.');

      if (method === 'GET' && path === '/posts') {
        const visible = [...posts.values()]
          .filter((p) => canSee(p, userId, role))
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
        if (placeId !== null && (typeof placeId !== 'string' || (data && !data.place(placeId)))) {
          return problem(422, 'invalid-post', 'placeId must be a known place id.');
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
        const { post, refusal } = open(likeMatch[1], userId, role);
        if (refusal) return refusal;
        const likes = new Set(post.likes ?? []);
        const liked = typeof body?.liked === 'boolean' ? body.liked : !likes.has(userId);
        if (liked) likes.add(userId);
        else likes.delete(userId);
        const next = { ...post, likes: [...likes] };
        posts.set(post.id, next);
        return json(200, next);
      }

      const commentMatch = path.match(/^\/posts\/([^/]+)\/comments$/);
      if (method === 'POST' && commentMatch) {
        const { post, refusal } = open(commentMatch[1], userId, role);
        if (refusal) return refusal;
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
