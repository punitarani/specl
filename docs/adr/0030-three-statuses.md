---
id: ADR-030
title: Planned, unproven, proven
status: proposed
date: 2026-12-21
---

# ADR-030: Three statuses

Serves S5, G8 (journey J7).

## Decision

A result from a Markdown spec gains `state`: `proven` (passed), `planned` (`Proof: planned (step n)` and step n is
not ticked), or `unproven` (everything else, deferred included). Markdown specs print the state;
the nine 0.x statuses stay in the evidence as the detail, because 0.3.0 readers and CI scripts
read them. A planned rule is not gated, like a draft, but is listed as planned. When its step is
ticked in `## Build order` and its Proof still says planned, it is unproven: the step claims done
without proof.

Build order steps are labels (ADR-022): `1. [ ] Monthly run: one-per-month` gives `one-per-month`
the label `step-1`, so `specl gate --label step-1` judges one step.

## 1.0

1.0 prints three states everywhere and keeps the detail as the reason (ADR-037).
