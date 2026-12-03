---
id: ADR-003
title: Specs live in *.specl.* files and generated output is committed
status: accepted
date: 2026-12-02
---

# ADR-003: Spec file names and committed output

## Decision

- Spec sources are named `*.specl.ts`, `*.specl.yaml` or `*.specl.json`. The `.spec.ts` suffix is
  taken by test runners, which would try to run spec files as tests.
- `specl compile` writes `specs/generated/`: one JSON contract and one Markdown view per spec, an
  `index.json` and an `INDEX.md`. The directory is committed.
- `specl compile --check` and the gate fail when the committed output differs from what the
  sources produce.
- Evidence for the current commit goes to `.specl/`, which is not committed.

## Why

- Reviewers read the Markdown view in the pull request diff without running anything.
- Agents read `INDEX.md` as their context index without running anything.
- The drift check reads the base commit's `index.json` to see which criteria changed.
- Committed output can go stale or be edited by hand. The check closes that gap: the gate always
  rebuilds from the sources and compares.
