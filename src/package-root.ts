import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The directory of the installed specl package, where `skills/` and `templates/` live. Found by
 * walking up from this file, so it works from source and from the bundled build alike.
 */
export function packageRoot(): string {
  let directory = path.dirname(fileURLToPath(import.meta.url));
  while (!existsSync(path.join(directory, 'skills'))) {
    const parent = path.dirname(directory);
    if (parent === directory) {
      throw new Error('Could not locate the specl package directory.');
    }
    directory = parent;
  }
  return directory;
}
