#!/usr/bin/env node
/* eslint-disable no-console */
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

// Intentionally public Firebase client app identifiers (protected by Firebase project rules, never private credentials)
const ALLOWED_PUBLIC_FIREBASE_CLIENT_KEY_HASHES = new Map([
  ['apps/web/src/lib/firebase.ts', 'd0e68cf46aca07e5841f57d097c0b95147abad0994606a37a3ea73ec751e2c39'],
  ['apps/mobile/android/app/google-services.json', '209c701a60e26082c13c663180cf99710142e40d1406133adff3519a9abfa640'],
]);

function isAllowedPublicClientKey(relPath, value) {
  const expected = ALLOWED_PUBLIC_FIREBASE_CLIENT_KEY_HASHES.get(relPath);
  if (!expected) return false;
  return crypto.createHash('sha256').update(value).digest('hex') === expected;
}

const SKIP_BINARY_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.svg',
  '.woff', '.woff2', '.ttf', '.eot', '.pdf', '.xlsx', '.zip',
  '.gz', '.tar', '.jar', '.keystore', '.lock',
]);

const SKIP_SELF = new Set([
  'scripts/check-secret-hygiene.cjs',
]);

const PLACEHOLDER_TOKENS = [
  'example', 'synthetic', 'placeholder', 'changeme', 'change-me',
  'your-', 'your_', 'dummy', 'fake', 'mock', 'local-dev', 'dev-secret',
  'test-secret', 'replace-me', '<', '>', '${',
];

function isPlaceholderValue(value) {
  const lower = value.toLowerCase();
  if (lower.length < 8) return true;
  if (/^[x*._-]+$/i.test(lower)) return true;
  return PLACEHOLDER_TOKENS.some(token => lower.includes(token));
}

const KEY_BLOCK_RE = new RegExp(
  '-----BEGIN (?:(?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY|PGP PRIVATE KEY BLOCK)-----'
);

