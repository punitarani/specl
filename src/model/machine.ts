import { z } from 'zod';

const stateSchema = z.strictObject({
  type: z.literal('final').optional().describe('Marks a state the machine ends in.'),
  description: z.string().optional(),
  on: z
    .record(z.string(), z.string())
    .optional()
    .describe('Maps each event this state accepts to the state it leads to.'),
});

/**
 * A flat, deterministic state machine. The shape is a strict subset of an XState v5 machine config,
 * so the same object can be passed to XState's `createMachine`, but it is plain data and needs no
 * runtime library.
 */
export const machineSchema = z.strictObject({
  id: z.string().optional(),
  description: z.string().optional(),
  initial: z.string().describe('The state the machine starts in.'),
  states: z.record(z.string(), stateSchema),
});

export type Machine = z.output<typeof machineSchema>;

export interface Transition {
  from: string;
  event: string;
  to: string;
}

/** A way to reach `target` from the initial state, as the transitions to take in order. */
export interface MachinePath {
  target: string;
  steps: Transition[];
}

/** Every transition of the machine, in the order the states and events are written. */
export function transitionsOf(machine: Machine): Transition[] {
  return Object.entries(machine.states).flatMap(([from, state]) =>
    Object.entries(state.on ?? {}).map(([event, to]) => ({ from, event, to })),
  );
}

/** The shortest path from the initial state to each state that can be reached. */
export function shortestPaths(machine: Machine): MachinePath[] {
  if (!(machine.initial in machine.states)) {
    return [];
  }
  const paths = new Map<string, Transition[]>([[machine.initial, []]]);
  const queue = [machine.initial];
  const transitions = transitionsOf(machine);
  for (let state = queue.shift(); state !== undefined; state = queue.shift()) {
    const steps = paths.get(state) ?? [];
    for (const transition of transitions.filter(({ from }) => from === state)) {
      if (!paths.has(transition.to) && transition.to in machine.states) {
        paths.set(transition.to, [...steps, transition]);
        queue.push(transition.to);
      }
    }
  }
  return Array.from(paths, ([target, steps]) => ({ target, steps }));
}

/**
 * One path per reachable transition: the shortest way to the transition's source state, then the
 * transition itself. Driving every path exercises every transition at least once.
 */
export function transitionPaths(machine: Machine): MachinePath[] {
  const reach = new Map(shortestPaths(machine).map((path) => [path.target, path.steps]));
  return transitionsOf(machine).flatMap((transition) => {
    const prefix = reach.get(transition.from);
    return prefix ? [{ target: transition.to, steps: [...prefix, transition] }] : [];
  });
}

/** Structural mistakes in a machine, as sentences. An empty list means the machine is sound. */
export function machineProblems(machine: Machine): string[] {
  const problems: string[] = [];
  if (!(machine.initial in machine.states)) {
    problems.push(`initial state "${machine.initial}" is not one of its states`);
  }
  for (const { from, event, to } of transitionsOf(machine)) {
    if (!(to in machine.states)) {
      problems.push(`state "${from}" sends event "${event}" to unknown state "${to}"`);
    }
    if (machine.states[from]?.type === 'final') {
      problems.push(`final state "${from}" must not have transitions (event "${event}")`);
    }
  }
  const reachable = new Set(shortestPaths(machine).map((path) => path.target));
  for (const state of Object.keys(machine.states)) {
    if (!reachable.has(state) && machine.initial in machine.states) {
      problems.push(`state "${state}" cannot be reached from "${machine.initial}"`);
    }
  }
  return problems;
}
