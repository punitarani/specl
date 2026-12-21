---
id: ADR-018
title: A test report is fresh when the content it was run on still matches
status: proposed
date: 2026-12-21
---

# ADR-018: Content-bound results

Re-examines ADR-015 and replaces its freshness part. Serves R2 and R3 (journeys J1, J2, J3).

## Context

Freshness in 0.2.0 compares file modification times. A checkout, rebase or stash that rewrites a
file with the same bytes turns a passing result `stale`. A task runner that restores a cached
report gives it a new time, so a code change made after the real run passes. Both reproduced on
0.2.0. The documented escape, `checkFreshness: false`, is right only when a task runner's input
hash covers the spec, the scope and the tests; run by hand, it judges new code against an old
report and passes.

## ADR-015 re-examined

ADR-015 says a wrapper that writes a digest does not stop a forger, because the agent can write the
same file. That holds, and it holds for the JUnit report too: a hand-written report passes a local
strict gate today. The argument is not against a digest. It shows a digest cannot be anti-forgery
evidence, so it must not be sold as one. What a digest can do is make the honest path correct: a
restored report is fresh exactly when its inputs are unchanged, whatever the file times say. The
verdict that counts stays the one CI computes on a fresh checkout (ADR-004).

Signing the record (in-toto, SLSA provenance) does not change this inside the repository: a key
the gate can verify locally is a key the agent can use. Provenance belongs to CI artifacts, not to
the gate.

## Decision

- `specl record -- <test command>` runs the command, then writes, next to each JUnit report the
  command wrote or changed, a sidecar `<report>.specl.json`. It holds the SHA-256 of the report and
  of every input file as it was when the command started: the files in every criterion's scope and
  every test file that names a criterion. A file whose content changed while the command ran is
  left out, so it can never count as fresh. The command's exit code is passed through.
- The gate reads the sidecar when its report digest matches the report. A passing result is fresh
  when every file in the criterion's scope and every test that names it has the digest the sidecar
  recorded. A file added to the scope since, removed, or changed is `stale` and named in the reason.
  File times are not read for such a report.
- A report with no sidecar, or whose sidecar names a different report digest, is judged by file
  times as in 0.2.0. Existing repositories keep their verdicts.
- Recipe results recorded by `specl run` carry the same digest of the criterion's scope, and are
  judged by it when present.
- `checkFreshness: false` still turns freshness off. The README stops recommending it for task
  runners: declare the sidecar as an output next to the report instead.

## Why next to the report

A task runner caches and restores a target's outputs together. With the sidecar beside the report,
one output path covers both, per project and per test target, and a restore can never pair a report
with another run's digests. One shared file in `.specl/` would be overwritten by whichever target
restored last.

## The new file is not a new way to pass

The sidecar can only make a result fresh that the agent could already make fresh by touching the
report, and the gate never reads a sidecar whose report digest does not match. Forging both is the
same act as hand-writing the report, which CI's own run replaces.

## Consequences

Hashing the scope and test files costs one read per file per gate; files are read once however many
criteria share them. A repository that does not use `specl record` sees no change.
