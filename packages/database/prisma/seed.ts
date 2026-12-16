import {
  AcademicGenerationStatus,
  EnrollmentStatus,
  GroupStatus,
  IssueStatus,
  NotificationDeliveryStatus,
  PrismaClient,
  RoleType,
} from '@prisma/client';
import bcrypt from 'bcryptjs';
import { assertSafeSeedTarget } from './seed-safety.cjs';

assertSafeSeedTarget(process.env);

const prisma = new PrismaClient();

function creationKeyFor(courseUnitId: string, termId: string, classId: string): string {
  return `v1:${JSON.stringify([courseUnitId, termId, classId])}`;
}

async function resetDisposableDatabase() {
  await prisma.auditLog.deleteMany({});
  await prisma.rateLimitBucket.deleteMany({});
  await prisma.exportJob.deleteMany({});
  await prisma.importJob.deleteMany({});
  await prisma.passwordResetRequest.deleteMany({});
  await prisma.pendingEmailChange.deleteMany({});
  await prisma.mobileSession.deleteMany({});
  await prisma.identifierClaim.deleteMany({});
  await prisma.notification.deleteMany({});
  await prisma.courseMaterial.deleteMany({});
  await prisma.submission.deleteMany({});
  await prisma.assignment.deleteMany({});
  await prisma.announcement.deleteMany({});
  await prisma.issue.deleteMany({});
  await prisma.timetableEvent.deleteMany({});
  await prisma.groupChangeRequest.deleteMany({});
  await prisma.groupPlaceholder.deleteMany({});
  await prisma.groupMembership.deleteMany({});
  await prisma.group.deleteMany({});
  await prisma.enrollmentEvent.deleteMany({});
  await prisma.enrollment.deleteMany({});
  await prisma.userRole.deleteMany({});
  await prisma.classRepInvite.deleteMany({});
  await prisma.curriculumSuggestion.deleteMany({});
  await prisma.courseOffering.deleteMany({});
  await prisma.academicYearGeneration.deleteMany({});
  await prisma.curriculumPlanEntry.deleteMany({});
  await prisma.curriculumPlanVersion.deleteMany({});
  await prisma.curriculumPlan.deleteMany({});
  await prisma.classCohort.deleteMany({});
  await prisma.cohort.deleteMany({});
  await prisma.academicProgram.deleteMany({});
  await prisma.academicTerm.deleteMany({});
  await prisma.academicYear.deleteMany({});
  await prisma.courseUnit.deleteMany({});
  await prisma.user.deleteMany({});
  await prisma.institution.deleteMany({});
}

