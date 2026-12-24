import { appendFileSync, existsSync, readFileSync } from 'node:fs';

// The structured event log (docs/pa5-contracts.md, E1). Every line is one JSON
// object with time, level, service, event and id, where id is the run or plan
// id, so one id finds every line of a run. Lines go to standard output and,
// when a file is given, to a JSON-lines file that survives a restart.
//
// emit never throws: a log line must not break the request that wrote it.
// A field that could carry a person or a prompt is left out, at any depth.

const FORBIDDEN = new Set(['email', 'password', 'name', 'prompt', 'system', 'cookie', 'authorization', 'apikey', 'token']);

function clean(value) {
  if (Array.isArray(value)) return value.map(clean);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !FORBIDDEN.has(key.toLowerCase())).map(([key, entry]) => [key, clean(entry)]));
}

function readLines(file) {
  if (!file || !existsSync(file)) return [];
  // A process killed while writing can leave a broken last line: skip it.
  return readFileSync(file, 'utf8').split('\n').flatMap((line) => {
    try { return line ? [JSON.parse(line)] : []; } catch { return []; }
  });
}

export function createEventLog({ file = null, service = 'atp-web', now = () => Date.now(), write = (line) => process.stdout.write(line) } = {}) {
  const entries = readLines(file);
  // End a line that a killed process cut, or the next one would be glued to it
  // and lost with it.
  try { if (file && existsSync(file) && !/(^|\n)$/.test(readFileSync(file, 'utf8').slice(-1))) appendFileSync(file, '\n'); } catch (error) { process.stderr.write(`event log: ${error.message}\n`); }
  return Object.freeze({
    emit(event, { id = null, level = 'info', ...fields } = {}) {
      try {
        const entry = { ...clean(fields), time: new Date(now()).toISOString(), level, service, event, id };
        const line = `${JSON.stringify(entry)}\n`;
        entries.push(entry);
        write(line);
        if (file) appendFileSync(file, line, { encoding: 'utf8', mode: 0o600 });
      } catch (error) {
        try { process.stderr.write(`event log: ${error.message}\n`); } catch { /* nothing left to do */ }
      }
    },
    // The entries that match every filter given, oldest first.
    query({ id, event, since } = {}) {
      return entries
        .filter((entry) => (id === undefined || entry.id === id) && (event === undefined || entry.event === event) && (since === undefined || entry.time >= since))
        .map((entry) => structuredClone(entry));
    }
  });
}
