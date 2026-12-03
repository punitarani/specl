# Spec contract and compiler

## Who needs this and why

People and coding agents need one place that says what a repository must do, in a form both can
read and neither can misread. Prose specs drift and cannot be checked. This capability makes the
spec a typed contract: every criterion has a stable ID, one checkable statement and a declared way
to prove it. The compiler turns the sources into JSON for tools and Markdown for people.

## What matters

- The same contract whether it is written in TypeScript, YAML or JSON.
- Mistakes are caught when compiling, with a message that says where and how to fix it.
- Generated files are a pure function of the sources, so they can be committed and checked.
- Things with shape (data, state machines) are modeled, and diagrams are generated from the model.

## Out of scope

- Writing specs for the user. Agents and people write them; specl checks them.
- Nested or parallel state machines, and formal models such as TLA+.
- Generating TypeScript types from models written in YAML or JSON.
