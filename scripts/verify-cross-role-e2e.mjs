#!/usr/bin/env node
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { PrismaClient } = require('@prisma/client');
const ExcelJS = require('exceljs');
const { assertSafeSeedTarget } = require('../packages/database/prisma/seed-safety.cjs');

assertSafeSeedTarget(process.env);

const BASE_URL = (process.env.E2E_BASE_URL || 'http://127.0.0.1:3105').replace(/\/$/, '');
const SEED_PASSWORD = process.env.TALORA_SEED_PASSWORD ?? ['Synthetic', 'Dev', '2026'].join('-');
const prisma = new PrismaClient();

function hashOtp(code) {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error('JWT_SECRET (>=32 chars) must be set for E2E verification.');
  }
  return crypto.createHmac('sha256', secret).update(code).digest('hex');
}

function extractCookieValue(setCookieHeaders, name) {
  for (const header of setCookieHeaders) {
    const match = header.match(new RegExp(`(?:^|,)\\s*${name}=([^;]+)`));
    if (match) return match[1];
  }
  return null;
}

class ActorClient {
  constructor(label, ip) {
    this.label = label;
    this.ip = ip;
    this.cookie = null;
  }

  async request(path, init = {}) {
    const headers = new Headers(init.headers);
    headers.set('x-forwarded-for', this.ip);
    if (this.cookie && !headers.has('cookie')) {
      headers.set('cookie', this.cookie);
    }
    const response = await fetch(`${BASE_URL}${path}`, {
      redirect: 'manual',
      ...init,
      headers,
    });
    const setCookies =
      typeof response.headers.getSetCookie === 'function'
        ? response.headers.getSetCookie()
        : response.headers.get('set-cookie')
          ? [response.headers.get('set-cookie')]
          : [];
    const tokenValue = extractCookieValue(setCookies, 'talora_token');
    if (tokenValue) {
      this.cookie = `talora_token=${tokenValue}`;
    }
    return response;
  }

  async json(path, init = {}) {
    const res = await this.request(path, init);
    const text = await res.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = { rawText: text };
    }
    return { status: res.status, headers: res.headers, body };
  }

  async login(email, password = SEED_PASSWORD) {
    const { status, body } = await this.json('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(status, 200, `${this.label} login failed (${status}): ${JSON.stringify(body)}`);
    assert.ok(this.cookie, `${this.label} login did not set talora_token session cookie`);
    return body;
  }
}

