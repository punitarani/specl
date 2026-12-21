---
spec: planning
owners: [punitarani]
code:
  [
    src/markdown/**,
    src/breaks/**,
    src/drift/base-index.ts,
    src/compile/load.ts,
    src/model/spec.ts,
    src/model/ids.ts,
  ]
---

# Spec-first planning

A spec is a plan written before the code and proven after it: one Markdown file per capability
holds what is built, how, and what is still open (ADR-027 to ADR-037).
Out of scope: generating code from specs; a model call inside the gate.

## Decisions

- **Line-based grammar, no parser dependency.** ADR-027. Rejected: a CommonMark AST, which adds a
  dependency and still needs the same field rules.
- **Slugs scoped by spec.** ADR-028. Rejected: numbered IDs, which two branches pick twice.
- **A reason records a weakening, the owner approves it.** ADR-035.

## Rules

### markdown-compiles: A Markdown spec compiles into the same contract

A `*.specl.md` file SHALL compile into the contract that TypeScript, YAML and JSON specs compile
into, with its title, summary, out of scope, scope, decisions, build order, open questions and
rules, each rule with its statement, Proof, Break, Risk, Tier, labels and example table.
Proof: test/markdown.test.ts > compiles a Markdown spec into the same contract as other formats
Proof: test/markdown.test.ts > a command Proof becomes a recipe step
Rests on: Line-based grammar, no parser dependency

### near-miss-field: A mistyped field is an error, never a lost line

A line whose field name is a near miss of a known field or section, such as `proof:` or
`## Rule`, SHALL fail the compile and name the field it looks like.
Proof: test/markdown.test.ts > a near miss of a field fails the compile
Proof: test/markdown.test.ts > a near miss of a section name fails the compile
Break: src/markdown/rules.ts `nearMiss(field.name, RULE_FIELDS)` -> `RULE_FIELDS.find((name) => name === field.name)`
Risk: high

### rule-ids: Rule IDs are scoped slugs, and 0.x IDs are kept

A rule heading `### slug: Title` SHALL have the ID `<spec>#<slug>`, and a slug shaped like a 0.x
ID SHALL keep that ID, so tests that carry it stay linked.
Proof: test/markdown.test.ts > a slug shaped like a 0.x ID keeps that ID, so a test that carries it stays linked
Rests on: Slugs scoped by spec

### proof-links: A Proof names a test by file and name

A rule SHALL be proven by the JUnit results of the tests its Proof lines name, matched by file and
name the way pytest, Vitest and Bun write them, with no ID in the test name.
Proof: test/proof-links.test.ts > a Proof proves its rule from the JUnit each runner writes
Proof: test/proof-links.test.ts > a test of the same name in another file does not count
Break: src/evidence/proof-links.ts `name === wanted` -> `name !== wanted`
Risk: high

### proof-miss-names-closest: A Proof that matches no test names the closest one

A Proof that matches no test result SHALL leave its rule unproven and name the closest test name
in the same file.
Proof: test/proof-links.test.ts > a Proof that matches no test names the closest test in its file

### three-states: Every result is planned, unproven or proven

Every result SHALL carry a state: proven when it passed, planned when its build step is open, and
unproven otherwise, also when its step is ticked but its Proof still says planned.
Proof: test/proof-links.test.ts > a planned rule whose step is open is planned and not gated
Proof: test/proof-links.test.ts > a ticked step whose rule is still planned is unproven

### ready-check: specl ready checks a plan without running tests

`specl ready` SHALL fail on a spec that does not parse, a rule without a statement or Proof, a
high-risk rule without a Break, a rule resting on an open decision, a blocking open question, a
planned rule in no step, or a spec over 300 lines or 30 rules, and SHALL only warn on vague words.
Proof: test/ready.test.ts > passes a spec that is ready to build, without running any test
Proof: test/ready.test.ts > fails on a spec over 30 rules, which should be split
Proof: test/ready.test.ts > only warns on vague words, which are often wrong
Proof: test/ready.test.ts > the gate fails on a step that names an unknown rule, as the compile does

### break-caught: A Break counts only when a linked test fails on it

The gate with `--run` SHALL apply each Break of a changed rule, run the linked tests, restore every
byte, and count the Break as caught only when a linked test fails with an assertion, not an error
or a crash.
Proof: test/breaks.test.ts > Breaks in the gate > a Break the linked test catches passes, and every byte is restored
Proof: test/breaks.test.ts > Breaks in the gate > a test that still passes with the bug planted fails its rule
Proof: test/breaks.test.ts > Breaks in the gate > a bug that only crashes the tests is not caught
Proof: test/breaks.test.ts > crashes in JUnit reports > pytest, a TypeError
Proof: test/breaks.test.ts > crashes in JUnit reports > Vitest, a TypeError type
Break: src/breaks/run.ts `test.status === 'failed' && test.crash !== true` -> `test.status === 'failed'`
Risk: high

### breaks-scoped: Only the Breaks of changed rules run

A Break SHALL run only when its spec, its own files or its rule's linked tests changed since the
drift base and no stored result matches their content, or with `--breaks all`; a result that does
not match the current content SHALL leave its rule unverified.
Proof: test/breaks.test.ts > Breaks in the gate > a result is reused while its inputs hold, and a changed test needs a run
Proof: test/breaks.test.ts > Breaks in the gate > a rule unchanged since the base keeps its verdict without running
Proof: test/breaks.test.ts > Breaks in the gate > --breaks all runs a Break whose stored result still holds

### break-stale: A Break whose text no longer occurs fails the gate

A Break whose old text does not occur exactly once in its file, or that touches a test or spec
file, SHALL fail the gate until it is updated, without running anything.
Proof: test/breaks.test.ts > Breaks in the gate > a Break whose text is gone fails as break-stale without running
Proof: test/breaks.test.ts > Breaks in the gate > a Break that plants its bug in a test file is refused

### no-generated-files: Nothing is generated into the repository by default

The gate SHALL check generated output only in a project that keeps it, and `specl init` SHALL not
write it.
Proof: test/no-generated.test.ts > no generated files > the gate passes a project that keeps no generated directory
Proof: test/no-generated.test.ts > no generated files > a project that keeps its generated directory is still checked
Proof: test/no-generated.test.ts > no generated files > two branches that each add a rule conflict only in the spec they both change
Proof: test/agents.test.ts > specl init > AGENT-002: init sets up a repository that passes the gate
Break: src/compile/output.ts `onDisk.length === 0 && !writing` -> `false`

### brief-shows-weakening: brief shows every weakening with old and new

`specl brief` SHALL show each touched rule's old and new wording, and every removed rule, Proof,
Break or example row and every lowered Risk, and the gate SHALL warn on each such weakening even
when a reason is given.
Proof: test/weakening.test.ts > weakening goes to a person > a removed Break, a lowered Risk and a removed rule are weakened warnings
Proof: test/weakening.test.ts > weakening goes to a person > a reason is shown with the weakening and does not silence it
Proof: test/weakening.test.ts > weakening goes to a person > brief shows the old and new wording of a reworded rule
Proof: test/weakening.test.ts > weakening goes to a person > init --owner makes the team a code owner of the specs
Break: src/drift/weakened.ts `now.breaks < before.breaks` -> `false`
Rests on: A reason records a weakening, the owner approves it

### context-rules: context gives the rules for a file and nothing else

`specl context <file>` SHALL print the ID, statement, Proof and Break of each rule that governs
the file, with the decisions it rests on and the open questions of its spec.
Proof: test/context-rules.test.ts > context for a file > gives each rule with its Proof, Break, decisions and the open questions, Break first
Proof: test/context-rules.test.ts > context for a file > --all lists every rule on one line with its status

### import-keeps-ids: import converts a 0.x spec to Markdown and keeps its IDs

`specl import specl` SHALL write a Markdown spec for each TypeScript, YAML or JSON spec that
compiles to the same criteria IDs and the same verdicts.
Proof: test/import-specl.test.ts > import from 0.x > converts a spec to Markdown with the same IDs and verdicts, and no amended drift

## Build order

1. [x] Markdown format: markdown-compiles, near-miss-field, rule-ids
2. [x] Proof links and states: proof-links, proof-miss-names-closest, three-states
3. [x] Ready check: ready-check
4. [x] Breaks in the gate: break-caught, break-stale, breaks-scoped
5. [x] No generated files: no-generated-files
6. [x] Weakening goes to a person: brief-shows-weakening
7. [x] Context for agents: context-rules
8. [x] Import from 0.x: import-keeps-ids

## Open questions

- [ ] Breaks on high-risk rules only, or on every rule? Not blocking: the ready check requires them
      on high-risk rules and allows them anywhere.
- [ ] Markdown as the only authoring format in 1.0? Not blocking for 0.4.0.
