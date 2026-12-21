---
id: ADR-023
title: specl planted confirms that a criterion's tests fail on a kept bug
status: proposed
date: 2026-12-21
---

# ADR-023: Planted bugs

Amends ADR-017: the recipe stays the way a planted bug enters the gate, and specl now ships the
script that ADR-017 left to each repository. Serves R4 (journey J5).

## Decision

`specl planted <patch> [--criterion <id>] -- <test command>`:

1. Refuses a patch that touches a spec source or a test file (by the `tests` globs), because a bug
   planted in the test proves nothing. With `--criterion`, the patch must touch the criterion's
   scope.
2. Runs the command without the patch. It must pass: a command that always fails would look like a
   caught bug (Stryker's dry run and cargo-mutants' baseline do the same).
3. Applies the patch in place, runs the command again, and restores every touched file byte for
   byte, also on interrupt.
4. Exits 0 and prints `planted bug caught` only when the patched run failed.

A recipe runs it, in a slower tier:

```yaml
verify:
  kind: recipe
  tier: nightly
  steps:
    - run: npx specl planted specs/planted/PAY-004.patch --criterion PAY-004 -- pytest -k pay_004
      expect: { stdoutIncludes: planted bug caught }
```

## Why in place, not a scratch worktree

A worktree has no `node_modules`, virtual environment or build cache, and recreating them is
language-specific (cargo-mutants rewrites `Cargo.toml` paths to make its copy build). Applying the
patch in place and restoring the bytes works for every language, like mutmut. The cost is that the
command must not run while someone edits the same files, which is true of a nightly job.

## Why not in the gate

Each run costs two test runs per criterion. The gate stays fast; the recipe sits in a tier and is
aged by ADR-021.
