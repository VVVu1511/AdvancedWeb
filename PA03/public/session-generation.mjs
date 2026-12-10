function abortError() {
  const error = new Error('The session changed.');
  error.name = 'AbortError';
  return error;
}

export class SessionRequestScope {
  #controller = new AbortController();
  #fetcher;
  #generation = 0;

  constructor(fetcher = globalThis.fetch.bind(globalThis)) {
    this.#fetcher = fetcher;
  }

  get generation() { return this.#generation; }

  renew() {
    this.#controller.abort();
    this.#controller = new AbortController();
    this.#generation += 1;
    return this.#generation;
  }

  isCurrent(generation) { return generation === this.#generation; }

  fetch(resource, options = {}, generation = this.#generation) {
    if (!this.isCurrent(generation)) return Promise.reject(abortError());
    return this.#fetcher(resource, { ...options, signal: this.#controller.signal });
  }
}

export async function logoutSession(fetcher = globalThis.fetch.bind(globalThis)) {
  try {
    const response = await fetcher('/session/logout', { method: 'POST' });
    return response.ok;
  } catch {
    return false;
  }
}
