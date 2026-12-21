import { stat, utimes } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createProject, packageIn } from './helpers/project.ts';

const SPEC = [
  'id: pay',
  'title: Pay',
  'scope: [src/pay/**]',
  'criteria:',
  '  - id: PAY-001',
  '    title: Charges the total',
  '    when: an order is paid',
  '    then: the total is charged',
  '    verify: test',
].join('\n');

const CODE = 'exports.charge = (total) => total;\n';
const TEST = [
  "const { charge } = require('../src/pay/pay.js');",
  '// PAY-001',
  'process.exit(charge(5) === 5 ? 0 : 1);',
  '',
].join('\n');

/** A patch that breaks `file` by replacing line `from` with line `to`. */
function patchOf(file: string, from: string, to: string): string {
  return [`--- a/${file}`, `+++ b/${file}`, '@@ -1 +1 @@', `-${from}`, `+${to}`, ''].join('\n');
}

/** The `diff --git` line that starts the part of a patch for `file`. */
const header = (file: string) => [`diff --git a/${file} b/${file}`];

const BUG = patchOf('src/pay/pay.js', CODE.trim(), 'exports.charge = (total) => total + 1;');

async function payProject(test = TEST) {
  return createProject({
    'specs/pay.specl.yaml': SPEC,
    'src/pay/pay.js': CODE,
    'src/other.js': 'exports.other = 1;\n',
    'test/pay.test.js': test,
    'planted/bug.patch': BUG,
  });
}

