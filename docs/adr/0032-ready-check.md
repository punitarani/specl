---
id: ADR-032
title: specl ready checks a plan before code
status: proposed
date: 2026-12-21
---

# ADR-032: The ready check

Serves S4, G5 (journey J7).

## Decision

`specl ready` reads specs only and runs nothing. It fails when a spec does not parse, a rule has no
statement or no Proof, a `Risk: high` rule has no Break, a rule `Rests on` a decision that is not
decided (`- [ ]`) or not declared, an open question is marked blocking, a planned rule is in no
build step, a Break's old text does not occur exactly once, or a spec exceeds 300 lines or 30
rules. A short fixed list of vague words (fast, robust, gracefully, user-friendly, appropriate,
etc., and so on) gives warnings only: Femmer et al. measured 59% precision for such lists.

A high-risk rule still planned only warns about its missing Break: a Break edits code that does
not exist yet, so it is due when the step is built.

A separate command, not a gate mode: ready runs on a specs-only PR where the gate has nothing to
prove, and it must never need tests. The compile, and so the gate, reports the structural checks as errors: a step naming an unknown
rule, a planned rule in no step, a rule resting on an undeclared decision.
