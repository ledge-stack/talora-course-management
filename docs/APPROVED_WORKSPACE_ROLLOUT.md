# Talora workspace rollout

The approved reference is the merged prototype with the timetable. Production screens use institution data and the existing authorization rules.

| Order | Delivery | Acceptance |
| --- | --- | --- |
| 1 | Launch the timetable layout and React Native foundation | Grid fits the desktop content area. Smaller layouts have a day agenda. The Android link appears on Android sign-in pages once a real release URL is configured. Expo signs in through the mobile API and reads the authenticated timetable. |
| 2 | Add the student shell and semester context | Enable floating navigation and a collapsible profile and context bar. Resolve the current semester on the server and keep past offerings reachable. Confirm the existing schedule and publication fields before enforcing archive or early enrollment rules. |
| 3 | Connect Home and Courses | Use live next-class and coursework data, and carry the course context through pending enrollment, verification, loading, and recovery. Add direct links to assignments, materials, groups, and updates. |
| 4 | Separate management workspaces | Keep representatives in their student workspace for their own courses. Provide a separate class workspace with scoped roster, requests, and timetable actions. Keep institution administration separately scoped. |
| 5 | Complete native student flows and release | Cover enrollment and verification, course navigation, groups, notifications, and accessible platform behavior. Test on Android and iOS devices. Publish a signed Android build or Play Store listing, configure the web URL, and check installation on Android. |

Use synthetic data for previews and verification. Each PR should link its tracking issue and pass the required GitHub checks.

The web shell groups accessible offerings by semester. The date range labels describe the institution’s schedule. The selector does not establish publication, archive locking, or enrollment policy. A fresh visit prefers an accessible current enrollment when there is one. An explicitly chosen course remains selected across reloads.

Home shows the student’s classes, next coursework deadline, and courses for the selected semester. Courses lists active and pending enrollments by semester, including past semesters. Each course overview links to its own coursework, materials, groups, and updates. Course links keep their scope during reload and retry. School webmail verification returns the student to the course they opened. Pending enrollments show their status and withhold private records.

Class representatives open Class rep tools from Home, navigation, or the profile menu. They can select any offering in their assigned classes, review its queue, and return to the same course from roster, group, issue, and timetable work. Home and the personal timetable resolve the student’s active enrollments independently. Admin tools is a separate entry point for institution setup, academic planning, people and roles, identifier review, and policy.
