# Product

<!-- impeccable:product-schema 1 -->

## Platform

adaptive

## Users

- **Class representatives (primary users):** Are always students. Their representative privileges supplement their student participation: they maintain their assigned class roster and student identifiers, create and manage course offerings and groups within their scope, review enrollment or group requests when approval is enabled, and coordinate academic information for students.
- **Students:** Register, choose individual course offerings, join or form groups, follow course information, and submit assignments. They can withdraw from an offering and request to join a group.
- **Institution administrators:** Set up the institution's academic years, classes, course units, recurring curriculum plan, enrollment defaults, and class representatives. They review duplicate student or registration number claims.

Lecturers are not required for the normal workflow.

## Product Purpose

Talora helps class representatives coordinate students and course work in one place. It should reduce the time and manual effort spent maintaining rosters and identifiers, forming groups, and keeping a class informed. Success means representatives can keep reliable class and group records with less spreadsheet and chat coordination, while students can find and manage their own course offerings and group participation.

## Positioning

Talora is a class-representative-led class and course coordination system. Institution administrators establish the academic structure and recurring curriculum; representatives handle scoped class operations; students select course offerings and participate in groups. It is not intended to be a lesson delivery platform.

## Operating Context

- A student chooses each course offering separately. Offerings are identified by course unit, class/program, and semester/term.
- Enrollment is accepted automatically by default. An institution administrator can set an approval default, and a class representative can override it for an individual offering. Students can withdraw; representatives and administrators can remove an incorrect enrollment.
- After denial or removal, a student's reapplication requires approval even when the offering normally accepts enrollments automatically. Withdrawing a pending reapplication preserves this requirement. An authorized approval clears it.
- Students use their school webmail address when available. Verifying it proves access to that mailbox only; it does not verify student or registration numbers. A student without school webmail access may use a personal email address and enroll, but cannot access private class, group, or assignment information until school webmail is verified.
- The current institution's trusted student webmail domain is `students.mak.ac.ug`. Store trusted domains on the institution record; only an exact email-domain match can be marked as school webmail. Adding another institution requires explicitly configuring its own trusted domain.
- Students form or join groups. A closed group can receive an in-app join request for the leader to review. A student viewing a group in an offering they joined can see that group's leader phone number to request approval or follow up. Other group members' phone numbers stay private. Students see their own group's member list; representatives and institution administrators can access the full course roster.
- Group leaders and representatives can manage group membership. Representatives can create, edit, assign, and remove groups and members.
- New groups receive the next automatic number within their course offering (for example, Group 1, Group 2). Allocate that number atomically when saving so concurrent representatives cannot create the same number. Numbers are never reused, even after a group is removed, so gaps are expected. Removing a group archives it and preserves its roster, requests, and assignment history; it disappears from active group lists. A representative may optionally add a descriptive display name while the generated number remains its stable identity.
- Institution administrators and class representatives can assign class representatives directly. A class may have multiple active representatives. Representatives' course work is limited to their assigned class and term.
- Both institution administrators and class representatives can create course offerings. Institution administrators own the recurring curriculum plan; representatives can suggest plan changes. The plan maps course units to a program/class, study year, and semester.
- Creating an academic year automatically generates offerings for continuing cohorts in their next study year and for the new intake. A program-duration change applies to new intakes only; each cohort keeps the duration in effect when it entered. Plan edits apply to future academic years only; an administrator can edit a specific current offering. Prior offerings and enrollment history are retained.
- Program intakes may be split into distinct stream cohorts (for example, `Day`, `Evening`, `Day A`, or `Day B`). Each stream cohort resolves to its own isolated class (`ClassCohort`) per academic year with separate class representatives, rosters, timetables, groups, offerings, and invite/enrollment links. Existing cohorts without a stream label remain intact until explicitly labeled by an administrator.
- Talora starts with one institution and should support multiple institutions later. Student and registration numbers are required for roster display/export and unique within an institution. Duplicate claims are handled by an institution administrator without disclosing another student's account details.

## Capabilities and Constraints

- Student and registration numbers are required student-provided identifiers for roster display and export. They are not login credentials and are not verified by school webmail.
- Each student must provide a phone number and verify control of it. Phone verification, personal-email verification, and school-webmail verification are separate facts; one must not stand in for another.
- A group leader's verified phone number is shown only in the group join/request context to students enrolled in the same offering. Other students' phone numbers are private by default.
- Course, roster, group, and assignment access is scoped to a student's institution and relevant offering. Personal-email accounts remain limited until school webmail verification.
- The system supports roster and identifier maintenance, course enrollment, group formation and management, timetables, announcements, assignments/submissions, notifications, and issue coordination. These are class/course coordination functions, not lecture content delivery.
- The repository includes a web app, an Expo React Native client for new mobile development, and legacy Flutter source. Use `adaptive` as the Impeccable platform: web follows web conventions, while each native client follows its operating system conventions, with consistent product rules across them.

## Brand Commitments

- Product name: Talora.

## Evidence on Hand

- The repository README, database schema, API routes, web application, and Flutter client provide implementation evidence for the existing product surface.
- No approved customer stories, institutional statistics, testimonials, or school records were provided. Do not invent them or present sample data as live institutional data.
- The behavior described in this record is the product owner's intended workflow. Repository features that do not yet implement it should be treated as gaps rather than proof that the product rule has changed.

## Product Principles

1. Reduce class representatives' manual coordination work.
2. Keep student participation self-service where possible, with clear in-app approval paths when needed.
3. Keep academic structure institution-managed and class operations scoped to delegated representatives.
4. Collect student identifiers and contact details for defined coordination needs, and show each detail only to people who need it.
5. Preserve year-to-year cohort and course history when the curriculum plan changes.

## Accessibility & Inclusion

- Students who cannot access school webmail must still be able to register and enroll using a personal email, with private class, group, and assignment information withheld until school webmail verification.
- No specific accessibility standard was set by the product owner. Keep task flows understandable on mobile and web, and support keyboard and assistive-technology use as the interface is developed.
