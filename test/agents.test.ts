import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';
import { fromXState } from '../src/adapters/xstate.ts';
import type { Evidence } from '../src/model/evidence.ts';
import { CART_001, CART_002, cartSpec, createProject, speclWithInput } from './helpers/project.ts';

const REPOSITORY = path.join(import.meta.dirname, '..');

const OPENSPEC = `# Auth Specification

## Purpose
People sign in to reach their account.

## Requirements

### Requirement: Sign in
The system SHALL let a registered person sign in.

#### Scenario: Valid credentials
- **GIVEN** a registered person
- **WHEN** they submit the right password
- **THEN** they reach their account
- **AND** a session starts

#### Scenario: Wrong password
- WHEN they submit a wrong password
- THEN they see an error

### Requirement: Sign out
The system SHALL end the session on sign out.
`;

const SPECKIT = `# Feature Specification: User Auth

## User Scenarios & Testing

### User Story 1 - Sign in (Priority: P1)

**Acceptance Scenarios**:

1. **Given** a registered person, **When** they submit the right password, **Then** they reach their account
2. **Given** a registered person, **When** they submit a wrong password, **Then** they see an error

## Requirements

### Functional Requirements

- **FR-001**: System MUST let a registered person sign in.
- **FR-002**: System MUST lock the account after five wrong passwords.
`;

interface ImportedYaml {
  id: string;
  criteria: { id: string; title: string; status: string; verify: string; when?: string[] }[];
}

describe('context for agents', () => {
  it('AGENT-001: context lists the criteria that govern a file', async () => {
    const elsewhere = CART_002.replace(
      'verify: property',
      'scope: [src/totals/**]\n    verify: property',
    );
    const project = await createProject({
      'specs/cart.specl.yaml': cartSpec([CART_001, elsewhere]),
    });
    const text = await project.specl('context', 'src/cart/add.ts', 'README.md', 'scripts/ship.sh');
    const json = await project.json<{
      files: { file: string; criteria: string[] }[];
      uncovered: string[];
    }>('context', 'src/totals/sum.ts');

    expect(text.stdout).toContain('CART-001  Adding an item shows it in the cart (test)');
    expect(text.stdout).toContain('When the shopper adds an item');
    expect(text.stdout).not.toContain('CART-002');
    expect(text.stdout).toContain('Not governed by any criterion:\n    scripts/ship.sh');
    expect(text.stdout).not.toContain('README.md');
    expect(json.files).toEqual([{ file: 'src/totals/sum.ts', criteria: ['CART-002'] }]);
  });

  it('AGENT-001: a statement keeps the casing its author wrote', async () => {
    const project = await createProject({
      'specs/cart.specl.yaml': cartSpec([
        CART_001.replace(
          'when: the shopper adds an item\n    then: the cart shows one item',
          'shall: decide() shall return the lowest price',
        ),
      ]),
    });
    const text = await project.specl('context', 'src/cart/add.ts');

    expect(text.stdout).toContain('    decide() shall return the lowest price.');
  });

  it('AGENT-001: context --changed uses the files changed since the base', async () => {
    const project = await createProject({
      'specs/cart.specl.yaml': cartSpec(),
      'src/cart/add.ts': 'export const one = 1;\n',
    });
    await project.commitAll();
    await project.write({ 'src/cart/add.ts': 'export const one = 2;\n' });
    const result = await project.specl('context', '--changed');

    expect(result.stdout).toContain('CART-001');
  });
});