const API_KEY_PATTERNS = [
  { name: 'Google API key', regex: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { name: 'AWS access key ID', regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { name: 'GitHub token', regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b/g },
  { name: 'Stripe live secret key', regex: /\bsk_live_[0-9a-zA-Z]{24,}\b/g },
  { name: 'Slack token', regex: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g },
  { name: 'SendGrid API key', regex: /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\b/g },
  { name: 'Resend API key', regex: /\bre_[A-Za-z0-9_]{20,}\b/g },
];

const NON_LOCAL_DB_URL_RE = /postgres(?:ql)?:\/\/([^:\s/"'`]+):([^@\s/"'`]+)@([^:/\s/"'`]+)/gi;
const NON_LOCAL_REDIS_URL_RE = /rediss?:\/\/[^@\s/"'`]*:([^@\s/"'`]+)@([^:/\s/"'`]+)/gi;
const SECRET_ASSIGN_RE = /\b(JWT_SECRET|R2_SECRET_ACCESS_KEY|RESEND_API_KEY|CRON_SECRET|GEMINI_API_KEY|FIREBASE_PRIVATE_KEY|INTERNAL_WORKER_SECRET)\s*[:=]\s*['"`]([^'"`\n]{16,})['"`]/g;
const ENV_LOG_RE = /console\.(?:log|info|warn|error|debug)\s*\([^)]*process\.env\.(?:JWT_SECRET|DATABASE_URL|DIRECT_URL|REDIS_URL|R2_SECRET_ACCESS_KEY|R2_ACCESS_KEY_ID|RESEND_API_KEY|GEMINI_API_KEY|CRON_SECRET|FIREBASE_PRIVATE_KEY)\b/g;

function isLocalHost(host) {
  const clean = host.toLowerCase().replace(/^\[|\]$/g, '');
  return (
    clean === 'localhost' ||
    clean === '127.0.0.1' ||
    clean === '0.0.0.0' ||
    clean === 'postgres' ||
    clean === 'db' ||
    clean === 'redis' ||
    clean === 'host.docker.internal' ||
    clean.includes('placeholder') ||
    clean.includes('example') ||
    clean.startsWith('${') ||
    clean.startsWith('<')
  );
}

function listTrackedFiles() {
  const output = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT });
  return output
    .toString('utf8')
    .split('\0')
    .filter(Boolean);
}

function scanFile(relPath) {
  if (SKIP_SELF.has(relPath)) return [];
  const ext = path.extname(relPath).toLowerCase();
  if (SKIP_BINARY_EXTS.has(ext)) return [];

  const fullPath = path.join(ROOT, relPath);
  if (!fs.existsSync(fullPath)) return [];
  const stat = fs.statSync(fullPath);
  if (!stat.isFile() || stat.size > 2 * 1024 * 1024) return [];

  const buf = fs.readFileSync(fullPath);
  if (buf.includes(0)) return []; // skip binary

  const content = buf.toString('utf8');
  const lines = content.split(/\r?\n/);
  const findings = [];
  const isTestOrFixture =
    relPath.includes('/test/') ||
    relPath.endsWith('.test.ts') ||
    relPath.endsWith('.test.tsx') ||
    relPath.endsWith('.test.js') ||
    relPath.endsWith('.test.cjs') ||
    relPath.endsWith('.example') ||
    relPath.startsWith('docs/');

  lines.forEach((line, idx) => {
    const lineNum = idx + 1;

    if (KEY_BLOCK_RE.test(line)) {
      findings.push({ file: relPath, line: lineNum, reason: 'Private key block header detected' });
    }

    for (const pattern of API_KEY_PATTERNS) {
      pattern.regex.lastIndex = 0;
      let match;
      while ((match = pattern.regex.exec(line)) !== null) {
        if (!isPlaceholderValue(match[0]) && !isAllowedPublicClientKey(relPath, match[0])) {
          findings.push({ file: relPath, line: lineNum, reason: `${pattern.name} pattern detected` });
        }
      }
    }

    NON_LOCAL_DB_URL_RE.lastIndex = 0;
    let dbMatch;
    while ((dbMatch = NON_LOCAL_DB_URL_RE.exec(line)) !== null) {
      const [, user, pass, host] = dbMatch;
      if (!isLocalHost(host) && !isPlaceholderValue(pass) && !isPlaceholderValue(user)) {
        findings.push({ file: relPath, line: lineNum, reason: `Non-local database credential URL (${host})` });
      }
    }

    NON_LOCAL_REDIS_URL_RE.lastIndex = 0;
    let redisMatch;
    while ((redisMatch = NON_LOCAL_REDIS_URL_RE.exec(line)) !== null) {
      const [, pass, host] = redisMatch;
      if (!isLocalHost(host) && !isPlaceholderValue(pass)) {
        findings.push({ file: relPath, line: lineNum, reason: `Non-local Redis credential URL (${host})` });
      }
    }

    if (!isTestOrFixture) {
      SECRET_ASSIGN_RE.lastIndex = 0;
      let assignMatch;
      while ((assignMatch = SECRET_ASSIGN_RE.exec(line)) !== null) {
        const [, varName, val] = assignMatch;
        if (!isPlaceholderValue(val)) {
          findings.push({ file: relPath, line: lineNum, reason: `Hardcoded ${varName} literal detected` });
        }
      }
    }

    ENV_LOG_RE.lastIndex = 0;
    if (ENV_LOG_RE.test(line)) {
      findings.push({ file: relPath, line: lineNum, reason: 'Direct console logging of sensitive env variable' });
    }

    if (!relPath.startsWith('docs/')) {
      if (/[a-z0-9._%+-]+@smtp-brevo\.com/i.test(line)) {
        findings.push({ file: relPath, line: lineNum, reason: 'Hardcoded SMTP relay account identifier detected' });
      }
      if (
        relPath !== 'README.md' &&
        relPath !== '.env.example' &&
        /talora-course-management\.vercel\.app/i.test(line)
      ) {
        findings.push({ file: relPath, line: lineNum, reason: 'Hardcoded production Vercel host URL detected' });
      }
    }
  });

  return findings;
}

function main() {
  const files = listTrackedFiles();
  const allFindings = [];
  for (const file of files) {
    allFindings.push(...scanFile(file));
  }

  if (allFindings.length > 0) {
    console.error('Secret hygiene check failed:');
    for (const finding of allFindings) {
      console.error(`  - ${finding.file}:${finding.line} — ${finding.reason}`);
    }
    process.exit(1);
  }

  console.log(`Secret hygiene check passed across ${files.length} tracked files.`);
}

main();
