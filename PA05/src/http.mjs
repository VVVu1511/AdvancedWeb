import { createServer } from 'node:http';

const defaultMaxBodyBytes = 1024 * 1024;
const problemHeaders = { 'content-type': 'application/problem+json' };
const problemBase = 'https://ai-travel-planner.example/problems/';

function send(reply, status, detail) {
  if (reply.destroyed || reply.writableEnded) return;
  reply.writeHead(status, problemHeaders);
  const type = status === 413 ? 'payload-too-large' : status === 400 ? 'bad-request' : 'internal-server-error';
  reply.end(JSON.stringify({ status, type: `${problemBase}${type}`, title: status === 413 ? 'Payload too large' : status === 400 ? 'Bad request' : 'Request failed', detail }));
}

export function createHttpServer(app, { authenticate = () => null, maxBodyBytes = defaultMaxBodyBytes, onError = () => {} } = {}) {
  if (!Number.isInteger(maxBodyBytes) || maxBodyBytes < 0) throw new RangeError('maxBodyBytes must be a non-negative integer.');
  return createServer(async (request, reply) => {
    try {
      const chunks = [];
      let totalBytes = 0;
      for await (const chunk of request) {
        totalBytes += chunk.length;
        if (totalBytes > maxBodyBytes) {
          send(reply, 413, 'The request body exceeds the configured size limit.');
          request.resume();
          return;
        }
        chunks.push(chunk);
      }
      if (request.aborted) {
        send(reply, 400, 'The request was aborted.');
        return;
      }
      if (reply.destroyed) return;
      let body;
      try { body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined; } catch { body = undefined; }
      const identity = await authenticate(request);
      const userId = typeof identity === 'string' ? identity : identity?.userId ?? null;
      const role = userId ? identity?.role ?? 'member' : null;
      if (request.aborted) {
        send(reply, 400, 'The request was aborted.');
        return;
      }
      if (reply.destroyed) return;
      const url = new URL(request.url, `http://${request.headers.host}`);
      const result = await app.handle({ method: request.method, path: url.pathname, query: Object.fromEntries(url.searchParams), headers: request.headers, userId, role, body });
      if (request.aborted) {
        send(reply, 400, 'The request was aborted.');
        return;
      }
      if (reply.destroyed || reply.writableEnded) return;
      reply.writeHead(result.status, result.headers);
      const payload = typeof result.body === 'string' || Buffer.isBuffer(result.body)
        ? result.body
        : JSON.stringify(result.body);
      reply.end(payload);
    } catch (error) {
      if (reply.destroyed || reply.writableEnded) return;
      if (request.aborted) {
        send(reply, 400, 'The request was aborted.');
        return;
      }
      // The caller gets no detail; the log does, or nobody could find the bug.
      onError(error, { method: request.method, path: request.url.split('?')[0] });
      send(reply, 500, 'The request could not be processed.');
    }
  });
}
