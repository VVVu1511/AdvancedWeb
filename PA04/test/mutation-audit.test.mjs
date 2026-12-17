import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { MUTATIONS, applyMutation } from '../scripts/mutation-audit.mjs';

// The mutation audit (PA#4 criterion 3: "a test that still passes with the
// check deleted ... we delete the check and run your test"). Every mutation
// names the file it changes and the exact text it removes or breaks. These
// tests keep the list true: if the code moves and a mutation no longer finds
// its text, the audit would silently test nothing.

const root = fileURLToPath(new URL('../', import.meta.url));

test('the audit covers every group of guardrails the report claims, with a test file for each mutation', () => {
  assert.ok(MUTATIONS.length >= 30, `${MUTATIONS.length} mutations`);
  const ids = MUTATIONS.map((mutation) => mutation.id);
  assert.equal(new Set(ids).size, ids.length, 'ids are unique');
  for (const mutation of MUTATIONS) {
    assert.ok(mutation.rule && mutation.file && mutation.find && mutation.tests?.length, mutation.id);
    assert.notEqual(mutation.find, mutation.replace, mutation.id);
    for (const testFile of mutation.tests) assert.ok(existsSync(`${root}${testFile}`), `${mutation.id}: ${testFile}`);
  }
  for (const group of ['limits', 'schema', 'tools', 'model input', 'gemini adapter', 'human gate']) {
    assert.ok(MUTATIONS.some((mutation) => mutation.group === group), group);
  }
});

test('every mutation finds its text exactly once, so none of them tests nothing', async () => {
  for (const mutation of MUTATIONS) {
    const source = await readFile(`${root}${mutation.file}`, 'utf8');
    const count = source.split(mutation.find).length - 1;
    assert.equal(count, 1, `${mutation.id}: "${mutation.find.slice(0, 60)}" found ${count} times in ${mutation.file}`);
    assert.notEqual(applyMutation(source, mutation), source, mutation.id);
  }
});
