# Group and roster permission matrix

Scope checks run on the server using the authenticated user, institution, offering, and (for representatives) assigned class. A client supplied offering, group, class, or student identifier never grants access by itself.

| Operation | Enrolled student | Member / leader | Assigned representative | Institution admin | Unrelated representative |
|---|---|---|---|---|---|
| Discover active groups in an offering | Active group name, leader name, and capacity only | Same | Full operational group list | Full operational group list in their institution | Denied |
| Read group member list | Own group only; names and leader marker | Own group only; names and leader marker | Full member names, student number, registration number, and phone for assigned scope | Same within institution | Denied |
| Read leader contact | Enrolled, not already grouped, for an active group join/request context | Denied when already grouped | Not through the student contact endpoint | Not through the student contact endpoint | Denied |
| Join an open group / request a closed group | Own enrollment only; one active group per offering | Same | May assign only inside assigned scope | May assign only inside institution | Denied |
| Add or remove a member | Remove self; leader may manage their group | Leader may manage their group | Assigned scope | Institution scope | Denied |
| Create, edit, or archive a group | Create a group only while enrolled and ungrouped; may manage own group settings | Own group settings | Assigned scope | Institution scope | Denied |
| Read or export full roster | Denied | Denied | Assigned scope | Institution scope | Denied |
| Import roster or identifiers | Denied | Denied | Assigned scope | Institution scope | Denied |
| Correct own student or registration number | May update if no institution conflict; a conflict is queued without naming another account | Same as enrolled student | Same as student unless acting as institution admin | Review institution-scoped claims; approve/reject with reason and audit | Denied |

## Data and lifecycle rules

- A student may enroll with a personal email after phone verification, but server-side private offering access requires both a verified phone and the account's school webmail verification timestamp. Student-entered identifiers do not satisfy either gate. School webmail domains come from the student's institution record.
- Student and registration number claims are institution-scoped. A collision does not disclose the other account to the claimant. The institution administrator reviews the requested values and records a decision reason; audit details contain the claim ID, not the claimed identifier values.
- Group member responses do not expose student phone numbers or identifiers to classmates. The full roster fields are returned only to a representative with a matching class assignment or an institution administrator.
- Group leader phone access is a narrow lookup for an enrolled student considering an active group. Group list responses never contain phone numbers.
- Removal checks that the target membership exists before changing group state. The membership mutation, leader reassignment, group status recalculation, archival of an emptied group, pending-request closure, and audit record run in one serializable transaction.
- Group numbers are allocated from a per-offering counter and protected by a unique database constraint. Archiving retains membership, request, and submission history; archived groups disappear from active discovery. Numbers are never renumbered or reused.
- Pending requests on an archived group receive the terminal `GROUP_ARCHIVED` status. The archive and membership actions record actor and resource identifiers without copying student contact data into audit details.
- Leadership changes use `POST /api/v1/groups/{groupId}/transfer-leadership`; the target must be an active member. The transaction changes the group leader, updates class-level leader roles, retains both students' membership, and records the actor and old/new leader IDs. Concurrent stale transfers return a conflict.
