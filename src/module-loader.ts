import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createJiti } from 'jiti';
import * as api from './api.ts';
import { fromXState } from './adapters/xstate.ts';
import { SpeclError } from './errors.ts';
import { AUTHORING_MODULES } from './version.ts';

/**
 * What `import ... from 'specl'` resolves to inside a spec or config file. It is the authoring API
 * of the running CLI, so specs load even when specl is run through `npx` without being installed,
 * and spec files cannot reach the rest of the library.
 */
const authoringModule = { ...api, fromXState };

/**
 * True inside an executable built with `bun build --compile`. It carries no TypeScript compiler
 * for jiti, so a TypeScript spec or config cannot load there.
 */
const STANDALONE = import.meta.url.includes('/$bunfs/');

/**
 * Imports a TypeScript or JavaScript module from the project and returns its default export.
 * Nothing is cached, so a second call sees edits made since the first.
 */
export async function importDefault(root: string, file: string): Promise<unknown> {
  try {
    return await loadModule(root, file);
  } catch (cause) {
    if (STANDALONE) {
      throw new SpeclError(
        `This standalone specl reads YAML and JSON specs and configs only. For ${path.basename(file)}, run it with Node or Bun: npx @punitarani/specl`,
        { cause },
      );
    }
    throw cause;
  }
}

function loadModule(root: string, file: string): Promise<unknown> {
  const jiti = createJiti(pathToFileURL(path.join(root, 'specl.config.ts')).href, {
    fsCache: false,
    moduleCache: false,
    virtualModules: Object.fromEntries(AUTHORING_MODULES.map((name) => [name, authoringModule])),
  });
  return jiti.import(path.resolve(root, file), { default: true });
}
