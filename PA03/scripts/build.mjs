import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { execSync } from 'node:child_process';

// PA#3 build check. The project is dependency-free native ESM, so there is no
// transpile or bundle step: the build check validates that every JavaScript
// source file parses under Node.js, catching syntax errors before they reach
// tests or the running service. Runs from PA03/ and checks src/, test/ and
// scripts/.

async function files(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  return (await Promise.all(entries.map((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? files(path) : entry.name.endsWith('.mjs') ? [path] : [];
  }))).flat();
}

const targets = (await Promise.all(['src', 'test', 'scripts'].map(files))).flat();
for (const file of targets) {
  execSync(`node --check "${file}"`, { stdio: 'pipe' });
}
console.log(`Build check passed for ${targets.length} JavaScript files.`);
