---
id: ADR-017
title: Planted-bug proof is done with recipes, not a new verify kind
status: superseded
date: 2026-12-19
---

# ADR-017: Planted bugs

## Context

Review finding D9: for high-risk criteria, keep a patch that breaks the behavior, apply it in a
scratch worktree, and expect the criterion's tests to fail. It needs a test command per criterion.

## Decision

specl does not add a kind for this. A recipe already expresses it, with no new code:

```yaml
verify:
  kind: recipe
  steps:
    - name: the tests catch a planted bug
      run: scripts/planted.sh specs/planted/PAY-004.patch "pytest -k pay_004"
      expect: { exitCode: 0, stdoutIncludes: 'planted bug caught' }
```

where `scripts/planted.sh` makes a worktree, applies the patch, runs the command and prints
`planted bug caught` only when the command fails. The recipe is re-run by `gate --run`, goes stale
with the criterion, and can sit in a slower tier (ADR-010). Mutation tools (Stryker, mutmut,
go-mutesting) fit the same slot.

## Consequences

No per-criterion test command enters the spec format, and specl stays independent of any runner.
The README should show the recipe above.

## Amended

ADR-023 keeps the recipe as the way a planted bug enters the gate and ships the script as
`specl planted`, with the guards a hand-written script tends to miss.
