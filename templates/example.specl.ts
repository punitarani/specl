import { defineMachine, defineSpec } from '@punitarani/specl';

// A starter spec. Replace it with a real capability of your product, or delete it.
// Both criteria are drafts, so the gate passes until you make them active.

const greeting = defineMachine({
  initial: 'waiting',
  states: {
    waiting: { on: { NAME_GIVEN: 'greeted' } },
    greeted: { type: 'final' },
  },
});

export default defineSpec({
  id: 'example',
  title: 'Example: greeting',
  summary: 'Greets a visitor by name.',
  intent: './example.md',
  scope: ['src/greeting/**'],
  machines: { greeting },
  criteria: [
    {
      id: 'EX-001',
      title: 'A named visitor is greeted by name',
      status: 'draft',
      given: 'a visitor named Ada',
      when: 'the visitor gives their name',
      then: 'the greeting reads "Hello, Ada"',
      verify: {
        kind: 'model',
        machine: 'greeting',
        transitions: [{ from: 'waiting', event: 'NAME_GIVEN' }],
      },
    },
    {
      id: 'EX-002',
      title: 'An empty name is refused',
      status: 'draft',
      if: 'the name is empty',
      shall: 'the system shall ask for the name again',
      verify: 'test',
    },
  ],
});
