export const prefix = '/version';

export function createFeature({ env = {} }) {
  const commit = String(env.ATP_COMMIT ?? '').trim();
  return {
    handle({ method, path }) {
      if (path !== '/version') return null;
      if (method !== 'GET') {
        return {
          status: 405,
          headers: { 'content-type': 'application/problem+json', allow: 'GET' },
          body: { status: 405, type: 'https://ai-travel-planner.example/problems/method-not-allowed', title: 'method not allowed', detail: 'Version information is read-only.' }
        };
      }
      return {
        status: 200,
        headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
        body: { commit: commit || 'development' }
      };
    }
  };
}
