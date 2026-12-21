---
id: ADR-022
title: Labels group criteria into milestones, and a label gate never hides the full gate
status: proposed
date: 2026-12-21
---

# ADR-022: Labels

Serves R7 (journey J2).

## Decision

- `labels` on a criterion, and on a spec for all its criteria, holds names such as `release-1.2`
  or `step-3` (lowercase letters, digits, `.`, `_`, `-`).
- `specl gate --label <name>` (repeatable, any of them) judges and reports only the criteria with
  that label. `specl status --label` does the same without failing.
- A label gate narrows the criteria judged, never the checks: compile errors, stale generated
  files, workspace duplicates and drift errors fail it as they fail the full gate. The evidence
  records the labels, so a reader of `evidence.json` sees it was a subset.
- A label that no criterion carries is a usage error, so a typo cannot pass an empty milestone.
- Removing a label from an active criterion is an amendment (ADR-007): it moves the criterion out of
  a milestone, which is how a failing criterion would leave it.

## Rejected

Labels in the fingerprint: relabeling is not rewording, and evidence stays valid.
