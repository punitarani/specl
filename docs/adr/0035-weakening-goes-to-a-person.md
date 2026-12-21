---
id: ADR-035
title: A weakening is shown to the owner; a reason records it, never passes it
status: proposed
date: 2026-12-21
---

# ADR-035: Weakening goes to a person

Serves S8 (journeys J9, J10). Revisits ADR-007 and ADR-026 for Markdown specs only.

## Decision

`specl brief` shows, for every rule the diff touches, its old and new wording side by side, and
every removed rule, Proof, Break and example row and every lowered Risk. `specl init --owner @team`
writes `/specs/ @team` to `.github/CODEOWNERS`, and the README says to require code-owner review.

The gate computes only from files, so it cannot see an approval. For a Markdown spec, a removed
Break, a lowered Risk, a removed rule and a rule made planned again are `weakened` warnings that no
`changeReason` silences: the reason is shown as the record, and code-owner review is the block.
Rewording keeps the 0.3.0 `amended` rule (error unless a new reason). TypeScript, YAML and JSON
specs keep ADR-007 and ADR-026 unchanged.

## Why a warning, not an error

An error that only a reason clears trains people to write a reason. An error nothing clears blocks
every legitimate change. The owner's review is the one check that can tell them apart.
