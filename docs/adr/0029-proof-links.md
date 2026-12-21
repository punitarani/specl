---
id: ADR-029
title: The spec names its tests; no test is renamed
status: proposed
date: 2026-12-21
---

# ADR-029: Proof links

Serves S2, G7 (journeys J8, J11). Builds on ADR-018; IDs in test names (ADR-004) keep working.

## Decision

`Proof: tests/test_totals.py > test_rounds_once` links a rule to a test by file and name.
`Proof: test/x.test.ts > totals > rounds once` names a nested test. `` Proof: `pnpm build` `` is a
command that must exit 0. `Proof: planned (step 2)` is a rule not yet built (ADR-030). Several
Proof lines may be given; every linked test counts.

A JUnit case matches when its file matches and its name matches. File: the `file` attribute, the
suite or `classname` as a path (Vitest, Bun), or as a dotted module (`tests.test_totals`, pytest),
or the file part written as a class or suite name (`com.acme.InvoiceTest`, Surefire; a crate,
cargo-nextest). Name: equal, a suffix after `>`, `::`, `.` or `/` (describe blocks, pytest
classes, Go subtests), or equal once a parameter suffix `[...]` is taken off, so
`test_p` covers `test_p[1-2]`. A Proof that matches no case is unproven and names the closest test
name in the same file. Without a report, a Proof whose file holds the name is linked; otherwise it
is unlinked.

Measured on pytest 9.1, Vitest and Bun 1.4 (JUnit captured in the PR). Go has no JUnit of its own
(gotestsum and go-junit-report use the package as suite and `TestX/sub` as name); listing tests
without running (`pytest --collect-only`, `vitest list`, `go test -list`) is not needed, because the
gate runs the tests (ADR-031).
