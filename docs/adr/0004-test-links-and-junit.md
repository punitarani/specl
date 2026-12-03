---
id: ADR-004
title: Tests link to criteria by ID in the test name, results come from JUnit XML
status: accepted
date: 2026-12-02
---

# ADR-004: Linking tests and reading results

## Decision

- A test proves a criterion by carrying its ID in the test name: `it('CART-001: ...')`. Languages
  whose identifiers cannot hold a hyphen use an underscore: `test_CART_001_...`.
- The link is found by scanning test files for ID tokens. No annotations, no plugin per framework.
- Test results are read from JUnit XML, which nearly every runner can write.
- An ID with a known prefix that matches no criterion is an error, which catches typos and links
  left behind.
- A report proves the code it was written for. specl cannot run the tests, so it compares file
  times: when a file in the criterion's scope, or a test file that names it, was modified after the
  report was written, the result is `stale`. Recipe results are treated the same way. Files that
  git ignores are not code and never count, so a cache or a build output cannot do this. The check
  can be turned off with `checkFreshness: false` for pipelines that restore reports from a cache.

## Consequences

- Works with any language and test framework on day one.
- A test must keep the ID in its name. Renaming it away unlinks the criterion and the gate fails.
- File times are a heuristic. They catch the common mistake, an edit after the last test run, and
  do not stop someone who changes file times on purpose. CI, which runs the tests and then the
  gate on a fresh checkout, stays the place where the verdict counts.
- The scan is textual. An ID mentioned in a comment inside a test file counts as a link. Strict
  mode closes the gap, because a link without a passing result named by the same ID is not proof.
