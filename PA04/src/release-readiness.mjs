export function inspectRelease({ pa3Text, selfAssessmentText, evalReportText }) {
  const issues = [];
  if (!/Tuesday, December 15, 2026, 22:00/i.test(pa3Text)) issues.push('PA3.md does not name the December 15 submission deadline.');
  if (/Deployment URL:\s*PENDING/i.test(pa3Text)) issues.push('Deployment URL is still pending.');
  if (/Recording URL:\s*PENDING/i.test(pa3Text)) issues.push('Recording URL is still pending.');
  if (/\bprovisional\b/i.test(selfAssessmentText)) issues.push('Self-assessment is still marked provisional.');
  if (!/\bPASS\b/.test(evalReportText)) issues.push('Committed eval report does not pass.');
  return issues;
}
