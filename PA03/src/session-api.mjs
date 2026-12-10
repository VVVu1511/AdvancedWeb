import { randomBytes, scrypt as scryptCallback, scryptSync, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const problemBase = 'https://ai-travel-planner.example/problems/';
const cookieName = 'pa3_session';
const scrypt = promisify(scryptCallback);

function json(status, body, headers = {}) {
  return { status, headers: { 'content-type': 'application/json', ...headers }, body };
}

function problem(status, type, detail) {
  return {
    status,
    headers: { 'content-type': 'application/problem+json' },
    body: { status, type: `${problemBase}${type}`, title: type.replaceAll('-', ' '), detail }
  };
}

function normalizeEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

function parseCookies(header = '') {
  const cookies = new Map();
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 1) continue;
    cookies.set(part.slice(0, separator).trim(), part.slice(separator + 1).trim());
  }
  return cookies;
}

export class SessionStore {
  #accounts = new Map();
  #sessions = new Map();
  #ttlMs;
  #secureCookies;
  #now;
  #dummy;

  constructor({ accounts, ttlMs = 8 * 60 * 60 * 1_000, secureCookies = true, now = Date.now } = {}) {
    if (!Array.isArray(accounts) || !accounts.length) throw new TypeError('At least one test account is required.');
    if (!Number.isInteger(ttlMs) || ttlMs < 1) throw new TypeError('ttlMs must be a positive integer.');
    if (typeof now !== 'function') throw new TypeError('now must be a function.');
    this.#ttlMs = ttlMs;
    this.#secureCookies = secureCookies;
    this.#now = now;
    const dummySalt = randomBytes(16);
    this.#dummy = { salt: dummySalt, digest: scryptSync(randomBytes(32), dummySalt, 32) };
    for (const account of accounts) {
      const email = normalizeEmail(account?.email);
      if (!email || typeof account?.userId !== 'string' || !account.userId || typeof account?.password !== 'string' || account.password.length < 8) {
        throw new TypeError('Each account needs userId, email and a password of at least 8 characters.');
      }
      if (this.#accounts.has(email)) throw new TypeError(`Duplicate account email ${email}.`);
      const salt = randomBytes(16);
      this.#accounts.set(email, { userId: account.userId, salt, digest: scryptSync(account.password, salt, 32) });
    }
  }

  get size() { return this.#sessions.size; }

  async login(emailInput, password) {
    this.#sweep(this.#now());
    const account = this.#accounts.get(normalizeEmail(emailInput));
    const target = account ?? this.#dummy;
    const candidate = await scrypt(typeof password === 'string' ? password : '', target.salt, 32);
    if (!account || typeof password !== 'string' || !timingSafeEqual(candidate, target.digest)) return null;
    const now = this.#now();
    this.#sweep(now);
    const token = randomBytes(32).toString('base64url');
    this.#sessions.set(token, { userId: account.userId, expiresAt: now + this.#ttlMs });
    return { userId: account.userId, cookie: this.#cookie(token, Math.floor(this.#ttlMs / 1_000)) };
  }

  authenticate(request) {
    const token = parseCookies(request?.headers?.cookie).get(cookieName);
    if (!token) return null;
    const session = this.#sessions.get(token);
    if (!session) return null;
    if (session.expiresAt <= this.#now()) {
      this.#sessions.delete(token);
      return null;
    }
    return { userId: session.userId };
  }

  logout(request) {
    const token = parseCookies(request?.headers?.cookie).get(cookieName);
    if (token) this.#sessions.delete(token);
    return this.#cookie('', 0);
  }

  #cookie(token, maxAge) {
    return [
      `${cookieName}=${token}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      `Max-Age=${maxAge}`,
      this.#secureCookies ? 'Secure' : null
    ].filter(Boolean).join('; ');
  }

  #sweep(now) {
    for (const [token, session] of this.#sessions) if (session.expiresAt <= now) this.#sessions.delete(token);
  }
}

export function createSessionApi({ sessions }) {
  if (!sessions || typeof sessions.login !== 'function') throw new TypeError('A session store is required.');
  return {
    async handle({ method, path, body, headers = {}, userId }) {
      if (method === 'POST' && path === '/session/login') {
        const result = await sessions.login(body?.email, body?.password);
        if (!result) return problem(401, 'invalid-credentials', 'The email or password is incorrect.');
        return json(200, { userId: result.userId }, { 'set-cookie': result.cookie });
      }
      if (method === 'POST' && path === '/session/logout') {
        return { status: 204, headers: { 'set-cookie': sessions.logout({ headers }) }, body: undefined };
      }
      if (method === 'GET' && path === '/session') {
        if (!userId) return problem(401, 'authentication-required', 'Sign in to continue.');
        return json(200, { userId });
      }
      return problem(404, 'not-found', 'No matching session endpoint exists.');
    }
  };
}
