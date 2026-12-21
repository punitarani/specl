import { defineSpec } from 'specl';

export default defineSpec({
  id: 'freshness',
  title: 'Results bound to content',
  summary: 'A test or recipe result counts for the content it ran on, not for file times.',
  intent: './freshness.md',
  links: { adr: ['ADR-018'] },
  scope: ['src/evidence/freshness.ts', 'src/evidence/digest.ts', 'src/cli/commands/record.ts'],
  criteria: [
    {
      id: 'FRESH-001',
      title: 'A recorded result survives a checkout that keeps the bytes',
      status: 'draft',
      given: 'a JUnit report written by a test command run through specl record',
      when: 'a file in a criterion scope or a linked test is rewritten with the same content, so only its modification time changes',
      then: 'the criterion keeps the verdict the report gives it',
      verify: 'test',
      links: { adr: ['ADR-018'] },
    },
    {
      id: 'FRESH-002',
      title: 'A recorded result is stale when what it ran on changed, whatever the file times say',
      status: 'draft',
      given: 'a JUnit report with a specl record next to it',
      when: 'a file in the criterion scope or a test that names it differs from the record, was added or was removed, even if the report is newer than that file',
      then: [
        'a passing criterion is "stale", and the reason names the file',
        'a report with no record, or whose record names another report, is judged by file times as before',
      ],
      verify: 'test',
      links: { adr: ['ADR-018'] },
    },
    {
      id: 'FRESH-003',
      title: 'specl record binds a test run to the content it started on',
      status: 'draft',
      when: 'specl record -- <command> runs a test command',
      then: [
        'it exits with the exit code of the command',
        'next to each JUnit report the command wrote, it writes a record holding the report digest and the digest of each input file when the command started',
        'a file that changed while the command ran is left out of the record',
      ],
      verify: 'test',
      links: { adr: ['ADR-018'] },
    },
    {
      id: 'FRESH-004',
      title: 'A recipe result is judged by the digest of its scope',
      status: 'draft',
      when: 'a recipe ran and the code in its scope is rewritten afterwards',
      then: [
        'the result stays passed when the content is the same',
        'it is "stale" when the content differs',
      ],
      verify: 'test',
      links: { adr: ['ADR-018'] },
    },
  ],
});
