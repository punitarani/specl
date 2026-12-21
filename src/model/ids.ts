/**
 * The canonical form of a criterion ID, such as `CART-001` or `CHECKOUT-FR-012`: an uppercase
 * prefix, then a number, joined by hyphens. Compiled contracts, evidence and reports use this form.
 */
const CRITERION_ID = /^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*-\d+$/;

/**
 * A criterion ID as a spec may declare it: in any case, with hyphens or underscores, so `CART-001`,
 * `cart-001`, `cart_001` and `CART_001` all declare the same criterion.
 */
export const DECLARED_CRITERION_ID = /^[A-Za-z][A-Za-z0-9]*(?:[-_][A-Za-z0-9]+)*[-_]\d+$/;

/** Spec IDs are lowercase kebab-case or snake_case, such as `checkout`, `user-auth` or `user_auth`. */
export const SPEC_ID = /^[a-z][a-z0-9]*(?:[-_][a-z0-9]+)*$/;

/**
 * The ID of a rule in a Markdown spec: the spec ID, `#`, and a slug, such as
 * `invoices#round-at-total`. Slugs are chosen, not numbered, so two branches never pick the same one.
 */
export const RULE_ID = /^[a-z][a-z0-9]*(?:[-_][a-z0-9]+)*#[a-z0-9]+(?:[-_][a-z0-9]+)*$/;

/**
 * The canonical form of a criterion ID written in any case or with underscores: `cart_001` is
 * `CART-001`. A rule ID (`invoices#round-at-total`) is already canonical and is left as written.
 */
export function canonicalId(id: string): string {
  return id.includes('#') ? id : id.toUpperCase().replaceAll('_', '-');
}

/** Whether an ID is a numbered 0.x criterion ID, the kind a test name can carry. */
export const isNumberedId = (id: string): boolean => CRITERION_ID.test(id);

/**
 * A criterion ID as it may appear inside a test file or a test name. Underscores are accepted in
 * place of hyphens so that languages whose identifiers cannot hold a hyphen (Python, Go, Java) can
 * still carry the ID in a function name, as in `test_CART_001_adds_an_item`. Go requires a test
 * function to start with `Test`, `Benchmark`, `Fuzz` or `Example` and a capital, so the ID may
 * follow one of those words directly: `TestCART_001_AddsAnItem`.
 */
const ID_TOKEN =
  /(?:(?<![A-Za-z0-9])|(?<=\b(?:Test|Benchmark|Fuzz|Example)))[A-Z][A-Z0-9]*(?:[-_][A-Z0-9]+)*[-_]\d+(?![A-Za-z0-9])/g;

/** The part of a criterion ID before its number: `CART` for `CART-001`. */
export function criterionPrefix(id: string): string {
  return id.slice(0, id.lastIndexOf('-'));
}

/** Every token in `text` that is shaped like a criterion ID, normalized to the hyphen form. */
export function findIdTokens(text: string): string[] {
  return Array.from(text.matchAll(ID_TOKEN), (match) => match[0].replaceAll('_', '-'));
}

/**
 * The IDs a token may stand for, longest first. A test name can go on after the ID with more
 * capitals or numbers, as in `test_CART_001_12_items`, where the token reads `CART-001-12`. Each
 * shorter candidate drops the last part, and only candidates shaped like an ID are kept.
 */
export function idCandidates(token: string): string[] {
  const parts = token.split('-');
  return parts
    .map((_, index) => parts.slice(0, parts.length - index).join('-'))
    .filter((candidate) => CRITERION_ID.test(candidate));
}

/** The criterion a token names: the longest candidate that is a known ID, when there is one. */
export function resolveId(token: string, known: ReadonlySet<string>): string | undefined {
  return idCandidates(token).find((candidate) => known.has(candidate));
}

/** An ID-shaped token in any case, such as `test_cart_001` in a Python test name. */
const ANY_CASE_TOKEN =
  /(?<![A-Za-z0-9])[A-Za-z][A-Za-z0-9]*(?:[-_][A-Za-z0-9]+)*[-_]\d+(?![A-Za-z0-9])/g;

/** The longest known ID that starts at `start` in a token's parts, if any. */
function longestAt(parts: readonly string[], start: number, known: ReadonlySet<string>) {
  for (let end = parts.length; end >= start + 2; end -= 1) {
    const candidate = parts.slice(start, end).join('-');
    if (known.has(candidate)) {
      return { id: candidate, end };
    }
  }
  return undefined;
}

/**
 * Every run of a token's parts that is a known ID, longest first from the left, so `test_cart_001`
 * names `CART-001` and `test_cart_001_cart_002` names both.
 */
function knownRuns(parts: readonly string[], known: ReadonlySet<string>): string[] {
  const ids: string[] = [];
  let start = 0;
  while (start < parts.length - 1) {
    const found = longestAt(parts, start, known);
    if (found) {
      ids.push(found.id);
    }
    start = found ? found.end : start + 1;
  }
  return ids;
}

/**
 * The known criteria that `text` names, in any case. Linters such as pep8-naming require lowercase
 * test names, so `test_cart_001_adds` names `CART-001`. Only known IDs count, so ordinary
 * identifiers such as `utf_8` never match and are never reported.
 */
export function findKnownIds(text: string, known: ReadonlySet<string>): string[] {
  const uppercase = findIdTokens(text).flatMap((token) => resolveId(token, known) ?? []);
  const anyCase = Array.from(text.matchAll(ANY_CASE_TOKEN), (match) =>
    knownRuns(match[0].toUpperCase().split(/[-_]/), known),
  ).flat();
  return Array.from(new Set([...uppercase, ...anyCase]));
}
