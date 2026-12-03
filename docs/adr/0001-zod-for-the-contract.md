---
id: ADR-001
title: Zod defines specl's own contract, user models can come from any schema library
status: accepted
date: 2026-12-02
---

# ADR-001: Zod defines specl's own contract

## Context

The research report left the schema library open. specl needs one definition of a spec that gives
TypeScript types for authoring, validation with readable errors, and a JSON Schema to publish.
Users also describe their own data shapes in specs, and they already have a schema library.

## Decision

- specl's own contract (spec, config, evidence) is written once with Zod 4 in `src/model/`. Types
  come from `z.input` and `z.output`, validation from `safeParse`, and the files in `schema/` from
  `z.toJSONSchema`.
- User `models` accept any library that implements Standard JSON Schema (Zod, Valibot, ArkType),
  or plain JSON Schema. specl converts them to JSON Schema at compile time and never imports the
  user's library itself.

## Consequences

- One runtime dependency for validation. Zod is the most widely used option and ships the JSON
  Schema conversion, so there is no second generator to keep in sync.
- The published JSON Schemas are generated, checked in, and verified by `pnpm schema:check`.
- A library without Standard JSON Schema support cannot be used for models directly. Its users
  write JSON Schema or convert first. The compiler says so (`model-not-convertible`).

## Alternatives considered

- TypeBox: JSON Schema native, but weaker error messages and less familiar to most users.
- Hand-written JSON Schema plus hand-written types: two sources of truth.
