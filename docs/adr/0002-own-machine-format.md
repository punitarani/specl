---
id: ADR-002
title: State machines use specl's own small format, XState is optional
status: accepted
date: 2026-12-02
---

# ADR-002: State machines use specl's own small format

## Context

The report suggested executable models as the source and asked whether XState should be required.
A spec needs to name states, events and targets, check that criteria refer to real transitions,
list paths for model-based tests and render a diagram. It does not need actions, guards or actors.

## Decision

- A machine is plain data: `initial`, and `states` that map events to target states. It is flat and
  deterministic. `defineMachine` gives type checking of state and event names.
- The format is a strict subset of an XState v5 machine config, so the same object can be passed to
  `createMachine`.
- `fromXState(machine)` reads an existing XState machine into this format. XState is not a
  dependency.
- Mermaid diagrams are generated from the machine and are never written by hand.

## Consequences

- No runtime dependency and no version coupling to XState for the majority who do not use it.
- Machines serialize to JSON and YAML unchanged, so every source language gets them.
- Nested and parallel states are not supported in v0. `fromXState` rejects them with a message.
- Guarded branches must be modeled as separate events.