async function main() {
  console.log(`Running cross-role synthetic E2E suite against ${BASE_URL}...`);

  // Look up seeded synthetic offerings/groups/ids cleanly from disposable DB
  const synInstitution = await prisma.institution.findUnique({ where: { code: 'SYN-UNI' } });
  const forInstitution = await prisma.institution.findUnique({ where: { code: 'FOR-UNI' } });
  assert.ok(synInstitution && forInstitution, 'Synthetic seed institutions SYN-UNI and FOR-UNI must exist.');

  const primaryOffering = await prisma.courseOffering.findFirst({
    where: { unit: { code: 'CSC2101', institutionId: synInstitution.id } },
  });
  const secondaryOffering = await prisma.courseOffering.findFirst({
    where: { unit: { code: 'CSC2102', institutionId: synInstitution.id } },
  });
  assert.ok(primaryOffering && secondaryOffering, 'Primary and secondary seeded offerings must exist.');

  const [group1, closedGroup3] = await Promise.all([
    prisma.group.findUnique({
      where: { offeringId_sequenceNumber: { offeringId: primaryOffering.id, sequenceNumber: 1 } },
    }),
    prisma.group.findUnique({
      where: { offeringId_sequenceNumber: { offeringId: primaryOffering.id, sequenceNumber: 3 } },
    }),
  ]);
  assert.ok(group1 && closedGroup3, 'Seeded Group 1 and closed Group 3 must exist.');

  const [student7User, pendingJoinRequest, bscsProgram, bscsUnits] = await Promise.all([
    prisma.user.findUnique({ where: { email: 'student7@synthetic.example.test' } }),
    prisma.groupChangeRequest.findFirst({
      where: { groupId: closedGroup3.id, status: 'PENDING' },
    }),
    prisma.academicProgram.findFirst({
      where: { institutionId: synInstitution.id, code: 'BSCS' },
    }),
    prisma.courseUnit.findMany({
      where: { institutionId: synInstitution.id },
      orderBy: { code: 'asc' },
    }),
  ]);
  assert.ok(student7User && pendingJoinRequest && bscsProgram && bscsUnits.length >= 3);

  // ───────────────────────────────────────────────────────────────────────────
  // 1. Health check & unauthenticated public vs protected route behavior
  // ───────────────────────────────────────────────────────────────────────────
  const anon = new ActorClient('anon', '10.200.0.1');
  const health = await anon.json('/api/v1/health');
  assert.equal(health.status, 200, `Health endpoint returned ${health.status}: ${JSON.stringify(health.body)}`);

  for (const pubPath of ['/login', '/register', '/privacy', '/terms']) {
    const res = await anon.request(pubPath);
    assert.equal(res.status, 200, `Public route ${pubPath} returned ${res.status}`);
  }
  const privacyHtml = await (await anon.request('/privacy')).text();
  assert.match(privacyHtml, /Privacy Notice/);
  const termsHtml = await (await anon.request('/terms')).text();
  assert.match(termsHtml, /Terms and Conditions/);

  const unauthDash = await anon.request('/');
  assert.equal(unauthDash.status, 307);
  assert.match(unauthDash.headers.get('location') || '', /\/login$/);

  console.log('✓ Step 1: Health and public/protected routing verified');

  // ───────────────────────────────────────────────────────────────────────────
  // 2. Auth failure, IP rate limit, OTP expiry recovery & replay rejection
  // ───────────────────────────────────────────────────────────────────────────
  const rateLimitClient = new ActorClient('ratelimit', '10.200.0.99');
  for (let i = 0; i < 5; i += 1) {
    const attempt = await rateLimitClient.json('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'missing.synthetic@synthetic.example.test', password: 'wrong-password' }),
    });
    assert.equal(attempt.status, 401);
  }
  const throttled = await rateLimitClient.json('/api/v1/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'missing.synthetic@synthetic.example.test', password: 'wrong-password' }),
  });
  assert.equal(throttled.status, 429);

  // Pending synthetic user OTP lifecycle (expired -> resend degrades gracefully -> valid -> single-use replay rejected)
  const pendingEmail = 'otp.recovery.e2e@synthetic.example.test';
  const expiredOtp = '654321';
  const validOtp = '246810';
  const passwordHash = student7User.passwordHash;
  await prisma.user.deleteMany({ where: { email: pendingEmail } });
  const pendingUser = await prisma.user.create({
    data: {
      institutionId: synInstitution.id,
      email: pendingEmail,
      passwordHash,
      fullName: 'Synthetic OTP Recovery Student',
      studentNumber: '2500700095',
      registrationNumber: '25/U/00095',
      phoneNumber: '+256700000095',
      phoneVerifiedAt: new Date(),
      acceptedTerms: true,
      isEmailVerified: false,
      verificationToken: hashOtp(expiredOtp),
      verificationTokenExpires: new Date(Date.now() - 120_000),
      roles: { create: { role: 'STUDENT' } },
    },
  });

  const otpClient = new ActorClient('otp-student', '10.200.0.2');
  const blockedPendingLogin = await otpClient.json('/api/v1/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: pendingEmail, password: SEED_PASSWORD }),
  });
  assert.equal(blockedPendingLogin.status, 403);
  assert.equal(blockedPendingLogin.body.code, 'EMAIL_VERIFICATION_REQUIRED');

  const expiredVerify = await otpClient.json('/api/v1/auth/verify', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: pendingEmail, otp: expiredOtp }),
  });
  assert.equal(expiredVerify.status, 400);

  const resendAttempt = await otpClient.json('/api/v1/auth/resend-verification', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: pendingEmail }),
  });
  assert.equal(resendAttempt.status, 200);

  await prisma.user.update({
    where: { id: pendingUser.id },
    data: {
      verificationToken: hashOtp(validOtp),
      verificationTokenExpires: new Date(Date.now() + 10 * 60_000),
    },
  });

  const validVerify = await otpClient.json('/api/v1/auth/verify', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: pendingEmail, otp: validOtp }),
  });
  assert.equal(validVerify.status, 200);
  assert.ok(otpClient.cookie, 'Verified account should receive a session cookie');

  const replayVerify = await otpClient.json('/api/v1/auth/verify', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: pendingEmail, otp: validOtp }),
  });
  assert.equal(replayVerify.status, 400);

  console.log('✓ Step 2: Auth failure, rate limiting, and OTP expiry/replay recovery verified');

  // ───────────────────────────────────────────────────────────────────────────
  // 3. Personal-email limited access vs verified school-webmail access
  // ───────────────────────────────────────────────────────────────────────────
  const limited = new ActorClient('limited', '10.200.0.3');
  await limited.login('limited@personal.example.test');
  const limitedMe = await limited.json('/api/v1/me');
  assert.equal(limitedMe.status, 200);
  assert.equal(limitedMe.body.user.schoolEmailVerified, false);

  const limitedEnrollments = await limited.json('/api/v1/me/enrollments');
  assert.equal(limitedEnrollments.status, 200);
  assert.ok(limitedEnrollments.body.data.length >= 1);

  for (const restrictedPath of [
    `/api/v1/offerings/${primaryOffering.id}/groups`,
    `/api/v1/assignments?offeringId=${primaryOffering.id}`,
    `/api/v1/materials?offeringId=${primaryOffering.id}`,
    `/api/v1/issues?offeringId=${primaryOffering.id}`,
  ]) {
    const blocked = await limited.json(restrictedPath);
    assert.equal(blocked.status, 403, `Limited student should be blocked from ${restrictedPath}, got ${blocked.status}`);
  }

  console.log('✓ Step 3: Personal-email limited account boundaries verified');

  // ───────────────────────────────────────────────────────────────────────────
  // 4. Wrong-class rep and cross-institution isolation
  // ───────────────────────────────────────────────────────────────────────────
  const otherRep = new ActorClient('otherRep', '10.200.0.4');
  await otherRep.login('other.rep@synthetic.example.test');
  assert.equal((await otherRep.json(`/api/v1/offerings/${primaryOffering.id}/work-queue`)).status, 404);
  const otherRepExport = await otherRep.request(`/api/v1/offerings/${primaryOffering.id}/export`);
  assert.ok([403, 404].includes(otherRepExport.status));
  assert.equal((await otherRep.json('/api/v1/admin/academic-years')).status, 403);

  const foreignAdmin = new ActorClient('foreignAdmin', '10.200.0.5');
  await foreignAdmin.login('admin@foreign.example.test');
  assert.equal((await foreignAdmin.json(`/api/v1/offerings/${primaryOffering.id}/work-queue`)).status, 404);
  const foreignGroups = await foreignAdmin.json(`/api/v1/offerings/${primaryOffering.id}/groups`);
  assert.ok([403, 404].includes(foreignGroups.status));
  const foreignYears = await foreignAdmin.json('/api/v1/admin/academic-years');
  assert.equal(foreignYears.status, 200);
  assert.ok(foreignYears.body.data.every(y => y.institutionId === forInstitution.id));

  console.log('✓ Step 4: Cross-class and cross-institution isolation verified');

  // ───────────────────────────────────────────────────────────────────────────
  // 5. Enrollment lifecycle: deny -> reapplication requires approval -> withdraw -> reapply -> approve
  // ───────────────────────────────────────────────────────────────────────────
  const rep = new ActorClient('rep', '10.200.0.6');
  await rep.login('rep@synthetic.example.test');

  const student7 = new ActorClient('student7', '10.200.0.7');
  await student7.login('student7@synthetic.example.test');

  const apply1 = await student7.json('/api/v1/me/enrollments', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ offeringId: secondaryOffering.id }),
  });
  assert.equal(apply1.status, 202);
  assert.equal(apply1.body.data.status, 'PENDING');

  const deny = await rep.json(`/api/v1/offerings/${secondaryOffering.id}/enrollments/${student7User.id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'DENY', reason: 'Missing lab safety orientation.' }),
  });
  assert.equal(deny.status, 200);
  assert.equal(deny.body.status, 'DENIED');

  const reapply1 = await student7.json('/api/v1/me/enrollments', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ offeringId: secondaryOffering.id }),
  });
  assert.equal(reapply1.status, 202);
  assert.equal(reapply1.body.data.status, 'PENDING');

  const withdraw = await student7.json(`/api/v1/me/enrollments/${secondaryOffering.id}`, {
    method: 'DELETE',
  });
  assert.equal(withdraw.status, 200);
  assert.equal(withdraw.body.status, 'WITHDRAWN');

  const reapply2 = await student7.json('/api/v1/me/enrollments', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ offeringId: secondaryOffering.id }),
  });
  assert.equal(reapply2.status, 202);
  assert.equal(reapply2.body.data.status, 'PENDING');

  const approve = await rep.json(`/api/v1/offerings/${secondaryOffering.id}/enrollments/${student7User.id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'APPROVE', reason: 'Safety orientation verified.' }),
  });
  assert.equal(approve.status, 200);
  assert.equal(approve.body.status, 'ACTIVE');

  console.log('✓ Step 5: Enrollment deny/withdraw/reapplication-approval lifecycle verified');

  // ───────────────────────────────────────────────────────────────────────────
  // 6. Groups, leader-only contact privacy, request approval, concurrency & archiving
  // ───────────────────────────────────────────────────────────────────────────
  const contactOk = await student7.json(`/api/v1/groups/${closedGroup3.id}/contact`);
  assert.equal(contactOk.status, 200);
  assert.equal(contactOk.body.data.phoneNumber, '+256700000015');

  const leader = new ActorClient('leader', '10.200.0.8');
  await leader.login('leader@synthetic.example.test');
  const contactGrouped = await leader.json(`/api/v1/groups/${closedGroup3.id}/contact`);
  assert.equal(contactGrouped.status, 409);

  const activeGroupsList = await student7.json(`/api/v1/offerings/${primaryOffering.id}/groups`);
  assert.equal(activeGroupsList.status, 200);
  assert.equal(activeGroupsList.body.data.length, 3);
  assert.ok(activeGroupsList.body.data.every(g => g.status !== 'ARCHIVED' && g.phoneNumber === undefined));
  assert.ok(!JSON.stringify(activeGroupsList.body).includes('+2567'));

  const outsiderMembers = await student7.json(`/api/v1/groups/${group1.id}/members/list`);
  assert.ok([403, 404].includes(outsiderMembers.status));

  const approveReq = await rep.json(`/api/v1/group-change-requests/${pendingJoinRequest.id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ status: 'APPROVED' }),
  });
  assert.equal(approveReq.status, 200);
  const groupsAfterApprove = await student7.json(`/api/v1/offerings/${primaryOffering.id}/groups`);
  assert.equal(
    groupsAfterApprove.body.data.find(g => g.id === closedGroup3.id)?.isMember,
    true,
    'Approving student7 join request must add student7 to Group 3',
  );
  const dupApproveReq = await rep.json(`/api/v1/group-change-requests/${pendingJoinRequest.id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ status: 'APPROVED' }),
  });
  assert.equal(dupApproveReq.status, 409);

  const admin = new ActorClient('admin', '10.200.0.9');
  await admin.login('admin@synthetic.example.test');

  const student8 = new ActorClient('student8', '10.200.0.10');
  await student8.login('student8@synthetic.example.test');

  const student6 = new ActorClient('student6', '10.200.0.11');
  await student6.login('student6@synthetic.example.test');

  const [concurrentA, concurrentB] = await Promise.all([
    admin.json(`/api/v1/offerings/${primaryOffering.id}/groups`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ displayName: 'Synthetic Concurrent Admin Group', isOpen: true }),
    }),
    student8.json(`/api/v1/offerings/${primaryOffering.id}/groups`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ displayName: 'Synthetic Concurrent Student Group', isOpen: true }),
    }),
  ]);
  assert.equal(concurrentA.status, 201, JSON.stringify(concurrentA.body));
  assert.equal(concurrentB.status, 201, JSON.stringify(concurrentB.body));
  const seqs = [concurrentA.body.data.sequenceNumber, concurrentB.body.data.sequenceNumber].sort((a, b) => a - b);
  assert.deepEqual(seqs, [5, 6], 'Concurrent group creations must allocate distinct non-reused numbers 5 and 6');

  const groupToArchive = concurrentA.body.data.sequenceNumber === 6 ? concurrentA.body.data : concurrentB.body.data;
  const archiveRes = await rep.json(`/api/v1/groups/${groupToArchive.id}`, { method: 'DELETE' });
  assert.equal(archiveRes.status, 200);

  const afterArchiveList = await rep.json(`/api/v1/offerings/${primaryOffering.id}/groups`);
  assert.equal(afterArchiveList.status, 200);
  assert.ok(!afterArchiveList.body.data.some(g => g.id === groupToArchive.id), 'Archived group must disappear from active list');

  const afterArchiveGroup = await student6.json(`/api/v1/offerings/${primaryOffering.id}/groups`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ displayName: 'Synthetic Post-Archive Group', isOpen: false }),
  });
  assert.equal(afterArchiveGroup.status, 201, JSON.stringify(afterArchiveGroup.body));
  assert.equal(afterArchiveGroup.body.data.sequenceNumber, 7, 'Archived sequence 6 must never be reused');

  console.log('✓ Step 6: Group privacy, request approval, atomic concurrency, and archive non-reuse verified');

  // ───────────────────────────────────────────────────────────────────────────
  // 7. Rep work queue, flat CSV preview/dry-run/execute & formula-safe XLSX exports
  // ───────────────────────────────────────────────────────────────────────────
  const queueRes = await rep.json(`/api/v1/offerings/${primaryOffering.id}/work-queue`);
  assert.equal(queueRes.status, 200);
  assert.equal(queueRes.body.data.enrollment.status, 'ready');
  assert.equal(queueRes.body.data.groups.status, 'ready');
  assert.equal(queueRes.body.data.issues.status, 'ready');
  assert.equal(queueRes.body.data.partialFailure, false);
  assert.ok(Array.isArray(queueRes.body.data.items));

  const formulaPayloadName = '=HYPERLINK("https://evil.example","Click")';
  const syntheticCsv = [
    'Full Name,Student Number,Registration Number,Email,Group',
    `"${formulaPayloadName.replace(/"/g, '""')}",2500700097,25/U/00097,imported97@students.synthetic.example.test,`,
  ].join('\n');

  const previewForm = new FormData();
  previewForm.append('file', new Blob([syntheticCsv], { type: 'text/csv' }), 'roster.csv');
  previewForm.append('offeringId', primaryOffering.id);
  const previewRes = await rep.json('/api/v1/roster-import/preview', { method: 'POST', body: previewForm });
  assert.equal(previewRes.status, 200);
  assert.equal(previewRes.body.data.structureType, 'FLAT');

  const mappingJson = JSON.stringify({
    0: 'fullName',
    1: 'studentNumber',
    2: 'registrationNumber',
    3: 'email',
    4: 'groupName',
  });

  const dryRunForm = new FormData();
  dryRunForm.append('file', new Blob([syntheticCsv], { type: 'text/csv' }), 'roster.csv');
  dryRunForm.append('offeringId', primaryOffering.id);
  dryRunForm.append('importType', 'COURSE_ENROLLMENT');
  dryRunForm.append('structureType', 'FLAT');
  dryRunForm.append('dryRun', 'true');
  dryRunForm.append('mapping', mappingJson);
  const dryRunRes = await rep.json('/api/v1/roster-import/execute', { method: 'POST', body: dryRunForm });
  assert.equal(dryRunRes.status, 200);
  assert.equal(dryRunRes.body.data.enrolled, 1);
  assert.equal(dryRunRes.body.data.errors, 0);
  assert.equal(await prisma.user.findFirst({ where: { studentNumber: '2500700097' } }), null);

  const execForm = new FormData();
  execForm.append('file', new Blob([syntheticCsv], { type: 'text/csv' }), 'roster.csv');
  execForm.append('offeringId', primaryOffering.id);
  execForm.append('importType', 'COURSE_ENROLLMENT');
  execForm.append('structureType', 'FLAT');
  execForm.append('dryRun', 'false');
  execForm.append('mapping', mappingJson);
  const execRes = await rep.json('/api/v1/roster-import/execute', { method: 'POST', body: execForm });
  assert.equal(execRes.status, 200);
  assert.equal(execRes.body.data.enrolled, 1);

  const rosterExportRes = await rep.request(`/api/v1/offerings/${primaryOffering.id}/export`);
  assert.equal(rosterExportRes.status, 200);
  assert.equal(rosterExportRes.headers.get('cache-control'), 'no-store');
  assert.equal(rosterExportRes.headers.get('x-content-type-options'), 'nosniff');
  const exportBuf = Buffer.from(await rosterExportRes.arrayBuffer());
  assert.equal(exportBuf.slice(0, 2).toString('utf8'), 'PK');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(exportBuf);
  const ws = wb.worksheets[0];
  let foundSanitizedFormula = false;
  ws.eachRow((row) => {
    const val = String(row.getCell(1).value ?? '');
    if (val === `'${formulaPayloadName}`) foundSanitizedFormula = true;
  });
  assert.ok(foundSanitizedFormula, 'Formula prefix must be neutralized with leading apostrophe in XLSX export');

  const groupExportRes = await rep.request(`/api/v1/offerings/${primaryOffering.id}/groups/export`);
  assert.equal(groupExportRes.status, 200);
  assert.equal(groupExportRes.headers.get('cache-control'), 'no-store');
  assert.equal(groupExportRes.headers.get('x-content-type-options'), 'nosniff');

  console.log('✓ Step 7: Rep work queue, flat CSV preview/dry-run/execute, and formula-safe XLSX exports verified');

  // ───────────────────────────────────────────────────────────────────────────
  // 8. Coursework submission, issue resolution & forward academic-year generation
  // ───────────────────────────────────────────────────────────────────────────
  const createdAssignment = await rep.json('/api/v1/assignments', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      offeringId: primaryOffering.id,
      title: 'Synthetic E2E Lab Report',
      description: 'Verify group submission lifecycle end to end.',
      type: 'HOMEWORK',
      dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    }),
  });
  assert.equal(createdAssignment.status, 201);

  const submitted = await leader.json(`/api/v1/assignments/${createdAssignment.body.data.id}/submissions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ fileUrl: 'https://storage.synthetic.example.test/submissions/group-1-e2e.pdf' }),
  });
  assert.equal(submitted.status, 201);

  const createdIssue = await student7.json('/api/v1/issues', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      offeringId: primaryOffering.id,
      category: 'ACADEMIC',
      title: 'Synthetic E2E Clarification Request',
      description: 'Confirm submission naming convention.',
    }),
  });
  assert.equal(createdIssue.status, 201);

  const resolvedIssue = await rep.json(`/api/v1/issues/${createdIssue.body.data.id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      status: 'RESOLVED',
      resolutionNotes: 'Use group number prefix on submitted PDFs.',
    }),
  });
  assert.equal(resolvedIssue.status, 200);
  assert.equal(resolvedIssue.body.data.status, 'RESOLVED');

  const priorOfferingCount2026 = await prisma.courseOffering.count({
    where: { term: { academicYear: { institutionId: synInstitution.id, startYear: 2026 } } },
  });

  const initialPreview2027 = await admin.json('/api/v1/admin/academic-years?previewYear=2027&semester=1&semester=2');
  assert.equal(initialPreview2027.status, 200);
  assert.ok(
    initialPreview2027.body.data.warnings.some(w => w.includes('Year 3')),
    'Preview should warn when Year 3 curriculum entries are not yet planned',
  );

  const unit3101 = await admin.json('/api/v1/admin/course-units', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code: 'CSC3101', title: 'Synthetic Operating Systems' }),
  });
  assert.equal(unit3101.status, 201);

  const unitMap = new Map(bscsUnits.map(u => [u.code, u.id]));
  unitMap.set('CSC3101', unit3101.body.data.id);

  const updatedPlan = await admin.json('/api/v1/admin/curriculum-plans', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      programId: bscsProgram.id,
      name: 'BSCS Standard Recurring Plan v2',
      entries: [
        { courseUnitId: unitMap.get('CSC1101'), studyYear: 1, semesterNumber: 1, minGroupSize: 4, maxGroupSize: 6 },
        { courseUnitId: unitMap.get('CSC2101'), studyYear: 2, semesterNumber: 1, minGroupSize: 3, maxGroupSize: 6 },
        { courseUnitId: unitMap.get('CSC2102'), studyYear: 2, semesterNumber: 1, minGroupSize: 3, maxGroupSize: 6 },
        { courseUnitId: unitMap.get('CSC3101'), studyYear: 3, semesterNumber: 1, minGroupSize: 3, maxGroupSize: 6 },
      ],
    }),
  });
  assert.equal(updatedPlan.status, 201);

  const cleanPreview2027 = await admin.json('/api/v1/admin/academic-years?previewYear=2027&semester=1&semester=2');
  assert.equal(cleanPreview2027.status, 200);
  assert.deepEqual(cleanPreview2027.body.data.warnings, []);
  assert.deepEqual(cleanPreview2027.body.data.conflicts, []);

  const createdYear2027 = await admin.json('/api/v1/admin/academic-years', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      name: '2027/2028',
      startYear: 2027,
      endYear: 2028,
      startDate: '2027-08-01T00:00:00.000Z',
      endDate: '2028-07-31T23:59:59.000Z',
      isCurrent: false,
      terms: [
        { semesterNumber: 1, name: 'Semester 1 2027/2028', startDate: '2027-08-01T00:00:00.000Z', endDate: '2027-12-20T23:59:59.000Z' },
        { semesterNumber: 2, name: 'Semester 2 2027/2028', startDate: '2028-01-10T00:00:00.000Z', endDate: '2028-07-15T23:59:59.000Z' },
      ],
    }),
  });
  assert.equal(createdYear2027.status, 201);
  assert.equal(createdYear2027.body.generation.academicYearName, '2027/2028');
  assert.ok(createdYear2027.body.generation.created >= 4);
  const genRecord = await prisma.academicYearGeneration.findUnique({
    where: { id: createdYear2027.body.generation.generationId },
  });
  assert.equal(genRecord?.status, 'COMPLETED');

  const afterOfferingCount2026 = await prisma.courseOffering.count({
    where: { term: { academicYear: { institutionId: synInstitution.id, startYear: 2026 } } },
  });
  assert.equal(afterOfferingCount2026, priorOfferingCount2026, 'Creating future year must preserve historical offerings unchanged');

  const offeringsCount2027 = await prisma.courseOffering.count({
    where: { term: { academicYear: { institutionId: synInstitution.id, startYear: 2027 } } },
  });
  assert.ok(offeringsCount2027 >= 4, `Expected >=4 generated 2027/2028 offerings, got ${offeringsCount2027}`);

  console.log('✓ Step 8: Coursework submission, issue resolution, and future academic-year generation verified');

  // ───────────────────────────────────────────────────────────────────────────
  // 9. Authenticated SSR page sweep across roles
  // ───────────────────────────────────────────────────────────────────────────
  const ssrChecks = [
    { client: rep, paths: ['/', '/class-rep', `/class-rep?offering=${primaryOffering.id}`, `/roster?from=queue&offering=${primaryOffering.id}`, '/courses', `/courses/${primaryOffering.id}`, `/assignments?offering=${primaryOffering.id}`, '/enroll', '/groups', '/groups/mine', '/groups/requests', '/roster', '/roster/import', '/imports', '/assignments', '/issues', '/materials', '/announcements', '/timetable', '/notifications', '/profile', '/offerings/new', '/curriculum-suggestions'] },
    { client: leader, paths: ['/', '/enroll', '/groups', '/groups/mine', '/assignments', '/issues', '/materials', '/timetable', '/notifications', '/profile'] },
    { client: admin, paths: ['/', '/admin', '/admin/academic-planning', '/admin/enrollment', '/admin/identifier-claims', '/admin/institutions', '/admin/users'] },
    { client: limited, paths: ['/', '/courses', `/courses/${primaryOffering.id}`, `/courses/${secondaryOffering.id}`, '/enroll', '/groups', '/notifications', '/profile'] },
  ];

  const badMarkers = ['__next_error__', 'Application error', 'Dashboard unavailable', 'Could not load this page'];
  for (const { client, paths } of ssrChecks) {
    for (const pagePath of paths) {
      const res = await client.request(pagePath);
      assert.equal(res.status, 200, `${client.label} SSR ${pagePath} returned ${res.status}`);
      const html = await res.text();
      for (const marker of badMarkers) {
        assert.equal(html.includes(marker), false, `${client.label} SSR ${pagePath} rendered error marker "${marker}"`);
      }
      if (client === rep && pagePath === '/') {
        assert.ok(html.includes('href="/class-rep"'), 'Representative Home must link to class tools');
        assert.ok(!html.includes('id="work-queue-title"'), 'Representative Home stays personal');
      }
      if (client === rep && pagePath.startsWith('/class-rep')) {
        assert.ok(html.includes('id="work-queue-title"'), 'Class tools must show the selected offering queue');
      }
      if (client === admin && pagePath === '/admin') {
        assert.ok(html.includes('aria-label="Institution management"'), 'Admin tools must show institution workflows');
      }
      if (client === limited && pagePath === '/') {
        assert.ok(html.includes('Verify your account'), 'Limited student Home must show the verification prompt');
        assert.ok(html.includes('Synthetic Data Structures'), 'Limited student Home must show their own enrollment');
      }
      if (client === limited && pagePath === `/courses/${primaryOffering.id}`) {
        assert.ok(html.includes('Verify your account to open this course'));
        assert.ok(html.includes(`/profile?course=${primaryOffering.id}#school-webmail`));
      }
      if (client === limited && pagePath === `/courses/${secondaryOffering.id}`) {
        assert.ok(html.includes('Enrollment pending approval'));
      }
      if (client === limited && (pagePath === '/' || pagePath.startsWith('/courses'))) {
        assert.ok(!html.includes('Synthetic Assignment 1: Complexity Analysis'), 'Limited student must not receive private coursework');
        assert.ok(!html.includes('aria-label="Course sections"'), 'Limited student must not receive private course sections');
      }
      if (client === limited && pagePath === '/groups') {
        assert.equal(html.includes('Verify school webmail to access course groups'), true, 'Limited student groups view must explain restriction');
        assert.equal(html.includes('Auto-assign me'), false, 'Limited student groups view must not show active group controls');
      }
    }
  }

  console.log('✓ Step 9: Authenticated SSR sweep across rep, leader, admin, and limited roles verified');
  console.log('ALL CROSS-ROLE SYNTHETIC E2E SCENARIOS PASSED.');
}

main()
  .catch((error) => {
    console.error('Cross-role E2E verification failed:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
