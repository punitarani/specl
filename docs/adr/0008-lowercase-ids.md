---
id: ADR-008
title: Known criterion IDs link in any case
status: proposed
date: 2026-12-19
---

# ADR-008: Known criterion IDs link in any case

## Context

Python lint rules (pep8-naming N802 in ruff and flake8) require lowercase function names, so
`test_CART_001_adds` needs a per-repository exception and `test_cart_001_adds` does not link
(review finding C1).

## Decision

- Uppercase tokens are read exactly as in 0.1.0, including the `unknown-criterion` check.
- Then every token in any case that, uppercased, contains a known ID links to it, in test files
  and in JUnit names. The longest known ID wins, and leading words such as `test_` are skipped.
- A lowercase token that names no known criterion is never reported. Ordinary identifiers such as
  `utf_8` or `sha_256` stay silent.
- The pytest scaffold emits lowercase names.

## Consequences

No setting: a lowercase match can only add links to criteria that exist. A typo in a lowercase ID
is not caught, which is the price of not flagging every `name_1` in a codebase.
