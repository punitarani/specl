---
id: ADR-015
title: Test results stay file-based for now; content binding replaces file times later
status: superseded
date: 2026-12-19
---

# ADR-015: Binding results to content

## Context

Review finding A5. A six-line hand-written JUnit file passes the strict gate, and freshness uses
file modification times, which `git checkout`, a rebase, a stash or a cache restore can move in
either direction.

## Decision

- No `specl exec` wrapper now. Any file such a wrapper writes is also a file the agent can write,
  digest included, because the digest is computed from files in the repository. It would not stop a
  forger; it would only move the forgery.
- The verdict that counts stays the one CI computes after running the tests on a fresh checkout
  (ADR-004). Forging that means editing the CI workflow, which shows in the diff.
- Freshness is the real defect. A later change should replace file times with a content digest:
  `specl gate` records, next to each report it reads, a digest of each criterion's scope and linked
  test files at the time the report was written, taken by a small `specl exec -- <test command>`
  wrapper. A result is fresh when the digest still matches. This survives checkout, rebase and
  cache restore, and is the same idea as a task runner's input hash.
- Where a task runner already keys its cache on input hashes, `checkFreshness: false` stays the
  answer, and the runner's hash is the binding.

## Consequences

Hand-written reports keep passing a local strict gate. The README should say plainly that the gate
on a developer machine is advice, and the gate in CI is the verdict.

## Superseded

ADR-018 re-examines this ADR. The argument against an anti-forgery wrapper stands; the freshness
fix is built as a digest sidecar next to each report, written by `specl record`.