describe('specl init', () => {
  it('AGENT-002: init sets up a repository that passes the gate', async () => {
    const project = await createProject({ 'package.json': '{"name":"shop"}' });
    const result = await project.specl('init', '--ci', '--guard');

    expect(result.code).toBe(0);
    for (const file of [
      'specl.config.ts',
      'specs/example.specl.ts',
      'specs/example.md',
      'specs/generated/INDEX.md',
      'specs/generated/example.json',
      'AGENTS.md',
      'CLAUDE.md',
      '.github/workflows/specl.yml',
      '.claude/settings.json',
      '.claude/skills/specl-setup/SKILL.md',
      '.agents/skills/specl-verify/SKILL.md',
    ]) {
      expect(await project.exists(file), file).toBe(true);
    }
    expect(await project.read('.gitignore')).toBe('.specl/\n');
    expect(await project.read('CLAUDE.md')).toBe('@AGENTS.md\n');
    expect((await project.specl('gate')).code).toBe(0);
    expect((await project.specl('compile', '--check')).code).toBe(0);
  });

  it('AGENT-013: init writes the configured command everywhere it installs one', async () => {
    const project = await createProject({
      'specl.config.json': JSON.stringify({ command: 'pnpm exec specl' }),
    });
    await project.specl('init', '--ci', '--guard');
    const written = await Promise.all(
      [
        'AGENTS.md',
        '.claude/settings.json',
        '.github/workflows/specl.yml',
        '.claude/skills/specl-verify/SKILL.md',
        '.agents/skills/specl-implement/SKILL.md',
      ].map((file) => project.read(file)),
    );

    for (const text of written) {
      expect(text).toContain('pnpm exec specl');
      expect(text).not.toMatch(/npx specl[\s`"]/);
    }
    expect(await project.read('.claude/settings.json')).toContain('"pnpm exec specl hook"');
    expect((await project.specl('init', '--guard')).code).toBe(0);
    expect((await project.read('.claude/settings.json')).match(/specl hook/g)).toHaveLength(1);
  });

  it('AGENT-013: advice printed by the gate uses the configured command', async () => {
    const project = await createProject({
      'specl.config.json': JSON.stringify({ command: 'bunx specl' }),
      'specs/cart.specl.yaml': cartSpec([
        `
  - id: CART-001
    title: Checked by a person
    text: A person checks it.
    verify: { kind: manual, steps: [look], expected: it works }`,
      ]),
    });
    await project.specl('compile');
    const evidence = await project.json<Evidence>('gate');

    expect(evidence.results[0]?.reason).toContain('bunx specl attest CART-001');
  });

  it('AGENT-013: a repository without Node tooling runs the scoped package', async () => {
    const project = await createProject({});
    await project.specl('init');

    expect(await project.read('AGENTS.md')).toContain('`npx @punitarani/specl gate`');
  });

  it('AGENT-002: a repository without Node tooling gets YAML and JSON instead', async () => {
    const project = await createProject();
    await project.specl('init', '--skip-skills');

    expect(await project.exists('specl.config.json')).toBe(true);
    expect(await project.exists('specs/example.specl.yaml')).toBe(true);
    expect(await project.exists('.claude/skills')).toBe(false);
    expect((await project.specl('gate')).code).toBe(0);
  });

  it('AGENT-003: running init again changes nothing a person wrote', async () => {
    const project = await createProject({
      'package.json': '{"name":"shop"}',
      'AGENTS.md': '# Shop\n\nUse pnpm.\n',
      '.gitignore': 'node_modules\n',
      '.claude/settings.json': '{"permissions":{"allow":["Bash(pnpm test)"]}}',
    });
    await project.specl('init', '--guard');
    await project.write({ 'specs/example.specl.ts': await project.read('specs/example.specl.ts') });
    const edited = (await project.read('specl.config.ts')).replace('reports/', 'out/');
    await project.write({ 'specl.config.ts': edited });
    const before = await project.read('AGENTS.md');
    await project.specl('init', '--guard');

    const agents = await project.read('AGENTS.md');
    expect(agents).toBe(before);
    expect(agents.startsWith('# Shop\n\nUse pnpm.\n')).toBe(true);
    expect(agents.match(/specl:start/g)).toHaveLength(1);
    expect(await project.read('specl.config.ts')).toBe(edited);
    expect(await project.read('.gitignore')).toBe('node_modules\n.specl/\n');
    const settings = JSON.parse(await project.read('.claude/settings.json'));
    expect(settings.permissions.allow).toEqual(['Bash(pnpm test)']);
    expect(settings.hooks.PreToolUse).toHaveLength(1);
  });

  it('AGENT-004: every bundled skill says what it is and when to use it', async () => {
    const skills = await readdir(path.join(REPOSITORY, 'skills'));
    expect(skills.toSorted()).toEqual([
      'specl-implement',
      'specl-review',
      'specl-setup',
      'specl-spec',
      'specl-verify',
    ]);
    for (const skill of skills) {
      const text = await readFile(path.join(REPOSITORY, 'skills', skill, 'SKILL.md'), 'utf8');
      const frontMatter = parseYaml(text.split('---')[1] ?? '') as Record<string, string>;
      expect(frontMatter.name).toBe(skill);
      expect(frontMatter.description).toMatch(/\. Use (when|before) /);
      expect(text.split('\n').length).toBeLessThan(200);
    }
    const project = await createProject();
    const result = await project.specl('skills', '--dir', 'tools/skills');
    expect(result.stdout).toContain('installed tools/skills/specl-spec');
    expect(await project.exists('tools/skills/specl-spec/reference.md')).toBe(true);
  });

  it('AGENT-005: the guard hook refuses edits to generated files and attestations', async () => {
    const project = await createProject({ 'specs/cart.specl.yaml': cartSpec() });
    const edit = (file: string) =>
      speclWithInput(
        project,
        JSON.stringify({ tool_name: 'Edit', tool_input: { file_path: file } }),
        'hook',
      );

    const generated = await edit(`${project.root}/specs/generated/cart.json`);
    expect(generated.code).toBe(2);
    expect(generated.stderr).toContain('npx specl compile');
    expect((await edit('specs/attestations/CART-020.json')).code).toBe(2);
    expect((await edit('src/cart/add.ts')).code).toBe(0);
    expect((await edit('specs/cart.specl.yaml')).code).toBe(0);
    expect((await speclWithInput(project, 'not json', 'hook')).code).toBe(0);

    await project.write({ 'specl.config.json': '{"guardSpecs":true}' });
    expect((await edit('specs/cart.specl.yaml')).code).toBe(2);
  });
});

describe('importing specs from other tools', () => {
  it('AGENT-006: an OpenSpec import keeps its IDs when it is run again', async () => {
    const project = await createProject({ 'openspec/specs/auth/spec.md': OPENSPEC });
    const first = await project.specl('import', 'openspec');
    expect(first.stdout).toContain('wrote specs/auth.specl.yaml');
    const imported = parseYaml(await project.read('specs/auth.specl.yaml')) as ImportedYaml;

    expect(imported.criteria.map(({ id, title, status }) => [id, title, status])).toEqual([
      ['AUTH-001', 'Sign in: Valid credentials', 'draft'],
      ['AUTH-002', 'Sign in: Wrong password', 'draft'],
      ['AUTH-003', 'Sign out', 'draft'],
    ]);
    expect((await project.specl('compile')).code).toBe(0);

    const activated = (await project.read('specs/auth.specl.yaml'))
      .replace(
        'id: AUTH-002\n    title: "Sign in: Wrong password"\n    status: draft',
        'id: AUTH-002\n    title: "Sign in: Wrong password"\n    status: active\n    rationale: Attackers guess passwords.\n    changeReason: Made active after review.',
      )
      .replace('\ncriteria:', '\noutOfScope: [Single sign-on]\ncriteria:');
    expect(activated).toContain('status: active');
    const changed = OPENSPEC.replace(
      '#### Scenario: Valid credentials',
      '#### Scenario: New device',
    )
      .replace('they see an error', 'they see an error and stay signed out')
      .replace('### Requirement: Sign out', '### Requirement: Reset password');
    await project.write({
      'specs/auth.specl.yaml': activated,
      'openspec/specs/auth/spec.md': changed,
    });
    await project.specl('import', 'openspec');
    const again = parseYaml(await project.read('specs/auth.specl.yaml')) as ImportedYaml;

    expect(again.criteria.map(({ id, title, status }) => [id, title, status])).toEqual([
      ['AUTH-004', 'Sign in: New device', 'draft'],
      ['AUTH-002', 'Sign in: Wrong password', 'active'],
      ['AUTH-005', 'Reset password', 'draft'],
      ['AUTH-001', 'Sign in: Valid credentials', 'deprecated'],
      ['AUTH-003', 'Sign out', 'deprecated'],
    ]);
    expect(again.criteria[1]).toMatchObject({
      then: ['they see an error and stay signed out'],
      rationale: 'Attackers guess passwords.',
      changeReason: 'Made active after review.',
    });
    expect(again).toMatchObject({ outOfScope: ['Single sign-on'] });
    expect((await project.specl('compile')).code).toBe(0);
  });

  it('AGENT-007: a Spec Kit import keeps the numbers the source gives its requirements', async () => {
    const project = await createProject({ 'specs/001-user-auth/spec.md': SPECKIT });
    await project.specl('import', 'speckit', '--status', 'active');
    const imported = parseYaml(await project.read('specs/user-auth.specl.yaml')) as ImportedYaml;

    expect(imported.id).toBe('user-auth');
    expect(imported.criteria.map(({ id, status }) => [id, status])).toEqual([
      ['USERAUTH-US1-1', 'active'],
      ['USERAUTH-US1-2', 'active'],
      ['USERAUTH-FR-001', 'active'],
      ['USERAUTH-FR-002', 'active'],
    ]);
    expect(imported.criteria[0]).toMatchObject({ when: ['they submit the right password'] });
    expect((await project.specl('compile')).code).toBe(0);
    expect((await project.specl('import', 'kiro')).stderr).toContain('Unknown format "kiro"');
  });
});

describe('command line', () => {
  it('AGENT-008: scaffold prints a pending test for each criterion no test names', async () => {
    const project = await createProject({
      'specs/cart.specl.yaml': cartSpec([CART_001, CART_002]),
      'test/cart.test.ts': `it('CART-001: adding an item', () => {});\n`,
    });
    const vitest = await project.specl('scaffold');
    const pytest = await project.specl('scaffold', 'CART-001', '--framework', 'pytest');

    expect(vitest.stdout).toContain('it.todo("CART-002: Totals never go negative");');
    expect(vitest.stdout).toContain('// The system shall never show a total below zero.');
    expect(vitest.stdout).not.toContain('CART-001');
    expect(pytest.stdout).toContain('def test_cart_001():');

    await project.specl('scaffold', '--out', 'test/todo.test.ts');
    const gate = await project.json<{ results: { status: string }[] }>('gate');
    expect(gate.results.map((result) => result.status)).toEqual(['linked', 'skipped']);
    expect((await project.specl('scaffold')).stdout).toContain('Nothing to scaffold');
  });

  it('AGENT-009: every reporting command can answer in JSON', async () => {
    const project = await createProject({
      'specs/cart.specl.yaml': `${cartSpec()}\nmachines:\n  cart:\n    initial: empty\n    states:\n      empty: { on: { ADD: filled } }\n      filled: {}\n`,
      'test/cart.test.ts': `it('CART-001: adding an item', () => {});\n`,
    });
    const commands = [
      ['compile'],
      ['compile', '--check'],
      ['trace'],
      ['gate'],
      ['status'],
      ['run'],
      ['drift'],
      ['context', 'src/cart/add.ts'],
      ['scaffold'],
      ['paths', 'cart'],
      ['skills'],
      ['init', '--skip-skills'],
    ];
    for (const command of commands) {
      const result = await project.specl(...command, '--json');
      expect(() => JSON.parse(result.stdout), command.join(' ')).not.toThrow();
      expect(result.code, command.join(' ')).toBe(0);
    }
  });

  it('AGENT-010: an existing XState machine can be used as a spec machine', () => {
    const config = {
      id: 'order',
      initial: 'cart',
      context: { items: [] },
      states: {
        cart: { on: { CHECKOUT: { target: 'payment', actions: 'reserve' } } },
        payment: {
          description: 'Waiting for the payment provider.',
          on: { PAY_OK: '#order.paid', PAY_FAILED: [{ target: 'cart', guard: 'canRetry' }] },
        },
        paid: { type: 'final' },
      },
    };

    expect(fromXState({ config })).toEqual({
      id: 'order',
      initial: 'cart',
      states: {
        cart: { on: { CHECKOUT: 'payment' } },
        payment: {
          description: 'Waiting for the payment provider.',
          on: { PAY_OK: 'paid', PAY_FAILED: 'cart' },
        },
        paid: { type: 'final' },
      },
    });
    expect(() =>
      fromXState({
        initial: 'a',
        states: { a: { on: { GO: [{ target: 'a' }, { target: 'b' }] } } },
      }),
    ).toThrow(/deterministic/);
    expect(() => fromXState({ initial: 'a', states: { a: { states: {} } } })).toThrow(/flat/);
  });

  it('AGENT-011: a wrong command or flag exits with 2 and says what to run', async () => {
    const project = await createProject();
    const unknown = await project.specl('verify');
    const badFlag = await project.specl('gate', '--fast');
    const noSpecs = await project.specl('trace');
    const noConfig = await project.specl('gate', '--config', 'missing.json');
    const help = await project.specl('gate', '--help');

    expect(unknown.code).toBe(2);
    expect(unknown.stderr).toContain('unknown command "verify"');
    expect(unknown.stderr).toContain('Usage: specl <command>');
    expect(badFlag.code).toBe(2);
    expect(badFlag.stderr).toContain("Unknown option '--fast'");
    expect(noSpecs.code).toBe(2);
    expect(noSpecs.stderr).toContain('No spec files match specs/**');
    expect(noSpecs.stderr).toContain('specl init');
    expect(noConfig.code).toBe(2);
    expect(noConfig.stderr).toContain('Config file missing.json was not found');
    expect(help.stdout).toContain('Usage: specl gate [--strict]');
  });
});
