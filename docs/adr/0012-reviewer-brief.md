---
id: ADR-012
title: specl gives reviewing agents a bounded brief and a place for why
status: proposed
date: 2026-12-19
---

# ADR-012: A brief for reviewers

## Context

`specl context --changed` prints IDs and statements. A reviewing agent also needs the linked
tests, the verdict, the reason the criterion exists, the documents behind it and whether they are
accepted, drift findings, and the changed code no criterion governs (review findings D1, D2, D4,
D6).

## Decision

- `specl brief [--base <ref>]` prints Markdown or JSON for the diff: per governing criterion the
  statement, `rationale`, verdict and reason, linked tests with file and line, and linked documents
  with their front matter `status`; then drift findings and ungoverned changed files. Markdown is
  capped at a size limit and says what it left out. It runs the gate in memory and writes nothing.
- A criterion may have `rationale`, and a spec may have `outOfScope`. Both are prose, outside the
  fingerprint, and shown in the readable view and the brief.
- A document's `status` is shown. An active criterion whose only linked documents are not
  `accepted` gets a `decision-not-accepted` warning.
- A fifth skill, `specl-review`, holds one convention: a finding that cites a failing or unproven
  criterion blocks; a finding with no criterion is a proposal for a new criterion, or non-blocking.

## Consequences

The brief is derived; it adds no new source of truth. Recording the reviewer's judgment is a
separate decision (ADR-014, proposed).

## Ready for acceptance

Prepared for the 0.3.0 release. The status stays `proposed` until the maintainer accepts it.

- **Shipped in:** 0.2.0.
- **Proven by:** AGENT-014 and AGENT-015 (`test/brief.test.ts`).
- **Since then:** 0.3.0 makes `specl brief` work at a workspace root, sharing the budget across projects (ADR-019).
- **Open points:** Recording a reviewer's judgment stays out (ADR-014, still proposed).
- **Recommendation:** accept as written.
