#!/usr/bin/env node

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const exceptionsPath = path.join(process.cwd(), 'security-audit-exceptions.json');
const audit = spawnSync('npm', ['audit', '--omit=dev', '--json'], {
  cwd: process.cwd(),
  encoding: 'utf8',
  maxBuffer: 16 * 1024 * 1024,
});

if (audit.error) {
  console.error(`Could not run npm audit: ${audit.error.message}`);
  process.exit(1);
}
if (audit.signal || (audit.status !== 0 && audit.status !== 1)) {
  console.error(`npm audit could not complete (exit ${audit.status ?? audit.signal}).`);
  if (audit.stderr) console.error(audit.stderr.trim());
  process.exit(1);
}

let report;
try {
  report = JSON.parse(audit.stdout);
} catch {
  console.error('npm audit did not return valid JSON.');
  if (audit.stderr) console.error(audit.stderr.trim());
  process.exit(1);
}

let exceptionFile;
try {
  exceptionFile = JSON.parse(fs.readFileSync(exceptionsPath, 'utf8'));
} catch (error) {
  console.error(`Could not read ${path.basename(exceptionsPath)}: ${error.message}`);
  process.exit(1);
}

if (!Array.isArray(exceptionFile.exceptions)) {
  console.error('security-audit-exceptions.json must contain an exceptions array.');
  process.exit(1);
}

const exceptionKey = (entry) => `${entry.package}::${entry.advisory}`;
const exceptionMap = new Map();
const today = new Date().toISOString().slice(0, 10);

for (const entry of exceptionFile.exceptions) {
  const requiredStrings = ['package', 'advisory', 'affectedPath', 'owner', 'reason', 'mitigation', 'expiresOn'];
  if (requiredStrings.some((field) => typeof entry[field] !== 'string' || !entry[field].trim())) {
    console.error('Each exception requires package, advisory, affectedPath, owner, reason, mitigation, and expiresOn.');
    process.exit(1);
  }
  if (!/^GHSA-[a-z0-9-]+$/i.test(entry.advisory)) {
    console.error(`Invalid advisory identifier for ${entry.package}: ${entry.advisory}`);
    process.exit(1);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.expiresOn) || entry.expiresOn <= today) {
    console.error(`Expired or invalid exception for ${entry.package} ${entry.advisory}; expiry must be a future YYYY-MM-DD date.`);
    process.exit(1);
  }
  const key = exceptionKey(entry);
  if (exceptionMap.has(key)) {
    console.error(`Duplicate exception entry: ${key}`);
    process.exit(1);
  }
  exceptionMap.set(key, entry);
}

const blocking = new Map();
const vulnerabilities = report.vulnerabilities ?? {};

for (const [affectedPackage, vulnerability] of Object.entries(vulnerabilities)) {
  if (!['high', 'critical'].includes(vulnerability.severity)) continue;

  for (const advisory of vulnerability.via ?? []) {
    if (!advisory || typeof advisory !== 'object') continue;
    if (!['high', 'critical'].includes(advisory.severity ?? vulnerability.severity)) continue;

    const advisoryMatch = advisory.url?.match(/GHSA-[a-z0-9-]+/i);
    if (!advisoryMatch) {
      const key = `${affectedPackage}::unidentified-advisory`;
      blocking.set(key, {
        package: affectedPackage,
        advisory: 'unidentified advisory',
        title: advisory.title ?? 'High or critical advisory without a GHSA identifier',
      });
      continue;
    }

    const packageName = advisory.name ?? affectedPackage;
    const id = advisoryMatch[0].toUpperCase();
    const key = `${packageName}::${id}`;
    blocking.set(key, { package: packageName, advisory: id, title: advisory.title ?? id });
  }
}

const unmatchedExceptions = [...exceptionMap.keys()].filter((key) => !blocking.has(key));
if (unmatchedExceptions.length) {
  console.error('Remove stale exception entries that no longer match an active high/critical advisory:');
  for (const key of unmatchedExceptions) console.error(`- ${key}`);
}

const unexcepted = [...blocking.entries()].filter(([key]) => !exceptionMap.has(key));
const counts = report.metadata?.vulnerabilities ?? {};
console.log(
  `Production audit: ${counts.critical ?? 0} critical, ${counts.high ?? 0} high, ${counts.moderate ?? 0} moderate, ${counts.low ?? 0} low.`,
);

if ((counts.critical ?? 0) + (counts.high ?? 0) > 0 && blocking.size === 0) {
  console.error('npm reported high/critical packages but no identifiable GHSA entries; refusing to pass an incomplete report.');
  process.exit(1);
}

for (const [key, finding] of blocking) {
  const exception = exceptionMap.get(key);
  if (exception) {
    console.warn(
      `APPROVED EXCEPTION ${finding.package} ${finding.advisory} (owner ${exception.owner}, expires ${exception.expiresOn}): ${exception.reason}`,
    );
  } else {
    console.error(`UNAPPROVED ${finding.package} ${finding.advisory}: ${finding.title}`);
  }
}

if (unexcepted.length || unmatchedExceptions.length) {
  process.exit(1);
}
