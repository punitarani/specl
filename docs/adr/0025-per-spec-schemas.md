---
id: ADR-025
title: Compile writes a JSON Schema per spec with its own machine names
status: proposed
date: 2026-12-21
---

# ADR-025: Per-spec schemas

Serves R9.

## Context

A TypeScript spec gets type errors for a wrong state or event name. A YAML or JSON spec gets them
only when compiling. The published schema cannot know a spec's own machine names.

## Decision

- `specl compile` writes `<outDir>/schema/<spec-id>.schema.json`: the source schema with
  `verify.machine` limited to the spec's machine names, and `transitions[].from` and `event`
  limited to that spec's states and events, as enums. A machine's own `on` targets are limited to
  its state names.
- The first line of a YAML spec may point at it:
  `# yaml-language-server: $schema=generated/schema/checkout.schema.json`. `specl init` writes the
  line in the starter YAML spec. Editors with the YAML language server then complete and check the
  names as the author types.
- The schema lags one compile behind an edit to the machine itself, which the compile error covers.

## Rejected

A PyPI package or a Python authoring API (earlier decision kept): the gap is editor feedback on
names, and a schema closes it for every language with a YAML or JSON editor.
