import { defineSpec } from 'specl';

export default defineSpec({
  id: 'drift',
  title: 'Drift check',
  summary: 'Flags places where code, criteria and tests moved apart in a change.',
  intent: './drift.md',
  scope: ['src/drift/**'],
  criteria: [
    {
      id: 'DRIFT-001',
      title: 'Code that changes without its tests is flagged',
      given: 'a criterion whose scope covers a file',
      when: 'the file changes and neither the criterion nor a test that names it does',
      then: [
        'one "scope" finding per changed file names the file and every criterion that governs it',
        'files outside every scope produce no finding',
      ],
      changeReason:
        'One finding per changed file instead of one per criterion, so one edit gives one warning (review finding C4).',
      verify: 'test',
    },
    {
      id: 'DRIFT-002',
      title: 'Changing code together with its tests is not drift',
      given: 'a criterion whose scope covers a file',
      when: 'the file and a test that names the criterion change together',
      then: 'there is no finding',
      verify: 'test',
    },
    {
      id: 'DRIFT-003',
      title: 'A criterion that changes without its tests is flagged',
      when: 'the statement or verification of a criterion changes and no test that names it does',
      then: 'a "criterion" finding names the criterion',
      verify: 'test',
    },
    {
      id: 'DRIFT-004',
      title: 'An active criterion that changes together with its code is flagged',
      when: 'an active criterion is reworded, removed or made inactive, and code it governs changes in the same diff',
      then: [
        'a "spec-with-code" finding names the criterion and lists the spec and the code files',
        'adding a criterion, or making a draft active, together with its code produces no finding',
        'the finding is left out when the spec change is declared as approved',
      ],
      verify: 'test',
    },
    {
      id: 'DRIFT-005',
      title: 'Each rule can be off, a warning or an error',
      shall:
        'Each drift rule shall be reported as a warning by default, fail the gate when configured as an error, and report nothing when turned off.',
      verify: 'test',
    },
    {
      id: 'DRIFT-006',
      title: 'Drift is measured from where the branch left its base',
      given: 'a base ref from the command line, the configuration or the main branch',
      when: 'drift is checked',
      then: 'the working tree is compared with the merge base of HEAD and that ref',
      verify: 'test',
    },
    {
      id: 'DRIFT-007',
      title: 'A missing base skips the check instead of failing',
      if: 'no base commit can be found',
      shall: 'the drift check shall report a warning that it was skipped, and shall not fail',
      verify: 'test',
    },
    {
      id: 'DRIFT-008',
      title: 'A project inside a larger repository sees only its own changes',
      given: 'a specl project in a subdirectory of a git repository',
      when: 'files inside and outside that directory change',
      then: [
        'a change inside it is reported with a path relative to the project',
        'a change outside it produces no finding',
      ],
      verify: 'test',
    },
    {
      id: 'DRIFT-009',
      title: 'Without a generated index at the base, a changed spec is flagged as a whole',
      given: 'a base commit that holds a spec source but no generated index',
      when: 'that spec source and code it governs change in the same diff',
      then: [
        'a "spec-with-code" finding lists the spec and the code files',
        'a spec file that is new in the diff produces no finding',
      ],
      verify: 'test',
    },
    {
      id: 'DRIFT-010',
      title: 'Amending an active criterion needs a new reason in the spec',
      status: 'draft',
      given: 'a criterion that is active at the base commit',
      when: 'it is removed, made draft or deprecated, reworded, or given a different scope, whether or not any code changed',
      then: [
        'an "amended" finding names the criterion and what changed',
        'the finding fails the gate by default, and --allow-spec-change does not silence it',
        'removing a criterion that was already deprecated at the base produces no finding',
      ],
      verify: 'test',
      links: { adr: ['ADR-007'] },
    },
    {
      id: 'DRIFT-011',
      title: 'A new changeReason in the spec excuses the amendment',
      status: 'draft',
      given: 'an active criterion of the base that was reworded, rescoped or made inactive',
      when: 'its changeReason is set and differs from the one at the base',
      then: [
        'there is no "amended" finding for it',
        'a changeReason left as it was at the base excuses nothing',
      ],
      verify: 'test',
      links: { adr: ['ADR-007'] },
    },
    {
      id: 'DRIFT-012',
      title: 'A new title is reported without making evidence stale',
      status: 'draft',
      when: 'only the title of an active criterion changes',
      then: [
        'a "retitled" finding shows the old and the new title, as a warning by default',
        'the fingerprint, and so the evidence, stays the same',
      ],
      verify: 'test',
      links: { adr: ['ADR-007'] },
    },
  ],
});
