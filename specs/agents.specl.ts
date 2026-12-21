import { defineSpec } from 'specl';

export default defineSpec({
  id: 'agents',
  title: 'Agent adapters and command line',
  summary: 'One-command setup, context lookup, importers and skills for coding agents.',
  intent: './agents.md',
  scope: [
    'src/adapters/**',
    'src/cli/**',
    'src/context.ts',
    'src/scaffold.ts',
    'skills/**',
    'templates/**',
  ],
  criteria: [
    {
      id: 'AGENT-001',
      title: 'Context lists the criteria that govern a file',
      given: 'files named on the command line, or the files changed since the base',
      when: 'the context command runs',
      then: [
        'it lists each criterion whose scope covers one of the files, with its statement',
        'it lists the code files that no criterion governs, leaving out documentation such as Markdown',
        'a statement keeps the casing its author wrote, so an identifier is not capitalized',
      ],
      changeReason:
        'Documentation is no longer listed as ungoverned, and statements keep their casing (review finding C5).',
      verify: 'test',
    },
    {
      id: 'AGENT-002',
      title: 'Init leaves a repository that passes the gate',
      when: 'init runs in a repository without specl',
      then: [
        'the config, a Markdown starter spec, AGENTS.md, CLAUDE.md and the skills exist',
        'nothing is written to the generated directory',
        'the evidence directory is ignored by git',
        'the gate passes',
        'a repository without a package.json gets a JSON config',
      ],
      verify: 'test',
      changeReason:
        'ADR-034: init no longer writes generated files, and the starter spec is a Markdown plan.',
    },
    {
      id: 'AGENT-003',
      title: 'Init never overwrites what a person wrote',
      given: 'a repository where init already ran and files were edited since',
      when: 'init runs again',
      then: [
        'existing config and spec files are unchanged',
        'AGENTS.md keeps its own content and holds the specl block exactly once',
        'existing Claude Code settings are kept and the hook is installed once',
      ],
      verify: 'test',
    },
    {
      id: 'AGENT-004',
      title: 'The package ships three skills that say when to use them',
      shall:
        'The package shall ship the skills specl, specl-setup and specl-review, each with a name, a description that states when to use it, and fewer than 200 lines.',
      changeReason:
        'The 0.4.0 brief: skills shrink toward one. specl-spec, specl-implement and specl-verify become the one specl skill (plan, build, prove).',
      verify: 'test',
    },
    {
      id: 'AGENT-005',
      title: 'The edit hook refuses generated files and attestations',
      given: 'the Claude Code hook is installed',
      when: 'an agent tries to edit a file',
      then: [
        'edits to generated files and attestations are refused with the command to run instead',
        'edits to spec sources are refused only when the repository guards its specs',
        'every other edit is allowed',
      ],
      verify: 'test',
      links: { adr: ['ADR-005'] },
    },
    {
      id: 'AGENT-006',
      title: 'An OpenSpec import keeps IDs when it runs again',
      given: 'OpenSpec specs that were imported before and have changed since',
      when: 'the import runs again',
      then: [
        'scenarios that still exist keep their IDs, status, verification and scope',
        'new scenarios get the next unused numbers',
        'scenarios that are gone are kept as deprecated, so no ID is ever reused',
      ],
      verify: 'test',
    },
    {
      id: 'AGENT-007',
      title: 'A Spec Kit import keeps the numbers of the source',
      given: 'a Spec Kit feature spec with user stories and functional requirements',
      when: 'it is imported',
      then: 'each scenario and requirement becomes a criterion whose ID holds its Spec Kit number',
      verify: 'test',
    },
    {
      id: 'AGENT-008',
      title: 'Scaffold prints a pending test for each unlinked criterion',
      when: 'the scaffold command runs',
      then: [
        'it prints one pending test per criterion that no test names, named by the criterion ID',
        'the pending tests do not satisfy the gate',
      ],
      verify: 'test',
    },
    {
      id: 'AGENT-009',
      title: 'Every reporting command can answer in JSON',
      where: 'the --json flag is given',
      shall: 'every command shall print one JSON document and nothing else on standard output',
      verify: 'test',
    },
    {
      id: 'AGENT-010',
      title: 'An existing XState machine can be reused',
      given: 'an XState v5 machine or machine config that is flat and deterministic',
      when: 'it is converted',
      then: [
        'the spec machine has the same states, events and targets',
        'a nested state or an event with several targets is refused with an explanation',
      ],
      verify: 'test',
      links: { adr: ['ADR-002'] },
    },
    {
      id: 'AGENT-011',
      title: 'Wrong usage exits with 2 and says what to run',
      if: 'the command, a flag or the project setup is wrong',
      shall: 'the command line shall exit with code 2 and print how to correct it',
      verify: 'test',
    },
    {
      id: 'AGENT-013',
      title: 'The configured command is the one specl prints and installs',
      given: 'a config whose command is, for example, "pnpm exec specl"',
      when: 'init writes AGENTS.md and the hook, or a command prints advice',
      then: 'every command shown or installed starts with the configured command',
      verify: 'test',
    },
    {
      id: 'AGENT-014',
      title: 'A brief gives a reviewer everything for one diff',
      given: 'a branch with changes since its base',
      when: 'specl brief runs',
      then: [
        'for each criterion that governs a changed file it shows the statement, rationale, verdict, linked tests with file and line, and linked documents with their status',
        'it lists drift findings and the changed code files no criterion governs',
        'the Markdown stays within the size limit and says what it left out',
      ],
      verify: 'test',
      links: { adr: ['ADR-012'] },
    },
    {
      id: 'AGENT-015',
      title: 'The readable view shows why, what is left out, and decision status',
      when: 'a spec has a rationale, outOfScope, or links to documents with a status in their front matter',
      then: [
        'the generated Markdown shows each of them',
        'an active criterion that rests only on documents that are not accepted gets a "decision-not-accepted" warning',
      ],
      verify: 'test',
      links: { adr: ['ADR-012'] },
    },
    {
      id: 'AGENT-012',
      title: 'A fresh agent can adopt specl from the skills alone',
      status: 'draft',
      text: 'An agent with no prior knowledge of specl sets it up in an empty repository, writes a spec, implements it and passes the strict gate, guided only by the installed skills.',
      verify: {
        kind: 'manual',
        steps: [
          'Create an empty repository with a package.json and install specl',
          'Start a coding agent with the specl skills installed and no other instructions',
          'Ask it to set up specl and build a small feature of your choice',
          'Run `npx specl gate --strict --run` yourself',
        ],
        expected:
          'The agent wrote a spec before the code, the tests carry criterion IDs, and the strict gate passes without the agent editing generated files or attestations.',
      },
    },
  ],
});
