import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { inspectRelease } from '../src/release-readiness.mjs';

test('the current release record names only the external evidence still missing', async () => {
  const pa3Text = await readFile(new URL('../PA3.md', import.meta.url), 'utf8');
  const selfAssessmentText = await readFile(new URL('../SELF_ASSESSMENT_REPORT.md', import.meta.url), 'utf8');
  const evalReportText = await readFile(new URL('../runs/dev/eval-report.txt', import.meta.url), 'utf8');
  assert.deepEqual(inspectRelease({ pa3Text, selfAssessmentText, evalReportText }), [
    'Deployment URL is still pending.',
    'Recording URL is still pending.',
    'Self-assessment is still marked provisional.'
  ]);
});

test('a complete record with a passing eval is release-ready', () => {
  const issues = inspectRelease({
    pa3Text: '- Deployment URL: https://example.test\n- Recording URL: https://video.example.test/demo\nDue Tuesday, December 15, 2026, 22:00.',
    selfAssessmentText: '# Final self-assessment\nTotal 90/100',
    evalReportText: 'PASS\n12 requests, 12 plans read'
  });
  assert.deepEqual(issues, []);
});

test('the release gate catches a missing eval pass and stale deadline', () => {
  const issues = inspectRelease({ pa3Text: 'Deployment URL: https://x\nRecording URL: https://y', selfAssessmentText: 'Final', evalReportText: 'FAIL' });
  assert.deepEqual(issues, [
    'PA3.md does not name the December 15 submission deadline.',
    'Committed eval report does not pass.'
  ]);
});
