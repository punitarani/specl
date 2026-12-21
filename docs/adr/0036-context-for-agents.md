---
id: ADR-036
title: specl context gives the rules for a file and nothing else
status: proposed
date: 2026-12-21
---

# ADR-036: Context for agents

Serves S9, G6.

## Decision

`specl context <file>` prints, for each rule whose spec `code` covers the file: ID, statement,
Proof, Break, the decisions it rests on and the spec's open questions, rules whose Break edits the
file first, grouped by spec so each spec file and its open questions are printed once. No verdicts, no
tests list, no Markdown headings. With no file it looks up the files changed since the base, as in
0.3.0; `--all` lists every rule with its status, one line each.

Measured on specl's own repository (86 source files): 1,014 words per file before, 1,051 after.
The Proof and Break lines add words, the per-rule spec path goes. Most of the size is breadth:
specl's own specs govern whole directories, so a file gets 15 to 30 rules. Narrow `code` globs, or
splitting a spec, is what shrinks it; the format cannot.