async function main() {
  const now = new Date();
  console.log('Resetting disposable synthetic database...');
  await resetDisposableDatabase();

  console.log('Seeding synthetic development records...');
  const rawSeedPassword = process.env.TALORA_SEED_PASSWORD ?? ['Synthetic', 'Dev', '2026'].join('-');
  const passwordHash = await bcrypt.hash(rawSeedPassword, 10);

  // 1. Primary and foreign synthetic institutions for isolation testing
  const institution = await prisma.institution.create({
    data: {
      name: 'Synthetic State University',
      code: 'SYN-UNI',
      schoolEmailDomains: ['students.synthetic.example.test'],
      enrollmentRequiresApproval: false,
    },
  });

  const foreignInstitution = await prisma.institution.create({
    data: {
      name: 'Foreign Example Institute',
      code: 'FOR-UNI',
      schoolEmailDomains: ['students.foreign.example.test'],
      enrollmentRequiresApproval: true,
    },
  });

  // 2. Academic program, cohorts, year, terms, classes, and curriculum plan
  const program = await prisma.academicProgram.create({
    data: {
      institutionId: institution.id,
      code: 'BSCS',
      name: 'Bachelor of Science in Computer Science (Synthetic)',
      durationYears: 4,
      acceptsNewIntake: true,
      isActive: true,
    },
  });

  const cohort2025 = await prisma.cohort.create({
    data: {
      programId: program.id,
      name: 'BSCS 2025 intake',
      intakeYear: 2025,
      durationYears: 4,
      isActive: true,
    },
  });

  const cohort2026 = await prisma.cohort.create({
    data: {
      programId: program.id,
      name: 'BSCS 2026 intake',
      intakeYear: 2026,
      durationYears: 4,
      isActive: true,
    },
  });

  const academicYear = await prisma.academicYear.create({
    data: {
      institutionId: institution.id,
      name: '2026/2027',
      startYear: 2026,
      endYear: 2027,
      startDate: new Date('2026-08-01T00:00:00.000Z'),
      endDate: new Date('2027-07-31T23:59:59.000Z'),
      isCurrent: true,
    },
  });

  const semester1 = await prisma.academicTerm.create({
    data: {
      institutionId: institution.id,
      academicYearId: academicYear.id,
      semesterNumber: 1,
      name: 'Semester 1 2026/2027',
      startDate: new Date('2026-08-01T00:00:00.000Z'),
      endDate: new Date('2026-12-20T23:59:59.000Z'),
      isCurrent: true,
    },
  });

  await prisma.academicTerm.create({
    data: {
      institutionId: institution.id,
      academicYearId: academicYear.id,
      semesterNumber: 2,
      name: 'Semester 2 2026/2027',
      startDate: new Date('2027-01-10T00:00:00.000Z'),
      endDate: new Date('2027-07-15T23:59:59.000Z'),
      isCurrent: false,
    },
  });

  const classYear2 = await prisma.classCohort.create({
    data: {
      name: 'BSCS Year 2 (2025 intake)',
      year: 2025,
      institutionId: institution.id,
      cohortId: cohort2025.id,
      academicYearId: academicYear.id,
      studyYear: 2,
    },
  });

  const classYear1 = await prisma.classCohort.create({
    data: {
      name: 'BSCS Year 1 (2026 intake)',
      year: 2026,
      institutionId: institution.id,
      cohortId: cohort2026.id,
      academicYearId: academicYear.id,
      studyYear: 1,
    },
  });

  const foreignYear = await prisma.academicYear.create({
    data: {
      institutionId: foreignInstitution.id,
      name: '2026/2027',
      startYear: 2026,
      endYear: 2027,
      startDate: new Date('2026-08-01T00:00:00.000Z'),
      endDate: new Date('2027-07-31T23:59:59.000Z'),
      isCurrent: true,
    },
  });

  const foreignTerm = await prisma.academicTerm.create({
    data: {
      institutionId: foreignInstitution.id,
      academicYearId: foreignYear.id,
      semesterNumber: 1,
      name: 'Semester 1 2026/2027',
      startDate: new Date('2026-08-01T00:00:00.000Z'),
      endDate: new Date('2026-12-20T23:59:59.000Z'),
      isCurrent: true,
    },
  });

  const foreignClass = await prisma.classCohort.create({
    data: {
      name: 'Foreign Cohort Year 1',
      year: 2026,
      institutionId: foreignInstitution.id,
      academicYearId: foreignYear.id,
      studyYear: 1,
    },
  });

  // 3. Synthetic course units & curriculum plan version
  const units = await Promise.all([
    prisma.courseUnit.create({
      data: {
        institutionId: institution.id,
        code: 'CSC2101',
        title: 'Synthetic Data Structures & Algorithms',
        lecturerName: 'Dr. Synthetic Lecturer A',
        lecturerEmail: 'lecturer.a@synthetic.example.test',
        lecturerPhone: '+256700000101',
      },
    }),
    prisma.courseUnit.create({
      data: {
        institutionId: institution.id,
        code: 'CSC2102',
        title: 'Synthetic Software Engineering',
        lecturerName: 'Dr. Synthetic Lecturer B',
        lecturerEmail: 'lecturer.b@synthetic.example.test',
        lecturerPhone: '+256700000102',
      },
    }),
    prisma.courseUnit.create({
      data: {
        institutionId: institution.id,
        code: 'CSC1101',
        title: 'Synthetic Foundations of Computing',
        lecturerName: 'Dr. Synthetic Lecturer C',
        lecturerEmail: 'lecturer.c@synthetic.example.test',
        lecturerPhone: '+256700000103',
      },
    }),
  ]);

  const foreignUnit = await prisma.courseUnit.create({
    data: {
      institutionId: foreignInstitution.id,
      code: 'FOR1101',
      title: 'Foreign Institution Course Unit',
    },
  });

  // 4. Synthetic users covering Admin, Rep, Other-Class Rep, Group Leader, Students, Limited Student, Foreign Admin
  const adminUser = await prisma.user.create({
    data: {
      institutionId: institution.id,
      email: 'admin@synthetic.example.test',
      passwordHash,
      fullName: 'Synthetic Institution Admin',
      phoneNumber: '+256700000010',
      acceptedTerms: true,
      isEmailVerified: true,
      phoneVerifiedAt: now,
      schoolEmail: 'admin@students.synthetic.example.test',
      schoolEmailVerifiedAt: now,
      roles: {
        create: [{ role: RoleType.PLATFORM_ADMIN }],
      },
    },
  });

  const plan = await prisma.curriculumPlan.create({
    data: {
      institutionId: institution.id,
      programId: program.id,
      name: 'BSCS Standard Recurring Plan',
    },
  });

  const planVersion = await prisma.curriculumPlanVersion.create({
    data: {
      planId: plan.id,
      version: 1,
      effectiveFromYear: 2026,
      createdById: adminUser.id,
    },
  });

  const planEntryY2A = await prisma.curriculumPlanEntry.create({
    data: {
      planVersionId: planVersion.id,
      courseUnitId: units[0].id,
      studyYear: 2,
      semesterNumber: 1,
      minGroupSize: 3,
      maxGroupSize: 6,
      enrollmentRequiresApproval: false,
    },
  });

  const planEntryY2B = await prisma.curriculumPlanEntry.create({
    data: {
      planVersionId: planVersion.id,
      courseUnitId: units[1].id,
      studyYear: 2,
      semesterNumber: 1,
      minGroupSize: 3,
      maxGroupSize: 6,
      enrollmentRequiresApproval: true,
    },
  });

  const planEntryY1 = await prisma.curriculumPlanEntry.create({
    data: {
      planVersionId: planVersion.id,
      courseUnitId: units[2].id,
      studyYear: 1,
      semesterNumber: 1,
      minGroupSize: 4,
      maxGroupSize: 6,
      enrollmentRequiresApproval: false,
    },
  });

  const generation = await prisma.academicYearGeneration.create({
    data: {
      academicYearId: academicYear.id,
      status: AcademicGenerationStatus.COMPLETED,
      actorId: adminUser.id,
      planVersions: { [program.id]: planVersion.id },
      result: { summary: { classes: 2, offerings: 3, created: 3, alreadyExisting: 0, conflicts: 0 } },
      completedAt: now,
    },
  });

  const primaryOffering = await prisma.courseOffering.create({
    data: {
      unitId: units[0].id,
      termId: semester1.id,
      classId: classYear2.id,
      minGroupSize: 3,
      maxGroupSize: 6,
      enrollmentRequiresApproval: false,
      sourcePlanVersionId: planVersion.id,
      sourcePlanEntryId: planEntryY2A.id,
      generationId: generation.id,
      studyYear: 2,
      generationKey: `${academicYear.id}:${cohort2025.id}:${units[0].id}:${semester1.id}`,
      creationKey: creationKeyFor(units[0].id, semester1.id, classYear2.id),
      nextGroupSequence: 5,
    },
  });

  const secondaryOffering = await prisma.courseOffering.create({
    data: {
      unitId: units[1].id,
      termId: semester1.id,
      classId: classYear2.id,
      minGroupSize: 3,
      maxGroupSize: 6,
      enrollmentRequiresApproval: true,
      sourcePlanVersionId: planVersion.id,
      sourcePlanEntryId: planEntryY2B.id,
      generationId: generation.id,
      studyYear: 2,
      generationKey: `${academicYear.id}:${cohort2025.id}:${units[1].id}:${semester1.id}`,
      creationKey: creationKeyFor(units[1].id, semester1.id, classYear2.id),
    },
  });

  await prisma.courseOffering.create({
    data: {
      unitId: units[2].id,
      termId: semester1.id,
      classId: classYear1.id,
      minGroupSize: 4,
      maxGroupSize: 6,
      enrollmentRequiresApproval: false,
      sourcePlanVersionId: planVersion.id,
      sourcePlanEntryId: planEntryY1.id,
      generationId: generation.id,
      studyYear: 1,
      generationKey: `${academicYear.id}:${cohort2026.id}:${units[2].id}:${semester1.id}`,
      creationKey: creationKeyFor(units[2].id, semester1.id, classYear1.id),
    },
  });

  await prisma.courseOffering.create({
    data: {
      unitId: foreignUnit.id,
      termId: foreignTerm.id,
      classId: foreignClass.id,
      minGroupSize: 4,
      maxGroupSize: 6,
      creationKey: creationKeyFor(foreignUnit.id, foreignTerm.id, foreignClass.id),
    },
  });

  const repUser = await prisma.user.create({
    data: {
      institutionId: institution.id,
      email: 'rep@synthetic.example.test',
      passwordHash,
      fullName: 'Synthetic Class Representative',
      studentNumber: '2500700001',
      registrationNumber: '25/U/00001',
      phoneNumber: '+256700000001',
      acceptedTerms: true,
      isEmailVerified: true,
      phoneVerifiedAt: now,
      schoolEmail: 'rep@students.synthetic.example.test',
      schoolEmailVerifiedAt: now,
      roles: {
        create: [
          { role: RoleType.CLASS_REPRESENTATIVE, classId: classYear2.id },
          { role: RoleType.STUDENT },
        ],
      },
      enrollments: {
        create: [
          { offeringId: primaryOffering.id, status: EnrollmentStatus.ACTIVE },
          { offeringId: secondaryOffering.id, status: EnrollmentStatus.ACTIVE },
        ],
      },
    },
  });

  await prisma.user.create({
    data: {
      institutionId: institution.id,
      email: 'other.rep@synthetic.example.test',
      passwordHash,
      fullName: 'Synthetic Year 1 Representative',
      studentNumber: '2600700001',
      registrationNumber: '26/U/00001',
      phoneNumber: '+256700000099',
      acceptedTerms: true,
      isEmailVerified: true,
      phoneVerifiedAt: now,
      schoolEmail: 'other.rep@students.synthetic.example.test',
      schoolEmailVerifiedAt: now,
      roles: {
        create: [
          { role: RoleType.CLASS_REPRESENTATIVE, classId: classYear1.id },
          { role: RoleType.STUDENT },
        ],
      },
    },
  });

  await prisma.user.create({
    data: {
      institutionId: foreignInstitution.id,
      email: 'admin@foreign.example.test',
      passwordHash,
      fullName: 'Foreign Institution Admin',
      phoneNumber: '+256700000098',
      acceptedTerms: true,
      isEmailVerified: true,
      phoneVerifiedAt: now,
      roles: {
        create: [{ role: RoleType.PLATFORM_ADMIN }],
      },
    },
  });

  const leaderUser = await prisma.user.create({
    data: {
      institutionId: institution.id,
      email: 'leader@synthetic.example.test',
      passwordHash,
      fullName: 'Synthetic Group Leader',
      studentNumber: '2500700002',
      registrationNumber: '25/U/00002',
      phoneNumber: '+256700000002',
      acceptedTerms: true,
      isEmailVerified: true,
      phoneVerifiedAt: now,
      schoolEmail: 'leader@students.synthetic.example.test',
      schoolEmailVerifiedAt: now,
      roles: {
        create: [
          { role: RoleType.STUDENT },
          { role: RoleType.GROUP_LEADER, classId: classYear2.id },
        ],
      },
      enrollments: {
        create: [
          { offeringId: primaryOffering.id, status: EnrollmentStatus.ACTIVE },
          { offeringId: secondaryOffering.id, status: EnrollmentStatus.ACTIVE },
        ],
      },
    },
  });

  const students = [];
  for (let i = 1; i <= 8; i++) {
    const num = String(10 + i);
    const s = await prisma.user.create({
      data: {
        institutionId: institution.id,
        email: `student${i}@synthetic.example.test`,
        passwordHash,
        fullName: `Synthetic Student ${i}`,
        studentNumber: `25007000${num}`,
        registrationNumber: `25/U/000${num}`,
        phoneNumber: `+2567000000${num}`,
        acceptedTerms: true,
        isEmailVerified: true,
        phoneVerifiedAt: now,
        schoolEmail: `student${i}@students.synthetic.example.test`,
        schoolEmailVerifiedAt: now,
        roles: { create: { role: RoleType.STUDENT } },
        enrollments: {
          create: [{ offeringId: primaryOffering.id, status: EnrollmentStatus.ACTIVE }],
        },
      },
    });
    students.push(s);
  }

  // Personal-email student with limited access (no verified school webmail)
  await prisma.user.create({
    data: {
      institutionId: institution.id,
      email: 'limited@personal.example.test',
      passwordHash,
      fullName: 'Synthetic Limited-Access Student',
      studentNumber: '2500700090',
      registrationNumber: '25/U/00090',
      phoneNumber: '+256700000090',
      acceptedTerms: true,
      isEmailVerified: true,
      phoneVerifiedAt: now,
      schoolEmail: null,
      schoolEmailVerifiedAt: null,
      roles: { create: { role: RoleType.STUDENT } },
      enrollments: {
        create: [
          { offeringId: primaryOffering.id, status: EnrollmentStatus.ACTIVE },
          { offeringId: secondaryOffering.id, status: EnrollmentStatus.PENDING },
        ],
      },
    },
  });

  // 5. Offering-scoped groups with non-reused sequence numbers
  const group1 = await prisma.group.create({
    data: {
      offeringId: primaryOffering.id,
      sequenceNumber: 1,
      name: 'Group 1',
      leaderId: leaderUser.id,
      status: GroupStatus.COMPLETE,
      isOpen: true,
      memberships: {
        create: [
          { studentId: leaderUser.id, activeOfferingId: primaryOffering.id },
          { studentId: repUser.id, activeOfferingId: primaryOffering.id },
          { studentId: students[0].id, activeOfferingId: primaryOffering.id },
          { studentId: students[1].id, activeOfferingId: primaryOffering.id },
        ],
      },
    },
  });

  await prisma.group.create({
    data: {
      offeringId: primaryOffering.id,
      sequenceNumber: 2,
      name: 'Group 2',
      leaderId: students[2].id,
      status: GroupStatus.FORMING,
      isOpen: true,
      memberships: {
        create: [
          { studentId: students[2].id, activeOfferingId: primaryOffering.id },
          { studentId: students[3].id, activeOfferingId: primaryOffering.id },
        ],
      },
    },
  });

  const closedGroup3 = await prisma.group.create({
    data: {
      offeringId: primaryOffering.id,
      sequenceNumber: 3,
      name: 'Group 3',
      leaderId: students[4].id,
      status: GroupStatus.FORMING,
      isOpen: false,
      memberships: {
        create: [
          { studentId: students[4].id, activeOfferingId: primaryOffering.id },
        ],
      },
    },
  });

  // Group 4 is archived while Group 5+ stays next non-reused sequence
  await prisma.group.create({
    data: {
      offeringId: primaryOffering.id,
      sequenceNumber: 4,
      name: 'Group 4 (Archived)',
      leaderId: students[5].id,
      status: GroupStatus.ARCHIVED,
      isOpen: false,
      isLocked: true,
    },
  });

  // Pending join request from ungrouped student[6] into closed Group 3
  await prisma.groupChangeRequest.create({
    data: {
      groupId: closedGroup3.id,
      studentId: students[6].id,
      reason: 'Synthetic study group join request.',
      status: 'PENDING',
    },
  });

  // 6. Coursework, submissions, announcements, issues, notifications, timetable
  const assignment1 = await prisma.assignment.create({
    data: {
      offeringId: primaryOffering.id,
      title: 'Synthetic Assignment 1: Complexity Analysis',
      description: 'Submit an algorithm runtime write-up as PDF or Markdown.',
      type: 'HOMEWORK',
      dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    },
  });

  await prisma.submission.create({
    data: {
      assignmentId: assignment1.id,
      groupId: group1.id,
      studentId: leaderUser.id,
      fileUrl: 'https://storage.synthetic.example.test/submissions/group-1-a1.pdf',
    },
  });

  await prisma.announcement.create({
    data: {
      offeringId: primaryOffering.id,
      authorId: repUser.id,
      title: 'Synthetic Onboarding Announcement',
      content: 'Form study groups inside this offering before the weekly deadline.',
      tag: 'IMPORTANT',
    },
  });

  await prisma.issue.create({
    data: {
      studentId: students[6].id,
      offeringId: primaryOffering.id,
      title: 'Synthetic Lab Workstation Issue',
      description: 'Two terminals in Lab 2 need updated Compiler tools.',
      status: IssueStatus.OPEN,
      category: 'FACILITY',
    },
  });

  await prisma.issue.create({
    data: {
      studentId: students[4].id,
      offeringId: primaryOffering.id,
      title: 'Synthetic Assignment Rubric Question',
      description: 'Clarify formatting instructions for part B.',
      status: IssueStatus.TRIAGED,
      category: 'ACADEMIC',
    },
  });

  await prisma.notification.createMany({
    data: [
      {
        userId: repUser.id,
        title: 'Synthetic enrollment review needed',
        message: 'One enrollment request is waiting in CSC2102.',
        deliveryStatus: NotificationDeliveryStatus.DELIVERED,
      },
      {
        userId: students[6].id,
        title: 'Group join request queued',
        message: 'Your request for Group 3 is pending review.',
        deliveryStatus: NotificationDeliveryStatus.DELIVERED,
      },
    ],
  });

  await prisma.timetableEvent.createMany({
    data: [
      {
        dayOfWeek: 1,
        startTime: '09:00',
        endTime: '11:00',
        title: 'CSC2101 Synthetic Structures Lecture',
        location: 'Block A Room 101',
        offeringId: primaryOffering.id,
      },
      {
        dayOfWeek: 3,
        startTime: '14:00',
        endTime: '16:00',
        title: 'CSC2102 Synthetic Software Lab',
        location: 'Computing Lab 2',
        offeringId: secondaryOffering.id,
      },
    ],
  });

  console.log('Synthetic database seed finished cleanly.');
}

main()
  .catch(error => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
