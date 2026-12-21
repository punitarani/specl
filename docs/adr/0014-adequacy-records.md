---
id: ADR-014
title: A reviewer's judgment of a test is recorded and bound to what was judged
status: proposed
date: 2026-12-19
---

# ADR-014: Adequacy records

## Context

Review findings D3 and B2. The gate proves a test passed, not that it tests what the criterion
says. A reviewer, model or person, can judge that, but nothing records the answer. Principle 3:
judgment is recorded, named, and bound to a digest of what was judged, so it goes stale by itself.

## Proposal

- `specl adequacy <id> --pass|--fail --by <name> --note <why>` writes a committed file under
  `specs/adequacy/<ID>.json` holding the verdict, the name, the note and a digest.
- The digest covers the criterion's fingerprint and the text of the test blocks that name it. The
  block is cut with the per-language table from ADR-011 (test start, attached lines). For a file in
  a language without markers, the whole file is used. So the record survives changes to the code
  under test, and goes stale when the criterion or its tests change.
- The gate reports a missing or outdated record as `unreviewed`, at a new severity `adequacy`:
  `off` (default), `warn` or `error`. `off` by default because it needs a reviewing step most
  repositories do not have yet.
- The record never enters the fingerprint or the verdict of the test itself; it is a separate
  status line, so a model's opinion can never turn a failing test green.

## Why records rather than a model in the gate

A model call in the gate makes the verdict unreproducible. A judged verify kind re-judged on every
diff goes stale on every code change and conflicts between parallel pull requests. A record bound
to the tests changes only when the tests do, and parallel branches rarely touch the same record.

## Open questions

Whether `specl-review` (ADR-012) should write records itself or only propose them for a person.

## Re-evaluated for 0.3.0

Still proposed, not built. Of the journeys, only the reviewer (J4) needs it, and that journey is
blocked first by things 0.3.0 fixes: proof that is not bound to content (ADR-018) and waivers that
leave no trace (ADR-026). Records bound to test blocks also need the per-language block table to
cut blocks reliably, which ADR-011 only uses for markers today. Build it after 0.3.0, with
`specl-review` proposing records and a person or a named agent writing them.
