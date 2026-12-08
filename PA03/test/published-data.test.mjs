import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

// SHA-256 of the files exactly as the product owners published them in
// atp-data-export.zip (checked 2026-11-24, export dated 2026-12-03).
// The rubric compares the repository data with the published copy, so any
// change to these bytes (reformatting, line endings, a "fixed" price) must
// fail the suite. Report data errors to the product owners instead.
const publishedSha256 = {
  'README.md': 'cae5ae329e0ab99f6e5f46861bd0da2ec8e6ee68b4df20d362fa29da3fba1dd7',
  'menu_items.json': '39614f40b9ee016cd1ba3cf79878c4f6db7780c322bb644f7c0c4f0db355a26c',
  'places.json': 'b2ef9a68dfea5e76dc16f535cecaf60f80e956f94b5debb6eba4499e729c6730',
  'travel_time_matrix.json': '9a00dd2ccc3e06c3c570f0761e1c9503e12f9b0cb90346dfef3d80eb08be7a46'
};

for (const [file, expected] of Object.entries(publishedSha256)) {
  test(`published place data ${file} is byte-for-byte unchanged`, async () => {
    const bytes = await readFile(new URL(`../atp-data-export/${file}`, import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), expected);
  });
}
