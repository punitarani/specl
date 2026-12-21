---
id: ADR-016
title: Wording, dangling references and ungoverned code are reported, never judged
status: proposed
date: 2026-12-19
---

# ADR-016: Spec hygiene

## Context

Review findings D5 (no lint for wording), D7 (documents can name criteria that no longer exist) and
D8 (behavior no spec covers).

## Proposal

- `specl lint`, also run by the gate at severity `lint` (default `warn`):
  - vague words from a table (`should`, `fast`, `easy`, `appropriate`, `etc.`, `as needed`),
  - two behaviors in one criterion (`and also`, two `shall`s, a `then` line with `and then`),
  - no observable outcome (a `then` with no verb in the present tense is out of reach; instead,
    flag a `then` that only repeats `when`),
  - near-duplicate statements across specs (normalized token overlap above a threshold),
  - a soft cap on criteria per spec (default 25),
  - an optional glossary file (term, definition, words to avoid) whose avoided words are flagged.
    Each check is a table or a threshold, so it is reproducible and needs no model.
- Dangling references: Markdown matched by `docs` that names an ID with a known prefix and no
  criterion is a `doc-dangling-id` warning. The generated view lists "Referenced by" for each
  criterion.
- Ungoverned code: a new drift rule `ungoverned` over optional `sources` globs reports changed
  source files that no criterion governs (default `off`, because most repositories start
  partly specified). Optional `surface` files, such as an API schema, that change with no
  criterion change are reported at the same severity.

## Why not now

None of these can drop a promise; they improve the specs a reviewer reads. They should follow the
weakening guard and the brief.

## Re-evaluated for 0.3.0

Still proposed, not built. None of the six journeys reaches a wrong verdict for want of it, and
each check is a warning that improves reading, not the guard. The dangling-reference check is the
cheapest and the most useful once workspaces exist (a document in one project naming a removed ID
in another), so it should come first, after workspaces settle.
