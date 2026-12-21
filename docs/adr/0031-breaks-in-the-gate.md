---
id: ADR-031
title: A Break is a planted bug the pull request gate checks
status: proposed
date: 2026-12-21
---

# ADR-031: Breaks in the gate

Serves S3, G2 (journeys J8, J10). Revisits ADR-023's "not in the gate"; reuses its engine.

## Decision

``Break: calc/totals.py `round(sum(lines))` -> `sum(map(round, lines))` `` replaces the old text,
which must occur exactly once, with the new; `Break: specs/breaks/x.patch` applies a patch for a
larger bug. A Break that touches a test or spec file is refused, and one whose old text no longer
occurs (or occurs twice) fails the gate as `break-stale` until it is updated, without running
anything.

The config's `test` command is how specl runs the tests: `gate --run` runs it once, binds the
report to its inputs (ADR-018), then for each Break applies it in place, runs the command again
and restores every byte, also on interrupt (ADR-023). `{files}` in the command is replaced with the
rule's linked test files. A Break is caught only when a linked test fails with an assertion:

- a JUnit `<error>`, a collection failure, or no result for the linked test is not caught;
- a `<failure>` whose `type`, or the exception its text names (pytest prints
  `file:line: TypeError`, Vitest and Bun set `type`), is not an assertion error is a crash and is
  not caught. Go and cargo do not name the exception: a failure there counts unless its text says
  `panic:` without `assert`. This cannot tell `t.Fatal` on a wrong value from `t.Fatal` on an
  unexpected error; such Go tests are trusted.

## What limits the cost on a pull request

Only the Breaks of rules whose spec text, Break file or linked tests changed since the drift base
run (diff-scoped, as in Petrović et al.); an unchanged rule keeps the verdict its base had. With no
base, every Break runs. `gate --run --breaks all` runs every Break, for a nightly tier. Results are
kept in the evidence directory, bound to content, so a repeated local gate does not re-run them.

## Why in place

As ADR-023: a scratch copy has no virtual environment, `node_modules` or build cache. Measured in
the benchmark: one Break on a pytest project costs one test run (about 0.4 s); a copy would cost the
dependency install.
