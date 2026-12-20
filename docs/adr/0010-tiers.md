---
id: ADR-010
title: Criteria proven in a slower tier are deferred, not failed
status: proposed
date: 2026-12-19
---

# ADR-010: Tiers

## Context

Some proof runs nightly, before a release, or only against paid or real services. On a pull
request such a criterion has no result, so it is `linked` and fails `--strict` every time (review
finding B4). Teams then drop `--strict` or delete the criterion.

## Decision

- The config lists slower tiers in order, fastest first: `tiers: ["nightly", "release"]`.
- `verify.tier` on `test`, `property`, `model` and `recipe` names one of them.
- `specl gate --tier <name>` gates every criterion with no tier and every tier up to and including
  `<name>`. Criteria above it are `deferred`, which never fails the gate. Without `--tier` only
  criteria with no tier are gated.
- A tier that is not in the config is a compile error, so a typo cannot defer a criterion forever.
- `tier` is part of `verify`, so moving a criterion to a slower tier is an amendment (ADR-007) and
  needs a reason.

## Consequences

A deferred criterion is visible in every report. The nightly job runs `specl gate --strict --tier
nightly`. Whether a nightly failure blocks anything is left to CI, not to specl.
