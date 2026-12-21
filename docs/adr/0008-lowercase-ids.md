---
id: ADR-008
title: Known criterion IDs link in any case
status: proposed
date: 2026-12-19
---

# ADR-008: Known criterion IDs link in any case

## Context

Python lint rules (pep8-naming N802 in ruff and flake8) require lowercase function names, so
`test_CART_001_adds` needs a per-repository exception and `test_cart_001_adds` does not link
(review finding C1).

## Decision

- Uppercase tokens are read exactly as in 0.1.0, including the `unknown-criterion` check.
- Then every token in any case that, uppercased, contains a known ID links to it, in test files
  and in JUnit names. The longest known ID wins, and leading words such as `test_` are skipped.
- A lowercase token that names no known criterion is never reported. Ordinary identifiers such as
  `utf_8` or `sha_256` stay silent.
- The pytest scaffold emits lowercase names.
- Specs may declare a criterion ID in any case, joined by hyphens or underscores: `cart-001`,
  `cart_001` and `CART-001` are one ID. The compiler stores the canonical form, `CART-001`, so
  generated output, evidence, attestation files and drift never depend on how an author spelled
  it, and changing the spelling later is not a change to the criterion. `specl attest` and
  `specl run` accept any spelling too. Two spellings of one ID in a repository are a duplicate.
- Spec IDs and tier names may be snake_case as well as kebab-case, such as `user_auth`. They are
  kept as written, because they name generated files.

## Consequences

No setting: one canonical form keeps every tool and file name stable. A lowercase match can only add links to criteria that exist. A typo in a lowercase ID
is not caught, which is the price of not flagging every `name_1` in a codebase.

## Ready for acceptance

Prepared for the 0.3.0 release. The status stays `proposed` until the maintainer accepts it.

- **Shipped in:** 0.2.0, extended in 0.3.0.
- **Proven by:** GATE-024 (lowercase IDs in test names link) and SPEC-017 (declared IDs in any spelling compile to the canonical form).
- **Since then:** 0.3.0 lets a spec declare `cart-001`, `cart_001` or `CART_001`; the compiled contract, evidence and attestations still hold `CART-001` only.
- **Open points:** None known. A typo in a lowercase ID is not caught, as the decision says.
- **Recommendation:** accept as written.
