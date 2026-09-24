-- A representative old installation: the initial tables exist, but an
-- historical group member lacks the Enrollment required by the new FK.
INSERT INTO "Institution" ("id", "name", "code", "updatedAt")
VALUES ('fixture-institution', 'Fixture University', 'FIXTURE', CURRENT_TIMESTAMP);
INSERT INTO "AcademicTerm" ("id", "institutionId", "name", "startDate", "endDate")
VALUES ('fixture-term', 'fixture-institution', 'Term 1', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP + INTERVAL '90 days');
INSERT INTO "ClassCohort" ("id", "name", "year")
VALUES ('fixture-class', 'Fixture Class', 2026);
INSERT INTO "CourseUnit" ("id", "code", "title")
VALUES ('fixture-unit', 'FIX101', 'Fixture Unit');
INSERT INTO "CourseOffering" ("id", "unitId", "termId", "classId")
VALUES ('fixture-offering', 'fixture-unit', 'fixture-term', 'fixture-class');
INSERT INTO "User" ("id", "institutionId", "email", "passwordHash", "fullName", "updatedAt")
VALUES ('fixture-user', 'fixture-institution', 'fixture@example.invalid', 'unused', 'Fixture Student', CURRENT_TIMESTAMP);
INSERT INTO "Group" ("id", "offeringId", "name", "leaderId", "updatedAt")
VALUES ('fixture-group', 'fixture-offering', 'Fixture Group', 'fixture-user', CURRENT_TIMESTAMP);
INSERT INTO "GroupMembership" ("id", "groupId", "studentId", "offeringId")
VALUES ('fixture-membership', 'fixture-group', 'fixture-user', 'fixture-offering');
