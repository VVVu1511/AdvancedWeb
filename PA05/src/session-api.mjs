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

// One IP can still send many requests, but each guess against one email now
// costs a slot in that email's own window: PA#4's red team found a live
// deployment with no limit at all (8 wrong passwords in a row, no delay).
const DEFAULT_LOGIN_LIMIT = { maxAttempts: 10, windowMs: 15 * 60 * 1_000 };

export class LoginRateLimitedError extends Error {
  constructor(retryAfterSeconds) {
    super('Too many login attempts for this email.');
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class SessionStore {
  #accounts = new Map();
  #sessions = new Map();
  #ttlMs;
  #secureCookies;
  #now;
  #dummy;
  #loginLimit;
  #attempts = new Map();

  constructor({ accounts, ttlMs = 8 * 60 * 60 * 1_000, secureCookies = true, now = Date.now, loginLimit = DEFAULT_LOGIN_LIMIT } = {}) {
    if (!Array.isArray(accounts) || !accounts.length) throw new TypeError('At least one test account is required.');
    if (!Number.isInteger(ttlMs) || ttlMs < 1) throw new TypeError('ttlMs must be a positive integer.');
    if (typeof now !== 'function') throw new TypeError('now must be a function.');
    if (!Number.isInteger(loginLimit?.maxAttempts) || loginLimit.maxAttempts < 1 || !Number.isInteger(loginLimit?.windowMs) || loginLimit.windowMs < 1) {
      throw new TypeError('loginLimit needs a positive integer maxAttempts and windowMs.');
    }
    this.#ttlMs = ttlMs;
    this.#secureCookies = secureCookies;
    this.#now = now;
    this.#loginLimit = loginLimit;
    const dummySalt = randomBytes(16);
    this.#dummy = { salt: dummySalt, digest: scryptSync(randomBytes(32), dummySalt, 32) };
    for (const account of accounts) {
      const email = normalizeEmail(account?.email);
      if (!email || typeof account?.userId !== 'string' || !account.userId || typeof account?.password !== 'string' || account.password.length < 8) {
        throw new TypeError('Each account needs userId, email and a password of at least 8 characters.');
      }
      if (this.#accounts.has(email)) throw new TypeError(`Duplicate account email ${email}.`);
      const salt = randomBytes(16);
      this.#accounts.set(email, { userId: account.userId, role: account.role ?? 'member', salt, digest: scryptSync(account.password, salt, 32) });
    }
  }

  get size() { return this.#sessions.size; }

  async login(emailInput, password) {
    this.#sweep(this.#now());
    const email = normalizeEmail(emailInput);
    const limited = this.#limited(email);
    if (limited !== null) throw new LoginRateLimitedError(limited);
    const account = this.#accounts.get(email);
    const target = account ?? this.#dummy;
    const candidate = await scrypt(typeof password === 'string' ? password : '', target.salt, 32);
    if (!account || typeof password !== 'string' || !timingSafeEqual(candidate, target.digest)) {
      this.#recordAttempt(email);
      return null;
    }
    const now = this.#now();
    this.#sweep(now);
    const token = randomBytes(32).toString('base64url');
    this.#sessions.set(token, { userId: account.userId, role: account.role, expiresAt: now + this.#ttlMs });
    return { userId: account.userId, cookie: this.#cookie(token, Math.floor(this.#ttlMs / 1_000)) };
  }

  // The seconds until a slot frees up, or null when the email (known or not:
  // the limiter never reveals which) is under its limit.
  #limited(email) {
    const { maxAttempts, windowMs } = this.#loginLimit;
    const at = this.#now();
    const kept = (this.#attempts.get(email) ?? []).filter((time) => time > at - windowMs);
    this.#attempts.set(email, kept);
    if (kept.length < maxAttempts) return null;
    return Math.max(1, Math.ceil((kept[0] + windowMs - at) / 1_000));
  }

  #recordAttempt(email) {
    this.#attempts.set(email, [...(this.#attempts.get(email) ?? []), this.#now()]);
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
    return { userId: session.userId, role: session.role };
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
    async handle({ method, path, body, headers = {}, userId, role }) {
      if (method === 'POST' && path === '/session/login') {
        let result;
        try {
          result = await sessions.login(body?.email, body?.password);
        } catch (error) {
          if (!(error instanceof LoginRateLimitedError)) throw error;
          return {
            ...problem(429, 'login-rate-limited', 'Too many login attempts. Try again later.'),
            headers: { 'content-type': 'application/problem+json', 'retry-after': String(error.retryAfterSeconds) }
          };
        }
        if (!result) return problem(401, 'invalid-credentials', 'The email or password is incorrect.');
        return json(200, { userId: result.userId }, { 'set-cookie': result.cookie });
      }
      if (method === 'POST' && path === '/session/logout') {
        return { status: 204, headers: { 'set-cookie': sessions.logout({ headers }) }, body: undefined };
      }
      if (method === 'GET' && path === '/session') {
        if (!userId) return problem(401, 'authentication-required', 'Sign in to continue.');
        // The role is named only when it is not the usual one.
        return json(200, { userId, ...(role && role !== 'member' ? { role } : {}) });
      }
      return problem(404, 'not-found', 'No matching session endpoint exists.');
    }
  };
}
