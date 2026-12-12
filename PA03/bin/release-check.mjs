#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { inspectRelease } from '../src/release-readiness.mjs';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const issues = inspectRelease({
  pa3Text: await read('../PA3.md'),
  selfAssessmentText: await read('../SELF_ASSESSMENT_REPORT.md'),
  evalReportText: await read('../runs/dev/eval-report.txt')
});

if (issues.length) {
  process.stderr.write(`Release is not ready:\n${issues.map((issue) => `- ${issue}`).join('\n')}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write('Release evidence is complete. The commit may be tagged pa3 after final verification.\n');
}
