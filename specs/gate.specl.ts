import { defineMachine, defineSpec } from 'specl';

/** What the gate says about a criterion that is verified by a test, as its proof comes and goes. */
const testedCriterion = defineMachine({
  initial: 'unlinked',
  states: {
    unlinked: {
      description: 'No test names the criterion.',
      on: { TEST_NAMED: 'linked' },
    },
    linked: {
      description: 'A test names it. No result has been supplied.',
      on: { TEST_PASSED: 'passed', TEST_FAILED: 'failed', TEST_REMOVED: 'unlinked' },
    },
    failed: {
      description: 'A test that names it failed.',
      on: { TEST_PASSED: 'passed', TEST_REMOVED: 'unlinked' },
    },
    passed: {
      description: 'Every result for it passed.',
      on: { TEST_FAILED: 'failed', TEST_REMOVED: 'unlinked' },
    },
  },
});

export default defineSpec({
  id: 'gate',
  title: 'Traceability gate',
  summary: 'Decides, from sources only, whether every active criterion is proven on this commit.',
  intent: './gate.md',
  links: { adr: ['ADR-004', 'ADR-005'] },
  scope: ['src/gate.ts', 'src/trace/**', 'src/evidence/**'],
  machines: { testedCriterion },
  criteria: [
    {
      id: 'GATE-001',
      title: 'An active criterion without a test fails the gate',
      given: 'an active criterion verified by a test',
      when: 'no test file names its ID',
      then: ['its status is "unlinked"', 'the gate exits with a failure'],
      verify: 'test',
    },
    {
      id: 'GATE-002',
      title: 'A test that names an unknown criterion is reported',
      if: 'a test file names an ID that uses a known prefix but matches no criterion',
      shall: 'the gate shall fail and report the file and line',
      verify: 'test',
    },
    {
      id: 'GATE-003',
      title: 'Underscore IDs link like hyphenated ones',
      given: 'a test named with an underscore ID such as test_CART_001',
      when: 'the gate runs',
      then: 'the test is linked to criterion CART-001',
      verify: 'test',
      links: { adr: ['ADR-004'] },
    },
    {
      id: 'GATE-004',
      title: 'A pending or skipped test is not proof',
      if: 'every test that names a criterion is marked todo or skip, or was skipped by the runner',
      shall: 'the gate shall give the criterion the status "skipped" and fail',
      verify: 'test',
    },
    {
      id: 'GATE-005',
      title: 'Test results decide the status of a linked criterion',
      given: 'a JUnit report',
      when: 'one of the tests that name a criterion failed',
      then: [
        'that criterion is "failed" and the reason names the failing test',
        'criteria whose tests all passed are "passed"',
      ],
      verify: 'test',
    },
    {
      id: 'GATE-006',
      title: 'Strict mode requires proof',
      given: 'a criterion that a test names but that has no test result',
      when: 'the gate runs',
      then: ['the default mode accepts it as "linked"', 'strict mode fails'],
      verify: 'test',
    },
    {
      id: 'GATE-007',
      title: 'Drafts are listed, deprecated criteria are ignored',
      shall:
        'The gate shall report a draft criterion as "draft" without failing, and shall leave a deprecated criterion out of the results.',
      verify: 'test',
    },
    {
      id: 'GATE-008',
      title: 'Stale generated files fail the gate',
      if: 'the committed generated files differ from what the spec sources produce',
      shall: 'the gate shall fail and say to run the compiler',
      verify: 'test',
    },
    {
      id: 'GATE-009',
      title: 'A recipe passes only when every step meets its expectations',
      given: 'a criterion verified by a recipe',
      when: 'its steps are run',
      then: [
        'it is "passed" when every step exits with the expected code and output',
        'it is "failed", with the reason, when a step does not',
        'it is "unverified" while the recipe has not been run',
      ],
      verify: 'test',
    },
    {
      id: 'GATE-010',
      title: 'A recipe result goes stale when its criterion changes',
      given: 'a recorded recipe result',
      when: 'the criterion is changed afterwards',
      then: 'its status is "stale" until the recipe runs again',
      verify: 'test',
    },
    {
      id: 'GATE-011',
      title: 'A manual check counts only when a person attests it',
      given: 'a criterion verified by a manual check',
      when: 'a named person records the result',
      then: [
        'it is "unverified" before any attestation',
        'it is "passed" or "failed" as the person recorded',
        'an attestation without a name is refused',
      ],
      verify: 'test',
    },
    {
      id: 'GATE-012',
      title: 'An attestation goes stale when the criterion or its code changes',
      given: 'a criterion with a passing attestation',
      when: 'the criterion is reworded, or code in its scope changes after the attested commit',
      then: 'its status is "stale"',
      verify: 'test',
    },
    {
      id: 'GATE-013',
      title: 'The gate writes evidence and a readable report',
      when: 'the gate runs',
      then: [
        'a JSON evidence record lists each criterion with its status, reason, links and tests',
        'a Markdown report shows the same verdicts in a table',
      ],
      verify: 'test',
    },
    {
      id: 'GATE-014',
      title: 'The verdict cannot be changed by editing generated files or evidence',
      shall:
        'The gate shall compute every verdict from the spec sources, test files, test results, recipe runs and attestations, and never from generated files or an earlier evidence record.',
      verify: 'test',
      links: { adr: ['ADR-005'] },
    },
    {
      id: 'GATE-015',
      title: 'Status shows the verdicts without failing',
      when: 'the status command runs',
      then: ['it prints the same verdicts as the gate', 'it exits 0 and writes no evidence'],
      verify: 'test',
    },
    {
      id: 'GATE-016',
      title: 'A tested criterion follows its lifecycle',
      text: 'The status of a criterion verified by a test follows the testedCriterion machine as tests are named, pass, fail and are removed.',
      verify: {
        kind: 'model',
        machine: 'testedCriterion',
        transitions: [
          { from: 'unlinked', event: 'TEST_NAMED' },
          { from: 'linked', event: 'TEST_FAILED' },
          { from: 'failed', event: 'TEST_PASSED' },
          { from: 'passed', event: 'TEST_REMOVED' },
          { from: 'linked', event: 'TEST_PASSED' },
        ],
      },
    },
    {
      id: 'GATE-018',
      title: 'One gate covers packages in several languages',
      given:
        'a repository with a TypeScript package and a Python service, each with its own specs, tests and JUnit report',
      when: 'the gate runs at the repository root',
      then: [
        'the criteria of both are judged in one evidence record',
        'installed dependencies and virtual environments are not scanned for criterion IDs',
      ],
      verify: 'test',
    },
    {
      id: 'GATE-019',
      title: 'A recipe output pattern can match one whole line',
      given: 'a recipe step whose stdoutMatches pattern is anchored with ^ and $',
      when: 'the step prints a matching line followed by a newline or other lines',
      then: [
        'the step passes, because ^ and $ match at the start and end of each line',
        'the step fails when no single line matches the pattern',
      ],
      verify: 'test',
    },
    {
      id: 'GATE-020',
      title: 'A passing result older than the code is stale',
      given: 'a criterion proven by a test report or a recipe run',
      when: 'a file in its scope, or a test file that names it, is modified after the result was recorded',
      then: [
        'its status is stale and the reason names the file',
        'a result recorded after the change passes again',
        'nothing is reported stale when the check is turned off in the configuration',
        'a file that git ignores, such as a tool cache, never makes a result stale',
      ],
      verify: 'test',
    },
    {
      id: 'GATE-021',
      title: 'A recipe step is stopped at its timeout',
      when: 'a recipe step runs longer than its timeout, even when it started other processes',
      then: ['the step and everything it started are stopped', 'the step fails as timed out'],
      verify: 'test',
    },
    {
      id: 'GATE-022',
      title: 'Recipe expectations are checked against the whole output',
      shall:
        'The recipe runner shall check stdoutIncludes and stdoutMatches against all the output of a step, and keep only the end of the output in the evidence.',
      verify: 'test',
    },
    {
      id: 'GATE-023',
      title: 'A test name may go on after the ID',
      when: 'a test name has a number or a capitalized word right after the ID, or the word Test right before it as Go requires',
      then: [
        'the test is linked to the criterion with that ID',
        'a name that matches no criterion but uses a known prefix is still reported',
      ],
      verify: 'test',
    },
    {
      id: 'GATE-024',
      title: 'An ID in lowercase links when it names a known criterion',
      status: 'draft',
      when: 'a test file or a test result names a criterion ID in lowercase, such as test_cart_001_adds',
      then: [
        'the test is linked to that criterion and its results count',
        'a lowercase token that names no criterion is never reported as unknown',
        'the pytest scaffold names tests in lowercase',
      ],
      verify: 'test',
      links: { adr: ['ADR-008'] },
    },
    {
      id: 'GATE-017',
      title: 'The built command line starts',
      text: 'The built CLI prints its version and its command list.',
      verify: {
        kind: 'recipe',
        steps: [
          {
            name: 'print the version',
            run: 'node dist/cli.mjs --version',
            expect: { stdoutMatches: '^\\d+\\.\\d+\\.\\d+' },
          },
          {
            name: 'list the commands',
            run: 'node dist/cli.mjs --help',
            expect: { stdoutIncludes: ['compile', 'gate', 'context'] },
          },
        ],
      },
    },
  ],
});
