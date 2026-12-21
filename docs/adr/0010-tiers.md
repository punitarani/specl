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

## Ready for acceptance

Prepared for the 0.3.0 release. The status stays `proposed` until the maintainer accepts it.

- **Shipped in:** 0.2.0.
- **Proven by:** PROOF-002 (`test/proof.test.ts`).
- **Since then:** The gap this ADR left (a deferred criterion could go unproven forever) is closed by tier records in 0.3.0 (ADR-021, PROOF-007).
- **Open points:** Whether a failing nightly blocks merges is still left to CI; `deferredProof: error` is the switch for teams that want it.
- **Recommendation:** accept as written.
