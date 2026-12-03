import { SpeclError } from '../../errors.ts';
import { shortestPaths, transitionPaths, type MachinePath } from '../../model/machine.ts';
import { requireContract, type Command } from '../command.ts';

function describe(path: MachinePath, initial: string): string {
  const steps = path.steps.map((step) => `--${step.event}--> ${step.to}`);
  return [initial, ...steps].join(' ');
}

export const pathsCommand: Command = {
  name: 'paths',
  summary: 'List paths through a state machine: the input for model-based tests.',
  usage: '<spec-id> [machine]',
  async run({ project, args, report }) {
    const [specId, machineName] = args;
    const contract = await requireContract(project);
    const spec = contract.specs.find((candidate) => candidate.id === specId);
    const name = machineName ?? Object.keys(spec?.machines ?? {})[0];
    const machine = name ? spec?.machines[name] : undefined;
    if (!machine) {
      throw new SpeclError(`Usage: specl paths ${pathsCommand.usage}. No such spec or machine.`);
    }
    const states = shortestPaths(machine);
    const transitions = transitionPaths(machine);
    const text = [
      `Shortest path to each state of ${name}:`,
      ...states.map((path) => `  ${describe(path, machine.initial)}`),
      '',
      'One path per transition (drive all of them to cover every transition):',
      ...transitions.map((path) => `  ${describe(path, machine.initial)}`),
    ].join('\n');
    report({ machine: name, states, transitions }, text);
    return 0;
  },
};
