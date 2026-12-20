---
id: ADR-011
title: Table-driven signals warn when proof looks weaker than the criterion
status: proposed
date: 2026-12-19
---

# ADR-011: Weak-proof signals

## Context

`verify: property` passes with one example test, `model` transitions are never compared with the
test, and a test that asserts nothing passes (review findings B1 and B2). The gate cannot judge a
test, and must not call a model (principle 1).

## Decision

- A table maps a file extension to markers: property-test markers (`@given`, `fc.assert`,
  `fc.property`, `rapid.Check`, `quickcheck`, `proptest!`, `@Property`), and assertion markers
  (`assert`, `expect(`, `t.Error`, `require.`, `assertEquals`, `should`). Hypothesis JUnit output
  (`hypothesis-statistics-*` properties) also counts as a property signal.
- For each linked test file in a known language: a `property` criterion with no property marker, a
  `model` criterion whose test files name none of its events, and a linked test file with no
  assertion marker get a `weak-proof` problem.
- An unknown extension means no claim, never a failure.
- Severity is `weakProof`, `off`, `warn` (default) or `error`. Markers are heuristics, so the
  default does not fail a repository.

## Consequences

The check is per file, not per test block, because block boundaries differ per language. It catches
the empty test and the wrong kind of test, not a weak assertion. Adequacy records (proposed in
ADR-014) are the place for judgment.
