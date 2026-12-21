---
id: ADR-028
title: Rule IDs are slugs scoped by spec; 0.x IDs are kept
status: proposed
date: 2026-12-21
---

# ADR-028: Rule IDs

Serves S1 (journeys J7, J12). Extends ADR-008 and ADR-019.

## Decision

A rule heading `### round-at-total: Only the total is rounded` has the ID `invoices#round-at-total`:
the spec ID, `#`, the slug. Two branches that each add a rule pick different slugs, so they never
collide on "the next free number" as they did in the trial. A slug shaped like a 0.x ID
(`### CART-001: ...`) keeps that global ID, so a converted spec keeps its test-name links. IDs stay
unique across a workspace (ADR-019). Commands that take an ID accept both forms; only 0.x IDs are
normalized to uppercase.
