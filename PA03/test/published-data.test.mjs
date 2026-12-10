import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

// SHA-256 of the product owners' shared data, exactly as published in their
// repository (DuyITLOR/ai-travel-planner, data/ at commit 50d277c, 2026-12-09),
// which is the data the lecturer's eval reads (travel-eval/README.md and
// dev-set/README.md). weather.json is the dev set's frozen forecast, copied
// into the folder as the dev-set README says. The rubric compares these files
// with the published ones, so any change to these bytes (reformatting, line
// endings, a "fixed" price) must fail the suite. Report data errors to the
// product owners instead.
const publishedSha256 = {
  'README.md': '32e7993e36034436fa8dce8562a881b24ea2daab5bed53cfddb6592d7550b276',
  'menu_items.json': 'a230b0e51f1d59d7be6ec67123cc74960dff837198d6bcb8d4050b6937eb2e95',
  'places.json': 'c74c2d8543827468af44302c95888900240e30e171746a4960c4184cdcd0434b',
  'travel_time_matrix.json': '98d14d6369938a35e51482ca44207a649cb75052dfa5ca80a9ed8d59e751f535',
  'weather.json': 'cc53fbc7231e155473d54e9ebecdb3c8b510e378043b3aa8d8774d365ea559b9'
};

for (const [file, expected] of Object.entries(publishedSha256)) {
  test(`published shared data ${file} is byte-for-byte unchanged`, async () => {
    const bytes = await readFile(new URL(`../shared-data/${file}`, import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), expected);
  });
}

// The lecturer's eval package, version of Thursday 2026-12-10, as published
// (travel-eval-2026-12-10.zip). The rubric (criterion 5) re-scores our run
// with its own copy and compares eval.mjs and the dev set byte for byte, and
// the dev-set README says to keep them as published. Never edit them to make
// a check pass.
const evalSha256 = {
  'README.md': 'd7a0d98f6603224e9ae3f89acbda6ed4dc71d8f61329219b24a044154ff90e53',
  'eval.mjs': 'ce6c207a54e54de4a8e6ffbb4e42831be59bbe3edaa0e8c85a29fb5031bff559',
  'dev-set/README.md': '14b7cf027f419abbb1b7ee66a239f6631323dd98cdd530e0aaf0f6fedb53d46a',
  'dev-set/requests.jsonl': '893a0b6957b89aee2af5a57bf3e08b389ff878e909ff0e771925f9fe1dd9a1ea',
  'dev-set/weather.json': 'cc53fbc7231e155473d54e9ebecdb3c8b510e378043b3aa8d8774d365ea559b9',
  'fixtures/README.md': '84349b23fdf2ab491b71dafeaefaf8ba0d93a3418500592050ebc6e027940933',
  'fixtures/dataset.json': '48f0e4b37c83a51388d09e80d86916f8315ce63f2d2f8045eb4526e3c2b5aabb',
  'fixtures/example/plan.jsonl': '9ff931f6200fb9fd04a81ae6244208e5d3cae090ab759dde748fbf9c7310877e',
  'fixtures/example/request.jsonl': '7a5cf7cf04745a481a8b92cccb49673ff3076e6dc333af9bbf6cd7bbb97d414b',
  'fixtures/example/tool-log.jsonl': '5b844f8545943cda2643246857932f75be89256ec957803c445263f519b4d8b1',
  'fixtures/menu.json': '1ade3d55929f27d07036689ec1e2c5f9debcfd9ecb1881f9f9ddd878f923e598',
  'fixtures/places.json': 'ae2a7181d25096307133cf52a45566d5204c759e48a1528237b1ba3a3bc42c0e',
  'fixtures/requests.jsonl': '23007d55d127416b0194d0325e3bc75735a80174c309f4d44940b048c8569a4f',
  'fixtures/travel.json': '2bc33d4ed10cc02a52711685d9de8e25b460cd879b3cabd999881fa0b860460b',
  'fixtures/weather.json': '5c8b88fddef4b079adf1dd25d51ef81611bab136d019077612afc97d13879b84'
};

for (const [file, expected] of Object.entries(evalSha256)) {
  test(`the eval package travel-eval/${file} is byte-for-byte as published`, async () => {
    const bytes = await readFile(new URL(`../travel-eval/${file}`, import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), expected);
  });
}
