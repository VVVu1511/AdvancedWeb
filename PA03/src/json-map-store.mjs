import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

function readEntries(filePath) {
  if (!existsSync(filePath)) return [];
  const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
  if (!Array.isArray(parsed) || parsed.some((entry) => !Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== 'string')) {
    throw new Error('The JSON map file must contain [string, value] entries.');
  }
  return parsed;
}

export class JsonMapStore {
  #filePath;
  #values;

  constructor(filePath) {
    if (typeof filePath !== 'string' || !filePath) throw new TypeError('A JSON map file path is required.');
    this.#filePath = resolve(filePath);
    this.#values = new Map(readEntries(this.#filePath));
  }

  get size() { return this.#values.size; }
  get(key) { return this.#values.get(key); }
  has(key) { return this.#values.has(key); }
  entries() { return this.#values.entries(); }
  keys() { return this.#values.keys(); }
  values() { return this.#values.values(); }
  [Symbol.iterator]() { return this.#values[Symbol.iterator](); }

  set(key, value) {
    if (typeof key !== 'string' || !key) throw new TypeError('JSON map keys must be non-empty strings.');
    this.#values.set(key, value);
    this.#persist();
    return this;
  }

  delete(key) {
    const deleted = this.#values.delete(key);
    if (deleted) this.#persist();
    return deleted;
  }

  clear() {
    if (!this.#values.size) return;
    this.#values.clear();
    this.#persist();
  }

  #persist() {
    mkdirSync(dirname(this.#filePath), { recursive: true });
    const temporaryPath = `${this.#filePath}.${process.pid}.${randomUUID()}.tmp`;
    try {
      writeFileSync(temporaryPath, `${JSON.stringify([...this.#values], null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
      renameSync(temporaryPath, this.#filePath);
    } catch (error) {
      try { unlinkSync(temporaryPath); } catch {}
      throw error;
    }
  }
}
