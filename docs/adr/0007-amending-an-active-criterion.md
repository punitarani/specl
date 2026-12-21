---
id: ADR-007
title: An active criterion changes only with a new reason written in the spec
status: proposed
date: 2026-12-19
---

# ADR-007: Amending an active criterion

## Context

ADR-005 assumes the agent that writes the code can edit every file and may take the easiest path
to a green gate. In 0.1.0 that path is the spec itself. Making a proven criterion a draft, deleting
it, pointing its scope at nothing, or rewording it passes the strict gate and leaves drift silent
whenever no code under its scope changes in the same diff (review findings A1 to A4). The only
rule that sees a weakening, `spec-with-code`, is waived by a command-line flag that leaves no
trace in the repository (A6).

## Decision

- A new drift rule, `amended`, compares every criterion that is active in the base commit's
  `index.json` with the contract built from the working tree. It reports a criterion that was
  removed, made `draft` or `deprecated`, reworded (its fingerprint changed) or rescoped (its
  resolved scope changed). It does not depend on any code changing.
- The exception is written in the spec: an optional `changeReason` on the criterion. The
  amendment is excused only when `changeReason` is set and differs from the base. A reason left in
  place from an earlier change excuses nothing, so every exception appears in the diff of the
  change it excuses.
- Removing a criterion is never excused directly. The path is two changes: deprecate it with a
  reason, then delete it once it is deprecated in the base.
- A title-only change is reported by a separate rule, `retitled`, with the old and new title. The
  fingerprint still leaves titles out, so evidence does not go stale.
- `--allow-spec-change` keeps turning off `spec-with-code` only. It does not touch `amended`.
- A scope glob that matches no file is reported as a `scope-unmatched` warning at compile time.
- `index.json` carries `changeReason` so the base side can be read without loading spec sources.

## Defaults

`drift.amended` defaults to `error`. A guard that only warns is the same silent path with a line
of output: the agent that weakened the criterion also reads the warning. `drift.retitled` defaults
to `warn`, because a title is not what is proven.

This can fail an existing repository: any change to an active criterion now needs a reason. That
is the point, and the fix is one line in the spec. A repository that disagrees sets
`drift.amended: warn` in its config, which also shows in a diff.

## Consequences

- Rewording to strengthen a criterion also needs a reason. The rule cannot tell stronger from
  weaker, and a person reviewing the reason can.
- Without a committed base index the rule cannot run. `spec-with-code` keeps its 0.1.0 fallback.
- The config itself can still be edited to turn the rule off. That is visible in the diff but not
  flagged; see the follow-up note in the review triage.

## Ready for acceptance

Prepared for the 0.3.0 release. The status stays `proposed` until the maintainer accepts it.

- **Shipped in:** 0.2.0.
- **Proven by:** DRIFT-010, DRIFT-011 and DRIFT-012 (`test/drift.test.ts`), passing in the strict gate since 0.2.0.
- **Since then:** 0.3.0 applies the same rule to case sets (ADR-020: a dropped case is one `amended` finding) and labels (ADR-022: a removed label is an amendment), and lets the same new `changeReason` excuse `spec-with-code` (ADR-026).
- **Open points:** The config can still turn `amended` off without a finding. That is a change to a committed file a reviewer sees, and flagging config edits is left out on purpose.
- **Recommendation:** accept as written.
