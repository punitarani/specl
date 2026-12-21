---
id: ADR-026
title: Exceptions live in the spec; the remaining waiver is visible
status: proposed
date: 2026-12-21
---

# ADR-026: Waivers and the spec-with-code rule

Serves R10 (journeys J3, J4).

## Context

`--allow-spec-change` turns the `spec-with-code` rule off from the command line, outside the
repository, and leaves no trace in the evidence (reproduced). `amended` (ADR-007) already makes any
change to an active criterion carry a new `changeReason`.

## Decision

- A criterion with a new `changeReason` is excused from `spec-with-code`, as it is from `amended`.
  The written reason is the in-spec exception, and it shows in the diff. A small trunk-based change
  that amends a criterion together with its code is one pull request.
- `--allow-spec-change` stays for 0.x, and every gate run that uses it adds a `waiver-used`
  warning to the evidence and the report. It is deprecated and will be removed in 1.0.
- `specWithCode` stays `warn` by default. With `error`, every behaviour change needed two pull
  requests; now that a reason excuses it, `error` is reasonable for teams that want it, but the
  default does not change verdicts on upgrade.
