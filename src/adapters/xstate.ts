import { SpeclError } from '../errors.ts';
import type { Machine } from '../model/machine.ts';

type Dictionary = Record<string, unknown>;

function isDictionary(value: unknown): value is Dictionary {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** XState targets can be `'paid'`, `'.paid'` or `'#checkout.paid'`. specl keeps the state name. */
function targetName(target: unknown, event: string): string {
  if (typeof target !== 'string') {
    throw new SpeclError(`fromXState: event "${event}" has no target state.`);
  }
  return target.slice(target.lastIndexOf('.') + 1).replace(/^#/, '');
}

function transitionTarget(transition: unknown, event: string): string {
  const candidates = Array.isArray(transition) ? transition : [transition];
  const targets = new Set(
    candidates.map((candidate) =>
      targetName(isDictionary(candidate) ? candidate.target : candidate, event),
    ),
  );
  if (targets.size !== 1) {
    throw new SpeclError(
      `fromXState: event "${event}" leads to several states. specl machines are deterministic; ` +
        'model each guarded branch as its own event.',
    );
  }
  return Array.from(targets).join('');
}

function convertState(name: string, state: unknown): Machine['states'][string] {
  if (!isDictionary(state)) {
    return {};
  }
  if (isDictionary(state.states)) {
    throw new SpeclError(`fromXState: state "${name}" is nested. specl machines are flat.`);
  }
  const on = isDictionary(state.on)
    ? Object.fromEntries(
        Object.entries(state.on).map(([event, transition]) => [
          event,
          transitionTarget(transition, event),
        ]),
      )
    : undefined;
  return {
    ...(state.type === 'final' ? { type: 'final' as const } : {}),
    ...(typeof state.description === 'string' ? { description: state.description } : {}),
    ...(on && Object.keys(on).length > 0 ? { on } : {}),
  };
}

/**
 * Reads an existing XState v5 machine, or its config, into a specl machine. Only what a spec needs
 * is kept: states, events and targets. Actions, guards and context are dropped.
 */
export function fromXState(source: unknown): Machine {
  const config = isDictionary(source) && isDictionary(source.config) ? source.config : source;
  if (!isDictionary(config) || !isDictionary(config.states) || typeof config.initial !== 'string') {
    throw new SpeclError(
      'fromXState: expected an XState machine or config with initial and states.',
    );
  }
  const states = Object.fromEntries(
    Object.entries(config.states).map(([name, state]) => [name, convertState(name, state)]),
  );
  return {
    ...(typeof config.id === 'string' ? { id: config.id } : {}),
    initial: config.initial,
    states,
  };
}
