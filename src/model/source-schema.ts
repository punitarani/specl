import { z } from 'zod';
import { specSchema, VERIFY_SHORTHANDS, verifySchema } from './spec.ts';

/** A JSON Schema document, as plain data. */
export type JsonSchema = Record<string, unknown>;

/** The source form also accepts `verify: 'test'`, which Zod models as a preprocess step. */
function allowVerifyShorthand(json: JsonSchema): void {
  const objectForm = { ...json };
  for (const key of Object.keys(json)) {
    delete json[key];
  }
  json.description = objectForm.description;
  delete objectForm.description;
  json.anyOf = [{ enum: [...VERIFY_SHORTHANDS] }, objectForm];
}

/** A Zod schema as JSON Schema; for a spec source, with the `verify` shorthand allowed. */
export function toJsonSchema(schema: z.ZodType, io: 'input' | 'output'): JsonSchema {
  return z.toJSONSchema(schema, {
    io,
    target: 'draft-2020-12',
    override: (context) => {
      if (io === 'input' && context.zodSchema === verifySchema) {
        allowVerifyShorthand(context.jsonSchema as JsonSchema);
      }
    },
  });
}

let sourceSchema: JsonSchema | undefined;

/** The JSON Schema of a spec as people write it. A fresh copy each call, safe to change. */
export function specSourceSchema(): JsonSchema {
  sourceSchema ??= toJsonSchema(specSchema, 'input');
  return structuredClone(sourceSchema);
}
