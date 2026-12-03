import { transitionsOf, type Machine } from '../model/machine.ts';

const RESERVED = new Set(['end', 'state', 'note', 'direction']);

function isPlainName(name: string): boolean {
  return /^[A-Za-z_]\w*$/.test(name) && !RESERVED.has(name);
}

/** Draws a machine as a Mermaid state diagram. The diagram is derived, never authored. */
export function machineDiagram(machine: Machine): string {
  const names = Object.keys(machine.states);
  const alias = (name: string): string => (isPlainName(name) ? name : `s${names.indexOf(name)}`);
  const declarations = names
    .filter((name) => !isPlainName(name))
    .map((name) => `  state ${JSON.stringify(name)} as ${alias(name)}`);
  const transitions = transitionsOf(machine).map(
    ({ from, event, to }) => `  ${alias(from)} --> ${alias(to)}: ${event}`,
  );
  const finals = names
    .filter((name) => machine.states[name]?.type === 'final')
    .map((name) => `  ${alias(name)} --> [*]`);
  return [
    'stateDiagram-v2',
    ...declarations,
    `  [*] --> ${alias(machine.initial)}`,
    ...transitions,
    ...finals,
  ].join('\n');
}
