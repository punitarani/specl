import path from 'node:path';
import type { Contract, CriterionEntry } from '../compile/types.ts';
import { readFiles } from '../fs.ts';
import type { Link } from '../model/evidence.ts';
import { error, warning, type Problem } from '../model/problem.ts';
import type { Project } from '../project.ts';

/** What a test looks like in one language: where a test starts, and what proof looks like. */
interface Markers {
  /** A line that starts a test, so the test that names an ID ends where the next one starts. */
  testStart: RegExp;
  /** A line above a test that belongs to it, such as a decorator or an annotation. */
  attached: RegExp;
  /** A line that opens a group of tests. An ID there names the group, so no claim is made. */
  group: RegExp;
  property: RegExp;
  assertion: RegExp;
  /** An assertion that cannot fail, such as `assert True`. */
  trivial: RegExp;
}

const JAVASCRIPT: Markers = {
  testStart: /^\s*(?:it|test|describe)(?:\.\w+)*\s*\(/,
  attached: /^$/,
  group: /^\s*(?:test\.)?describe(?:\.\w+)*\s*\(/,
  property: /\bfc\.(?:assert|property|asyncProperty)\b|\b(?:it|test)\.prop\b/,
  assertion:
    /\bexpect(?:Type)?\s*\(|\bassert\w*[.(]|\.should\b|\bt\.(?:is|deepEqual|true|false|throws)\(/,
  trivial: /expect\(\s*(?:true|1)\s*\)\.toBe(?:Truthy)?\(\s*(?:true)?\s*\)|assert\(\s*true\s*\)/,
};

/**
 * The languages specl has markers for, by file extension. A file in any other language gets no
 * claim at all, never a failure.
 */
const LANGUAGES: Record<string, Markers> = {
  '.py': {
    testStart: /^\s*(?:async\s+)?def\s+test|^\s*class\s+Test/,
    attached: /^\s*@/,
    group: /^\s*class\s/,
    property: /@given\b|@hypothesis\.given\b|\bhypothesis\.strategies\b/,
    assertion: /\bassert\b|pytest\.raises|self\.assert\w+|\.assert_\w+\(/,
    trivial: /^\s*assert\s+(?:True|1)\s*$/,
  },
  '.go': {
    testStart: /^\s*func\s+(?:Test|Fuzz)/,
    attached: /^$/,
    group: /^$/,
    property: /\brapid\.Check\b|\bquick\.Check\b|\bgopter\b|\bf\.Fuzz\(/,
    assertion:
      /\bt\.(?:Error|Errorf|Fatal|Fatalf|Fail|FailNow)\b|\bassert\.\w+\(|\brequire\.\w+\(|\b(?:Expect|Eventually|Consistently)\(/,
    trivial: /^$/,
  },
  '.rs': {
    testStart: /^\s*(?:pub\s+)?fn\s+\w+|^\s*proptest!/,
    attached: /^\s*#\[/,
    group: /^\s*mod\s/,
    property: /proptest!|#\[(?:proptest|quickcheck)\]|\bquickcheck\(|\bprop_assert\w*!/,
    assertion: /\b(?:prop_)?assert(?:_eq|_ne)?!|\bpanic!/,
    trivial: /assert!\(\s*true\s*\)/,
  },
  '.java': {
    testStart: /^\s*(?:public\s+|private\s+)?void\s+\w+\s*\(/,
    attached: /^\s*@/,
    group: /^\s*(?:public\s+)?class\s/,
    property: /@Property\b|@ForAll\b/,
    assertion: /\bassert\w*\s*\(|\bassertThat\b|\bverify\(/,
    trivial: /assertTrue\(\s*true\s*\)/,
  },
};
for (const extension of ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']) {
  LANGUAGES[extension] = JAVASCRIPT;
}
LANGUAGES['.kt'] = {
  ...(LANGUAGES['.java'] as Markers),
  testStart: /^\s*(?:@\w+(?:\([^)]*\))?\s+)*(?:(?:public|private|internal)\s+)?fun\s/,
};

/**
 * The 0-based index of the declaration of the test that names an ID on the 0-based line `naming`.
 * An ID in an annotation, a decorator or a comment just above a test, such as @DisplayName, names
 * the test declared below it. An ID inside a test, such as in its docstring or on the second line
 * of its call, names the test declared above it. Otherwise the naming line itself starts it.
 */
function declarationOf(lines: readonly string[], naming: number, markers: Markers): number {
  if (markers.testStart.test(lines[naming] ?? '')) {
    return naming;
  }
  let below = naming + 1;
  while (below < lines.length && markers.attached.test(lines[below] ?? '')) {
    below += 1;
  }
  if (markers.testStart.test(lines[below] ?? '')) {
    return below;
  }
  const above = lines.slice(0, naming).findLastIndex((text) => markers.testStart.test(text));
  return above === -1 ? naming : above;
}

/** The lines of the test that names an ID on `line`: its attached lines above, up to the next test. */
function testBlock(lines: readonly string[], line: number, markers: Markers): string[] {
  const declaration = declarationOf(lines, line - 1, markers);
  let start = Math.min(declaration, line - 1);
  while (start > 0 && markers.attached.test(lines[start - 1] ?? '')) {
    start -= 1;
  }
  let end = declaration + 1;
  while (end < lines.length && !markers.testStart.test(lines[end] ?? '')) {
    end += 1;
  }
  return lines.slice(start, end);
}

/** Whether a test block holds an assertion that can fail. */
function asserts(block: readonly string[], markers: Markers): boolean {
  return block.some((text) => markers.assertion.test(text) && !markers.trivial.test(text));
}

/**
 * What all of a criterion's test blocks together lack for its kind: one property test for a
 * property criterion, one mention of an event for a model criterion.
 */
function missingForKind(entry: CriterionEntry, blocks: readonly Block[]): string | undefined {
  const { verify } = entry.criterion;
  const lines = blocks.flatMap((block) => block.lines);
  if (
    verify.kind === 'property' &&
    !blocks.some((b) => b.lines.some((t) => b.markers.property.test(t)))
  ) {
    return 'no property-based test marker, such as @given or fc.assert';
  }
  if (verify.kind === 'model') {
    const events = verify.transitions.map((transition) => transition.event);
    if (!lines.some((text) => events.some((event) => text.includes(event)))) {
      return `no event of machine "${verify.machine}" (${events.join(', ')})`;
    }
  }
  return undefined;
}

/** One linked test, cut out of its file, with the markers of its language. */
interface Block {
  link: Link;
  lines: string[];
  markers: Markers;
}

const AUTOMATED = new Set(['test', 'property', 'model']);

/**
 * Proof that looks weaker than its criterion: a property criterion whose test has no property
 * marker, a model criterion whose test names none of its events, or a test with no real assertion.
 * Heuristics from a table per language, so the default severity only warns.
 */
export async function weakProofProblems(
  project: Project,
  contract: Contract,
  links: ReadonlyMap<string, Link[]>,
): Promise<Problem[]> {
  const severity = project.config.weakProof;
  if (severity === 'off') {
    return [];
  }
  const report = severity === 'error' ? error : warning;
  const linked = contract.criteria.filter(
    (entry) => entry.criterion.status === 'active' && AUTOMATED.has(entry.criterion.verify.kind),
  );
  const files = Array.from(
    new Set(linked.flatMap((entry) => (links.get(entry.id) ?? []).map((l) => l.file))),
  );
  const texts = new Map(
    (await readFiles(project.root, files)).map(({ file, text }) => [file, text.split('\n')]),
  );
  const blocksOf = (entry: CriterionEntry): Block[] =>
    (links.get(entry.id) ?? []).flatMap((link) => {
      const markers = LANGUAGES[path.extname(link.file)];
      const lines = texts.get(link.file);
      if (!markers || !lines || link.pending || markers.group.test(lines[link.line - 1] ?? '')) {
        return [];
      }
      return [{ link, markers, lines: testBlock(lines, link.line, markers) }];
    });
  return linked.flatMap((entry) => {
    const blocks = blocksOf(entry);
    const where = (link: Link) => ({ file: link.file, line: link.line, criterion: entry.id });
    const empty = blocks
      .filter((block) => !asserts(block.lines, block.markers))
      .map((block) =>
        report(
          'weak-proof',
          `The test that names ${entry.id} has no assertion that can fail.`,
          where(block.link),
        ),
      );
    const missing = blocks[0] ? missingForKind(entry, blocks) : undefined;
    const kind =
      missing && blocks[0]
        ? [
            report(
              'weak-proof',
              `The tests that name ${entry.id} have ${missing}.`,
              where(blocks[0].link),
            ),
          ]
        : [];
    return [...kind, ...empty];
  });
}
