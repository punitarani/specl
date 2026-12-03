import packageJson from '../package.json' with { type: 'json' };

export const VERSION: string = packageJson.version;

/**
 * The names a spec or config file may import the authoring API by: `specl`, and the name this
 * package is published under when that differs, such as a scoped `@scope/specl`.
 */
export const AUTHORING_MODULES: readonly string[] = Array.from(
  new Set(['specl', packageJson.name]),
);
