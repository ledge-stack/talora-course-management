# Issue 61 web review

Review date: 2026-10-21
Scope: current web source and local production build. No authenticated role accounts or browser surface were available in this environment.

## Baseline

The issue records an earlier Impeccable score of 20/40 and findings around unclear enrollment outcomes, over-broad leader contact data, roster identifier presentation, non-working admin controls, dashboard failures shown as zero, browser prompts, registration verification copy, contrast, and keyboard access. That score is historical; this pass did not rerun the full parsed-page critique needed to produce a comparable score.

## Changes in this pass

- Enrollment already presents the offering’s unit, class, and term, explains automatic versus approval-based enrollment, preserves server-confirmed active/pending outcomes, and has retry and empty states.
- Dashboard data failures now show an explicit error and retry action instead of default zero counts.
- The group-size badge now uses the offering’s configured minimum size; the static “Next: Nov 14” label was removed because the live deadline card already displays the actual next deadline.
- Signup copy distinguishes personal email, school mailbox access, phone control, and student-provided identifiers. Phone-code entry has one-time-code/mobile numeric hints, a six-digit limit, and linked labels; the terms control has a visible keyboard-focus outline.
- Login and signup errors are announced with `role="alert"`; their decorative side borders were removed.
- Login and signup field labels were increased to 12px, redundant kicker labels removed, and the registration ID inputs stack for readable full-width entry.
- Personal email changes require a verification code, preserve the current address until verification, revoke sessions, and notify the prior address.
- Light-theme secondary, muted, and semantic text tokens now meet the 4.5:1 normal-text threshold against the documented base and surface colors; dark-theme muted text was raised to maintain the same threshold. The institution page now says explicitly that it is read-only.

## Current static detector findings

`impeccable detect src/app` scanned 145 source files using regex-only rules and reported seven source-level anti-patterns. A detector pass on the built login and signup HTML reported no remaining anti-patterns after the changes above. It could not resolve the linked Next CSS files from the static output, so the color/custom-property audit is incomplete.

- One offering-timetable color stripe and one highlighted table row use a side border to carry visual state.
- Four email templates use Arial for email-client compatibility.
- The web product uses Inter as its documented body/control font; Fraunces and JetBrains Mono provide the other brand roles.
- One existing bounce-easing advisory remains in the stylesheet.

These are recorded as design-context exceptions where they are purposeful. They do not establish that all visual, contrast, or accessibility criteria pass.

## Follow-up (2026-10-21)

The token contrast check measured dark muted text at 5.55:1 on the dark base and 5.06:1 on the dark surface; light muted text at 4.62:1 on the warm base and 5.17:1 on white. Light primary, success, warning, and info text tokens measured 4.65:1 or higher on the warm base and white. These are CSS token-pair calculations, not rendered contrast sampling; translucent component surfaces and direct color overrides still need a browser audit.

## Validation and remaining evidence

- Web production build passes locally; all 59 web tests pass; workspace lint exits successfully with 219 existing warnings and no errors.
- The browser surface inventory was empty. Existing `.impeccable/review/*.png` captures are explicitly labeled as a synthetic design prototype and were inspected as reference only; they do not represent the current app. Rendered screenshots, 200% zoom, both themes, and responsive keyboard flows remain unverified.
- Synthetic student, representative, and institution-admin accounts were unavailable; role-specific roster, group, and admin flows still need rendered verification.
- Vercel previews are being built for the feature branch; no production deployment was made.
