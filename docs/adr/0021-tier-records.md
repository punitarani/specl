---
id: ADR-021
title: The pull request gate ages the last run of each slower tier
status: proposed
date: 2026-12-21
---

# ADR-021: Tier records

Extends ADR-010. Serves R6 (journey J5).

## Decision

- `specl gate --tier <name>` writes `<evidenceDir>/tiers/<name>.json`: the tier, the commit, the
  time, and each criterion it judged with its status and fingerprint. CI keeps it as an artifact,
  or commits it.
- Every gate reads tier records from config `tierRecords` (default: the `tiers` directory in
  `evidenceDir`). The workflow downloads the latest nightly artifact there before the gate.
- For each `deferred` criterion, the gate reports `tier-unproven` when no record of its tier, or of
  a slower tier that judged it, shows it passed with its current fingerprint, and `tier-overdue`
  when the newest such record is older than `tierMaxAgeDays` (default 7; a number, or one per
  tier). Both at severity `deferredProof`, default `warn`.
- The status stays `deferred`. A record can never make a criterion `passed` on a pull request, so a
  forged record can only silence a warning, which a person sees in the diff of the workflow.

## Why 7 days and `warn`

A nightly tier that has not passed in a week has missed five working days of runs; a release tier
can set its own number. `warn` because a repository that declares tiers but has never supplied a
record would otherwise fail every pull request on upgrade. Principle 5 asks that a guard be heard,
and a warning in every report is heard. Teams that gate merges on it set `error`.
