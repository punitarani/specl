import type { TestCase } from '../model/evidence.ts';

const TAG = /<(\/?)([A-Za-z][\w.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
const ATTRIBUTE = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

function unescape(text: string): string {
  return text.replaceAll(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, entity: string) => {
    if (entity.startsWith('#')) {
      const hex = entity[1]?.toLowerCase() === 'x';
      return String.fromCodePoint(Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10));
    }
    return ENTITIES[entity.toLowerCase()] ?? whole;
  });
}

function attributesOf(source: string): Record<string, string> {
  return Object.fromEntries(
    Array.from(source.matchAll(ATTRIBUTE), (match) => [
      match[1] ?? '',
      unescape(match[2] ?? match[3] ?? ''),
    ]),
  );
}

interface Suite {
  name?: string;
  file?: string;
}

function startCase(attributes: Record<string, string>, suite: Suite | undefined): TestCase {
  const seconds = Number(attributes.time);
  const suiteName = attributes.classname ?? suite?.name;
  const file = attributes.file ?? suite?.file;
  return {
    name: attributes.name ?? '',
    status: 'passed',
    ...(suiteName ? { suite: suiteName } : {}),
    ...(file ? { file } : {}),
    ...(Number.isFinite(seconds) ? { durationMs: Math.round(seconds * 1000) } : {}),
  };
}

function applyOutcome(testCase: TestCase, tag: string, attributes: Record<string, string>): void {
  if (tag === 'skipped') {
    testCase.status = 'skipped';
  } else {
    testCase.status = 'failed';
    testCase.message = attributes.message ?? testCase.message ?? tag;
  }
}

const OUTCOME_TAGS = new Set(['failure', 'error', 'skipped']);

interface Scan {
  cases: TestCase[];
  suites: Suite[];
  current?: TestCase;
}

interface Tag {
  name: string;
  closing: boolean;
  selfClosing: boolean;
  attributes: Record<string, string>;
}

function finishCase(scan: Scan): void {
  if (scan.current) {
    scan.cases.push(scan.current);
    scan.current = undefined;
  }
}

function readSuiteTag(scan: Scan, tag: Tag): void {
  if (tag.closing) {
    scan.suites.pop();
  } else if (!tag.selfClosing) {
    scan.suites.push(tag.attributes);
  }
}

function readCaseTag(scan: Scan, tag: Tag): void {
  if (!tag.closing) {
    scan.current = startCase(tag.attributes, scan.suites.at(-1));
  }
  if (tag.closing || tag.selfClosing) {
    finishCase(scan);
  }
}

/**
 * Reads test results from JUnit XML, the one report format nearly every test runner can write.
 * This is a small scanner for that format, not a general XML parser.
 */
export function parseJUnit(xml: string): TestCase[] {
  const body = xml.replaceAll(/<!\[CDATA\[[\s\S]*?\]\]>|<!--[\s\S]*?-->/g, '');
  const scan: Scan = { cases: [], suites: [] };
  for (const [, slash, name = '', attributeSource = '', selfClosing] of body.matchAll(TAG)) {
    const tag: Tag = {
      name,
      closing: slash === '/',
      selfClosing: selfClosing === '/',
      attributes: attributesOf(attributeSource),
    };
    if (name === 'testsuite') {
      readSuiteTag(scan, tag);
    } else if (name === 'testcase') {
      readCaseTag(scan, tag);
    } else if (scan.current && !tag.closing && OUTCOME_TAGS.has(name)) {
      applyOutcome(scan.current, name, tag.attributes);
    }
  }
  return scan.cases;
}
