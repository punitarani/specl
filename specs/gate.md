# Traceability gate

## Who needs this and why

A reviewer needs to know, for each criterion, whether it is proven on this commit. An agent that
wrote the code must not be the one who decides. The gate answers from sources only: the specs, the
test files, the test results, recipe runs and attestations recorded by people.

## What matters

- Every active criterion ends in exactly one status, with a reason a person can act on.
- A link is not proof. Strict mode accepts only a passing test, a passing recipe or a passing
  attestation.
- Proof belongs to the code it was recorded on. A result that is older than the code in the
  criterion's scope, or than the tests that name it, is stale.
- A recipe step can never hang the gate: it is stopped at its timeout with everything it started.
- Nothing an agent writes into generated files or earlier evidence can change the verdict.
- The result is written as JSON for tools and Markdown for pull requests.

## Out of scope

- Running the tests. The repository's own test runner does that and writes JUnit XML.
- Judging test quality (mutation testing, coverage).
