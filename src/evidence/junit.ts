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

/** An exception class named at the start of a message, such as `TypeError: boom`. */
const NAMED = /^([A-Za-z_][\w.$]*(?:Error|Exception))\b/;
/** The exception pytest names on the last line of a failure: `tests/x.py:4: TypeError`. */
const TRAILING = /:\d+:\s*([\w.$]*(?:Error|Exception))\s*$/;

/**
 * The exceptions test frameworks raise for a failed check. Most say "assert"; RSpec
 * (`ExpectationNotMetError`), PHPUnit (`ExpectationFailedException`) and xUnit.net
 * (`Xunit.Sdk.EqualException`) do not.
 */
const ASSERTION = /assert|expectation|^Xunit\.Sdk\./i;

/**
 * The `type` attribute when it names an exception. Some runners write a fixed category there
 * instead (Playwright `FAILURE`, node:test `testCodeFailure`, cargo-nextest `test failure`), which
 * says nothing about the cause, so the message and the text are read instead.
 */
const exceptionType = (type: string | undefined): string | undefined =>
  type && (/(?:Error|Exception)$/.test(type) || ASSERTION.test(type)) ? type : undefined;

/**
 * Whether a failure is a crash rather than a failed assertion (ADR-031): an `<error>`, or a
 * `<failure>` whose type, or the exception its message or text names, is not an assertion error.
 * jest-junit writes no type or message, only the text, which starts with the exception.
 * Go and cargo name no exception; there a panic that does not mention an assertion is a crash.
 */
function isCrash(tag: string, attributes: Record<string, string>, text: string): boolean {
  if (tag === 'error') {
    return true;
  }
  const trimmed = text.trim();
  const named =
    exceptionType(attributes.type) ||
    NAMED.exec(attributes.message ?? '')?.[1] ||
    TRAILING.exec(trimmed.split('\n').at(-1) ?? '')?.[1] ||
    NAMED.exec(trimmed)?.[1];
  if (named) {
    return !ASSERTION.test(named);
  }
  return /\bpanic:|panicked at/.test(text) && !/assert/i.test(text);
}

function applyOutcome(
  testCase: TestCase,
  tag: string,
  attributes: Record<string, string>,
  text: string,
): void {
  if (tag === 'skipped') {
    testCase.status = 'skipped';
  } else {
    testCase.status = 'failed';
    testCase.message = attributes.message ?? testCase.message ?? tag;
    testCase.crash = (testCase.crash ?? true) && isCrash(tag, attributes, text);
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
  // CDATA is kept as escaped text, so a failure's text can be read, and comments are dropped. One
  // pass, left to right, so a `<!--` that a test printed inside CDATA starts no comment.
  const body = xml.replaceAll(
    /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->/g,
    (_, text: string | undefined) =>
      text === undefined
        ? ''
        : text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
  );
  const scan: Scan = { cases: [], suites: [] };
  for (const match of body.matchAll(TAG)) {
    const [whole, slash, name = '', attributeSource = '', selfClosing] = match;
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
      const start = (match.index ?? 0) + whole.length;
      const end = tag.selfClosing ? start : body.indexOf(`</${name}>`, start);
      applyOutcome(
        scan.current,
        name,
        tag.attributes,
        unescape(body.slice(start, Math.max(start, end))),
      );
    }
  }
  return scan.cases;
}
