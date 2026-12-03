import { readFileSync } from 'node:fs';

const severityLevels = new Set(['unknown', 'negligible', 'low', 'medium', 'high', 'critical']);
const blockingLevels = new Set(['high', 'critical']);

function checkReport(path) {
  const report = JSON.parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(report?.matches)) throw new Error('Missing Grype matches');
  if (
    report.matches.some(
      ({ vulnerability } = {}) =>
        typeof vulnerability?.id !== 'string' ||
        vulnerability.id.trim() === '' ||
        typeof vulnerability.severity !== 'string' ||
        !severityLevels.has(vulnerability.severity.toLowerCase()),
    )
  ) {
    throw new Error('Invalid vulnerability finding');
  }
  const blocking = report.matches.filter(({ vulnerability }) =>
    blockingLevels.has(vulnerability.severity.toLowerCase()),
  );
  for (const { artifact, vulnerability } of blocking) {
    console.error(
      JSON.stringify({
        package: artifact?.name,
        version: artifact?.version,
        path: artifact?.locations?.map(({ path }) => path),
        vulnerability: vulnerability.id,
        severity: vulnerability.severity,
      }),
    );
  }
  return blocking.length === 0 ? 0 : 1;
}

try {
  process.exitCode = checkReport(process.argv[2]);
} catch {
  console.error('The release image scan did not produce a valid Grype report.');
  process.exitCode = 2;
}
