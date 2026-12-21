---
id: ADR-034
title: Nothing is generated into the repository by default
status: proposed
date: 2026-12-21
---

# ADR-034: No generated files by default

Serves S7, G8 (journeys J7, J11). Amends ADR-003.

## Decision

The gate compiles in memory, as it always has (ADR-005). It checks the generated directory only in
a project that keeps one (its `index.json` exists), so 0.3.0 projects keep the check and their
verdicts. `specl init` no longer writes it; `specl compile` writes it for teams that want to browse
it. The workspace duplicate check (ADR-019) compiles each member in memory instead of reading its
committed index. Measured: two branches that each add a rule to one Markdown spec conflict only in
that spec (the trial: 5 files).
