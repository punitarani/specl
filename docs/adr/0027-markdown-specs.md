---
id: ADR-027
title: A spec is one Markdown file that holds the plan
status: proposed
date: 2026-12-21
---

# ADR-027: Markdown specs

Serves S1, G1, G3 (journeys J7, J11).

## Decision

`specs/**/*.specl.md` compiles into the same contract as TypeScript, YAML and JSON specs. Front
matter holds `spec` (the ID, default the file name), `owners`, `code` (the scope) and `labels`. The
`# Title` and the paragraph under it are the title and summary; an `Out of scope:` line lists what
is not covered. `## Decisions`, `## Interfaces`, `## Rules`, `## Build order` and
`## Open questions` are the sections. A rule is `### slug: Title`, a statement, an optional table,
and `Field: value` lines: `Proof`, `Break`, `Risk`, `Tier`, `Labels`, `Rests on`.

Parsing is strict where a mistake would hide a proof: a line that starts with a near miss of a
field (`proof:`, `Proofs:`, `Brake:`) is an error, as is an unknown section, a field outside a rule
or a rule without a statement. Prose may still contain any other `Word:` line.

## Why no parser dependency

The grammar uses front matter, headings, list items, pipe tables and line prefixes, which every
CommonMark renderer shows the same way, and which read line by line in under 300 lines of code.
`yaml` is already a dependency for front matter. A CommonMark AST (micromark, markdown-it) would add
a dependency and still need the same field rules on top. Revisit if specs need nested lists or
code blocks with meaning.
