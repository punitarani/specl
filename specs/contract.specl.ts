import { defineSpec } from 'specl';

export default defineSpec({
  id: 'contract',
  title: 'Spec contract and compiler',
  summary:
    'Specs are typed data with stable criterion IDs, compiled to JSON and readable Markdown.',
  intent: './contract.md',
  links: { adr: ['ADR-001', 'ADR-002', 'ADR-003'] },
  scope: [
    'src/model/**',
    'src/compile/**',
    'src/api.ts',
    'src/module-loader.ts',
    'scripts/generate-schema.ts',
  ],
  criteria: [
    {
      id: 'SPEC-001',
      title: 'Every source language compiles to the same contract',
      given: 'the same spec written in TypeScript, in YAML and in JSON',
      when: 'each one is compiled',
      then: 'the three compiled contracts are identical apart from the source path',
      verify: 'test',
    },
    {
      id: 'SPEC-002',
      title: 'An invalid spec is reported with the path of the wrong field',
      if: 'a spec has a field that is missing, misspelled or of the wrong shape',
      shall:
        'the compiler shall fail and name the file, the path of the field and what is expected',
      verify: 'test',
    },
    {
      id: 'SPEC-003',
      title: 'A criterion states exactly one thing',
      if: 'a criterion has no statement, or mixes Given/When/Then, "shall" and free text',
      shall: 'the compiler shall reject the criterion and list the three statement forms',
      verify: 'test',
    },
    {
      id: 'SPEC-004',
      title: 'IDs are unique across the repository',
      if: 'two criteria share an ID, or two specs share an ID',
      shall: 'the compiler shall fail and name the duplicated ID',
      verify: 'test',
    },
    {
      id: 'SPEC-005',
      title: 'A model criterion can only name transitions its machine has',
      if: 'a criterion verified by a model names a machine, state or event that does not exist',
      shall: 'the compiler shall reject it, and in TypeScript the spec shall not type-check either',
      verify: 'test',
    },
    {
      id: 'SPEC-006',
      title: 'Spec files cannot import outside the allowlist',
      if: 'a spec file imports anything other than specl, a relative file or an allowed package',
      shall: 'the compiler shall refuse the file without running any of its code',
      verify: 'test',
      links: { adr: ['ADR-005'] },
    },
    {
      id: 'SPEC-007',
      title: 'Links to documents resolve',
      given: 'a spec that links to a PRD or ADR by document ID, by path or by URL',
      when: 'it is compiled',
      then: [
        'each ID or path is shown as a link to the document in the readable spec',
        'a link to a document that does not exist fails the compile',
      ],
      verify: 'test',
    },
    {
      id: 'SPEC-008',
      title: 'Stale generated files are detected',
      given: 'generated files that are missing, out of date or left over from a removed spec',
      when: 'the compiler runs in check mode',
      then: [
        'it fails and lists each such file without changing anything',
        'in a project that keeps no generated directory, nothing is stale',
      ],
      verify: 'test',
      links: { adr: ['ADR-003', 'ADR-034'] },
      changeReason:
        'ADR-034: generated files are optional, so a project without them is not stale.',
    },
    {
      id: 'SPEC-009',
      title: 'Models from a schema library become JSON Schema',
      given: 'a spec whose models are schemas of a Standard JSON Schema library, or JSON Schema',
      when: 'it is compiled',
      then: 'the compiled contract holds each model as plain JSON Schema',
      verify: 'test',
      links: { adr: ['ADR-001'] },
    },
    {
      id: 'SPEC-010',
      title: 'The readable spec is generated, diagrams included',
      given: 'a spec with a state machine and Given/When/Then criteria',
      when: 'it is compiled',
      then: [
        'the Markdown view shows each criterion with its statement and how it is verified',
        'each machine is shown as a Mermaid state diagram generated from the machine',
      ],
      verify: 'test',
      links: { adr: ['ADR-002'] },
    },
    {
      id: 'SPEC-011',
      title: 'Compiling is deterministic',
      shall:
        'The compiler shall write byte-identical files for identical sources, on any machine and on every run.',
      verify: 'test',
    },
    {
      id: 'SPEC-012',
      title: 'A fingerprint tracks what a criterion demands',
      shall:
        'The fingerprint of a criterion shall change when its statement or its verification changes, and shall not change for any edit to its title, notes, links, scope, status or field order.',
      verify: {
        kind: 'property',
        invariant: 'equal statement and verify give equal fingerprints; different ones differ',
      },
    },
    {
      id: 'SPEC-013',
      title: 'Machine paths reach every state and transition',
      shall:
        'For any machine, the listed paths shall include one path to every reachable state and one through every reachable transition, and following a path from the initial state shall end in its target.',
      verify: { kind: 'property', invariant: 'walking any listed path ends in its target state' },
    },
    {
      id: 'SPEC-014',
      title: 'The published JSON Schemas match the contract',
      shall:
        'The JSON Schema files in the package shall be exactly what the contract definitions generate.',
      verify: 'test',
      links: { adr: ['ADR-001'] },
    },
    {
      id: 'SPEC-015',
      title: 'A project without specs is an error',
      if: 'no spec file matches the configured globs',
      shall:
        'compile and the gate shall fail without writing anything, and shall name the globs and the directory that were searched',
      verify: 'test',
    },
    {
      id: 'SPEC-016',
      title: 'A scope that matches no file is reported',
      when: 'an active criterion has a scope that matches no file in the repository',
      then: 'a "scope-unmatched" warning names the criterion and its globs',
      verify: 'test',
      links: { adr: ['ADR-007'] },
    },
    {
      id: 'SPEC-017',
      title: 'Criterion IDs may be declared in lowercase or with underscores',
      when: 'a spec declares a criterion ID in any case, joined by hyphens or underscores, such as cart-001 or cart_001',
      then: [
        'the compiled contract holds the canonical uppercase, hyphenated form, such as CART-001',
        'every spelling of one ID is the same criterion, so declaring cart_001 and CART-001 is a duplicate',
        'tests and the attest and run commands may name it in any of those spellings',
        'spec IDs may be snake_case as well as kebab-case, such as user_auth',
      ],
      verify: 'test',
      links: { adr: ['ADR-008'] },
    },
    {
      id: 'SPEC-018',
      title: 'A case set can be read from a file the repository already keeps',
      given: 'a case set that names a JSON, YAML or text file, and for JSON or YAML a dotted key',
      when: 'the specs are compiled',
      then: [
        'the criterion requires the cases read from that file, in the contract and the generated views',
        'a YAML value such as 3.10 stays the text 3.10',
      ],
      verify: 'test',
      links: { adr: ['ADR-020'] },
    },
    {
      id: 'SPEC-019',
      title: 'A broken case set is a compile error',
      if: 'a criterion names an unknown case set, both cases and a caseSet, or a set whose file, key or values are missing or not a list',
      shall: 'compiling shall fail with an error that names the criterion or the set',
      verify: 'test',
      links: { adr: ['ADR-020'] },
    },
    {
      id: 'SPEC-020',
      title: 'Labels on a spec apply to each of its criteria',
      when: 'a spec or a criterion has labels',
      then: 'each criterion carries its own labels and its spec labels, in the contract, the index and the generated views',
      verify: 'test',
      links: { adr: ['ADR-022'] },
    },
    {
      id: 'SPEC-021',
      title: 'Compiling writes a schema per spec with its own machine names',
      when: 'a spec with machines is compiled',
      then: [
        'a JSON Schema for that spec is written under the generated directory',
        'it limits a model criterion machine, transition states and events, and machine targets to the names the spec declares',
      ],
      verify: 'test',
      links: { adr: ['ADR-025'] },
    },
  ],
});
