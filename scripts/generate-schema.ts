/**
 * Writes the published JSON Schemas in `schema/` from the Zod schemas in `src/model/`.
 * Run `pnpm schema` after changing a model. `pnpm schema:check` fails when the files are stale.
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { configSchema } from '../src/model/config.ts';
import { evidenceSchema } from '../src/model/evidence.ts';
import { specSchema, VERIFY_SHORTHANDS, verifySchema } from '../src/model/spec.ts';
import { workspaceSchema } from '../src/model/workspace.ts';

const SCHEMA_DIR = path.join(import.meta.dirname, '..', 'schema');
const BASE_URL = 'https://unpkg.com/@punitarani/specl/schema';

type JsonSchema = Record<string, unknown>;

interface Published {
  file: string;
  title: string;
  description: string;
  schema: z.ZodType;
  io: 'input' | 'output';
}

const PUBLISHED: Published[] = [
  {
    file: 'spec.schema.json',
    title: 'specl compiled spec',
    description: 'A spec as the compiler writes it: every default filled in, every list a list.',
    schema: specSchema,
    io: 'output',
  },
  {
    file: 'spec.source.schema.json',
    title: 'specl spec source',
    description: 'A spec as people write it in YAML or JSON. Use it for editor completion.',
    schema: specSchema,
    io: 'input',
  },
  {
    file: 'config.schema.json',
    title: 'specl config',
    description: 'The contents of specl.config.json.',
    schema: configSchema,
    io: 'input',
  },
  {
    file: 'workspace.schema.json',
    title: 'specl workspace',
    description: 'The contents of specl.workspace.json: the specl projects of one repository.',
    schema: workspaceSchema,
    io: 'input',
  },
  {
    file: 'evidence.schema.json',
    title: 'specl evidence',
    description: 'The verdict `specl gate` writes to .specl/evidence.json.',
    schema: evidenceSchema,
    io: 'output',
  },
];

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

function render({ file, title, description, schema, io }: Published): string {
  const json = z.toJSONSchema(schema, {
    io,
    target: 'draft-2020-12',
    override: (context) => {
      if (io === 'input' && context.zodSchema === verifySchema) {
        allowVerifyShorthand(context.jsonSchema as JsonSchema);
      }
    },
  });
  const { $schema, ...rest } = json;
  // A source file may name its own schema, so editors can find it.
  const properties =
    io === 'input' && file !== 'evidence.schema.json'
      ? { $schema: { type: 'string' }, ...(rest.properties as JsonSchema) }
      : rest.properties;
  const document = { $schema, $id: `${BASE_URL}/${file}`, title, description, ...rest, properties };
  return `${JSON.stringify(document, null, 2)}\n`;
}

async function isCurrent(file: string, text: string): Promise<boolean> {
  try {
    return (await readFile(file, 'utf8')) === text;
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  const check = process.argv.includes('--check');
  const stale: string[] = [];
  await mkdir(SCHEMA_DIR, { recursive: true });
  for (const published of PUBLISHED) {
    const file = path.join(SCHEMA_DIR, published.file);
    const text = render(published);
    if (await isCurrent(file, text)) {
      continue;
    }
    stale.push(published.file);
    if (!check) {
      await writeFile(file, text);
    }
  }
  if (check && stale.length > 0) {
    console.error(`Stale: ${stale.join(', ')}. Run \`pnpm schema\` and commit the result.`);
    process.exitCode = 1;
    return;
  }
  console.log(stale.length > 0 ? `Wrote ${stale.join(', ')}.` : 'Schemas are current.');
}

await main();
