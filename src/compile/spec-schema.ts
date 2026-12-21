import { specSourceSchema, type JsonSchema } from '../model/source-schema.ts';
import type { Spec } from '../model/spec.ts';

const isObject = (value: unknown): value is JsonSchema =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** The object at `keys` under `schema`, or an empty object when the path is not there. */
function at(schema: unknown, ...keys: string[]): JsonSchema {
  let node = schema;
  for (const key of keys) {
    node = isObject(node) ? node[key] : undefined;
  }
  return isObject(node) ? node : {};
}

const enumOf = (names: Iterable<string>) => Array.from(new Set(names)).toSorted();

/** Limits every model `verify` in the schema to this spec's machines, states and events. */
function limitVerify(
  node: unknown,
  names: { machines: string[]; states: string[]; events: string[] },
) {
  if (Array.isArray(node)) {
    for (const item of node) {
      limitVerify(item, names);
    }
    return;
  }
  if (!isObject(node)) {
    return;
  }
  const properties = at(node, 'properties');
  if (isObject(properties.machine) && isObject(properties.transitions)) {
    properties.machine.enum = names.machines;
    const transition = at(properties.transitions, 'items', 'properties');
    at(transition, 'from').enum = names.states;
    at(transition, 'event').enum = names.events;
  }
  for (const value of Object.values(node)) {
    limitVerify(value, names);
  }
}

/** Each declared machine by name, with its `initial` and `on` targets limited to its own states. */
function limitMachines(schema: JsonSchema, spec: Spec): void {
  const machines = at(schema, 'properties', 'machines');
  const shape = at(machines, 'additionalProperties');
  machines.properties = Object.fromEntries(
    Object.entries(spec.machines).map(([name, machine]) => {
      const own = structuredClone(shape);
      const states = enumOf(Object.keys(machine.states));
      at(own, 'properties', 'initial').enum = states;
      at(
        own,
        'properties',
        'states',
        'additionalProperties',
        'properties',
        'on',
        'additionalProperties',
      ).enum = states;
      return [name, own];
    }),
  );
}

/**
 * The JSON Schema of this spec's source, with machine, state and event names limited to the ones
 * it declares, so an editor can complete and check them. Only specs with machines get one.
 */
export function specSchemaFor(spec: Spec): JsonSchema | undefined {
  const machines = Object.values(spec.machines);
  if (machines.length === 0) {
    return undefined;
  }
  const schema = specSourceSchema();
  const states = enumOf(machines.flatMap((machine) => Object.keys(machine.states)));
  const events = enumOf(
    machines.flatMap((machine) =>
      Object.values(machine.states).flatMap((state) => Object.keys(state.on ?? {})),
    ),
  );
  limitVerify(at(schema, 'properties', 'criteria'), {
    machines: enumOf(Object.keys(spec.machines)),
    states,
    events,
  });
  limitMachines(schema, spec);
  const { $schema, ...rest } = schema;
  return {
    $schema,
    title: `specl spec ${spec.id}`,
    description: `The source of spec ${spec.id}, with its own machine, state and event names. Written by specl compile.`,
    ...rest,
    properties: { $schema: { type: 'string' }, ...at(rest, 'properties') },
  };
}