describe('planted bugs', () => {
  it('PROOF-005: a bug the tests catch passes, and the code is restored byte for byte', async () => {
    const p = await payProject();
    const result = await p.json<{ caught: boolean; files: string[] }>(
      'planted',
      'planted/bug.patch',
      '--criterion',
      'PAY-001',
      '--',
      'node',
      'test/pay.test.js',
    );
    expect(result).toMatchObject({ caught: true, files: ['src/pay/pay.js'], exitCode: 0 });
    expect(await p.read('src/pay/pay.js')).toBe(CODE);
    const text = await p.specl('planted', 'planted/bug.patch', '--', 'node', 'test/pay.test.js');
    expect(text.stdout).toContain('planted bug caught');
  });

  it('PROOF-005: a bug the tests miss fails, and so does a baseline that already fails', async () => {
    const weak = await payProject('// PAY-001\nprocess.exit(0);\n');
    const missed = await weak.specl(
      'planted',
      'planted/bug.patch',
      '--',
      'node',
      'test/pay.test.js',
    );
    expect(missed.code).toBe(1);
    expect(missed.stdout).toContain('planted bug missed');
    expect(await weak.read('src/pay/pay.js')).toBe(CODE);

    const broken = await payProject('// PAY-001\nprocess.exit(1);\n');
    const always = await broken.specl(
      'planted',
      'planted/bug.patch',
      '--',
      'node',
      'test/pay.test.js',
    );
    expect(always.code).toBe(1);
    expect(always.stdout).toContain('fail without the patch');
    expect(always.stdout).not.toContain('planted bug caught');
  });

  it('PROOF-005: a git diff from the repository top is restored in a package, names with spaces too', async () => {
    const repo = await createProject({
      'pkg/specs/pay.specl.yaml': SPEC,
      'pkg/src/pay/pay.js': CODE,
      'pkg/src/pay/my notes.js': 'exports.note = 1;\n',
      'pkg/src/pay/only/gone.js': 'exports.gone = 1;\n',
      'pkg/test/pay.test.js': TEST,
    });
    await repo.commitAll();
    await repo.write({
      'pkg/planted/bug.patch': [
        ...header('pkg/src/pay/my notes.js'),
        '--- a/pkg/src/pay/my notes.js\t',
        '+++ b/pkg/src/pay/my notes.js\t',
        '@@ -1 +1 @@',
        '-exports.note = 1;',
        '+exports.note = 2;',
        ...header('pkg/src/pay/only/gone.js'),
        'deleted file mode 100644',
        '--- a/pkg/src/pay/only/gone.js',
        '+++ /dev/null',
        '@@ -1 +0,0 @@',
        '-exports.gone = 1;',
        ...header('pkg/src/pay/pay.js'),
        ...BUG.split('\n').map((line) =>
          line.replace(' a/src', ' a/pkg/src').replace(' b/src', ' b/pkg/src'),
        ),
      ].join('\n'),
    });
    const pkg = packageIn(repo, 'pkg');
    const result = await pkg.json<{ caught: boolean; files: string[] }>(
      'planted',
      'planted/bug.patch',
      '--criterion',
      'pay_001',
      '--',
      'node',
      'test/pay.test.js',
    );
    expect(result).toMatchObject({
      caught: true,
      files: ['src/pay/my notes.js', 'src/pay/only/gone.js', 'src/pay/pay.js'],
      exitCode: 0,
    });
    expect(await pkg.read('src/pay/pay.js')).toBe(CODE);
    expect(await pkg.read('src/pay/my notes.js')).toBe('exports.note = 1;\n');
    expect(await pkg.read('src/pay/only/gone.js')).toBe('exports.gone = 1;\n');
  });

  it('PROOF-005: the test reports and the file times are left as they were', async () => {
    const reporting = [
      "const fs = require('node:fs');",
      "const { charge } = require('../src/pay/pay.js');",
      '// PAY-001',
      "fs.writeFileSync('reports/junit.xml', charge(5) === 5 ? 'clean run' : 'run with the bug');",
      "fs.writeFileSync('reports/new.xml', 'written by the run');",
      'process.exit(charge(5) === 5 ? 0 : 1);',
      '',
    ].join('\n');
    const p = await payProject(reporting);
    await p.write({
      'specl.config.json': JSON.stringify({ junit: ['reports/*.xml'] }),
      'reports/junit.xml': 'the report before',
    });
    const code = path.join(p.root, 'src/pay/pay.js');
    const earlier = new Date(Date.now() - 60_000);
    await utimes(code, earlier, earlier);
    const { mtimeMs } = await stat(code);
    const result = await p.json<{ caught: boolean }>(
      'planted',
      'planted/bug.patch',
      '--',
      'node',
      'test/pay.test.js',
    );
    expect(result).toMatchObject({ caught: true, exitCode: 0 });
    expect(await p.read('reports/junit.xml')).toBe('the report before');
    expect(await p.exists('reports/new.xml')).toBe(false);
    expect(Math.floor((await stat(code)).mtimeMs)).toBe(Math.floor(mtimeMs));
  });

  it('PROOF-005: a report given with --junit is left as it was too', async () => {
    const reporting = [
      "const fs = require('node:fs');",
      "const { charge } = require('../src/pay/pay.js');",
      '// PAY-001',
      "fs.writeFileSync('out/junit.xml', charge(5) === 5 ? 'clean run' : 'run with the bug');",
      'process.exit(charge(5) === 5 ? 0 : 1);',
      '',
    ].join('\n');
    const p = await payProject(reporting);
    await p.write({ 'out/junit.xml': 'the report before' });
    const result = await p.json<{ caught: boolean }>(
      'planted',
      'planted/bug.patch',
      '--junit',
      'out/*.xml',
      '--',
      'node',
      'test/pay.test.js',
    );
    expect(result).toMatchObject({ caught: true, exitCode: 0 });
    expect(await p.read('out/junit.xml')).toBe('the report before');
  });

  it('PROOF-004: a patch in the tests, in a spec, or outside the criterion scope is refused', async () => {
    const p = await payProject();
    await p.write({
      'planted/test.patch': patchOf(
        'test/pay.test.js',
        'process.exit(charge(5) === 5 ? 0 : 1);',
        'process.exit(1);',
      ).replace('@@ -1 +1 @@', '@@ -3 +3 @@'),
      'planted/spec.patch': patchOf('specs/pay.specl.yaml', 'id: pay', 'id: paid'),
      'planted/other.patch': patchOf('src/other.js', 'exports.other = 1;', 'exports.other = 2;'),
    });
    const command = ['--', 'node', '-e', "require('fs').writeFileSync('ran.txt', '')"];
    for (const patch of ['planted/test.patch', 'planted/spec.patch']) {
      const refused = await p.specl('planted', patch, ...command);
      expect(refused.code).toBe(2);
      expect(refused.stderr).toContain('not in tests or specs');
    }
    const outside = await p.specl(
      'planted',
      'planted/other.patch',
      '--criterion',
      'PAY-001',
      ...command,
    );
    expect(outside.code).toBe(2);
    expect(outside.stderr).toContain('nothing in the scope of PAY-001');
    expect(await p.exists('ran.txt')).toBe(false);
  });
});
