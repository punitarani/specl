# Agent adapters and command line

## Who needs this and why

Coding agents do most of the work in the repositories specl is for. They need to set specl up in
one command, find the criteria that govern the code they are about to edit, get test skeletons,
and read results without parsing prose. People need the same commands to behave predictably.

## What matters

- `specl init` leaves a repository that passes the gate, and never overwrites what a person wrote.
- The same instructions reach every agent: an AGENTS.md block and four skills.
- Specs written with OpenSpec or Spec Kit can be imported, and re-imported, without losing IDs.
- Every command can answer in JSON and exits with a code that scripts can rely on.

## Out of scope

- An MCP server. The command line and the skills cover the same ground for now.
- Importers for BMAD and Kiro.
- A security boundary. The edit hook stops honest mistakes; the gate is the boundary.
