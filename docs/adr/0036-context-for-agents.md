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
file first. No verdicts, no tests list, no Markdown headings. With no file it lists every rule with
its state, one line each. Measured on specl's own repository: words per file before and after are
reported in the pull request.
