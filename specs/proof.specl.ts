import { defineSpec } from 'specl';

export default defineSpec({
  id: 'proof',
  title: 'Strength of proof',
  summary:
    'Makes the proof match what a criterion demands: every case, the right tier, the right kind of test.',
  intent: './proof.md',
  links: { adr: ['ADR-009', 'ADR-010', 'ADR-011'] },
  scope: ['src/gate.ts', 'src/evidence/**', 'src/trace/**'],
  criteria: [
    {
      id: 'PROOF-001',
      title: 'Each required case needs its own passing result',
      given: 'a criterion whose verify lists cases',
      when: 'the gate judges it',
      then: [
        'a case counts as covered by a result whose name holds both the ID and the case as a separate word',
        'the criterion passes only when every case has a passing result and none failed',
        'the result lists the status of each case, and a case with no result is "missing"',
        'a criterion with a missing case is "linked", so the strict gate fails',
      ],
      verify: 'test',
      links: { adr: ['ADR-009'] },
    },
    {
      id: 'PROOF-002',
      title: 'A criterion in a slower tier is deferred until that tier runs',
      status: 'draft',
      given: 'tiers listed in the config and a criterion whose verify names one of them',
      when: 'the gate runs without --tier, or with a tier below the criterion',
      then: [
        'its status is "deferred", which does not fail the gate, strict or not',
        'with --tier at or above its tier it is judged like any other criterion',
        'a tier that the config does not list is an error',
      ],
      verify: 'test',
      links: { adr: ['ADR-010'] },
    },
    {
      id: 'PROOF-003',
      title: 'Proof that looks weaker than the criterion is reported',
      status: 'draft',
      given: 'a linked test file in a language specl has markers for',
      when: 'a property criterion is linked to no property test, a model criterion to a test that names none of its events, or a criterion to a test with no assertion',
      then: [
        'a "weak-proof" problem names the criterion, the file and the missing signal, as a warning by default',
        'a file in a language with no markers is never reported',
      ],
      verify: 'test',
      links: { adr: ['ADR-011'] },
    },
  ],
});
