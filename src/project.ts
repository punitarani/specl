import path from 'node:path';
import { z } from 'zod';
import { SpeclError, messageOf } from './errors.ts';
import { readTextIfExists } from './fs.ts';
import { configSchema, type Config } from './model/config.ts';
import { importDefault } from './module-loader.ts';

const CONFIG_FILES = [
  'specl.config.ts',
  'specl.config.mts',
  'specl.config.js',
  'specl.config.mjs',
  'specl.config.json',
];

/** A repository specl works on: its root directory and its resolved configuration. */
export interface Project {
  root: string;
  config: Config;
  /** Root-relative path of the config file, when the project has one. */
  configFile?: string;
}

async function findConfigFile(root: string): Promise<string | undefined> {
  for (const file of CONFIG_FILES) {
    if ((await readTextIfExists(path.join(root, file))) !== undefined) {
      return file;
    }
  }
  return undefined;
}

async function readConfig(root: string, file: string): Promise<unknown> {
  try {
    if (file.endsWith('.json')) {
      const { $schema: _pointer, ...config } = JSON.parse(
        (await readTextIfExists(path.join(root, file))) ?? '',
      );
      return config;
    }
    return await importDefault(root, file);
  } catch (cause) {
    throw new SpeclError(`Could not load ${file}: ${messageOf(cause)}`, { cause });
  }
}

/** Loads the project at `root`. A project without a config file gets the defaults. */
export async function loadProject(root: string, configFile?: string): Promise<Project> {
  if (configFile && (await readTextIfExists(path.join(root, configFile))) === undefined) {
    throw new SpeclError(`Config file ${configFile} was not found in ${root}.`);
  }
  const file = configFile ?? (await findConfigFile(root));
  const raw = file ? await readConfig(root, file) : {};
  const parsed = configSchema.safeParse(raw ?? {});
  if (!parsed.success) {
    throw new SpeclError(`Invalid configuration in ${file}:\n${z.prettifyError(parsed.error)}`);
  }
  return { root, config: parsed.data, ...(file ? { configFile: file } : {}) };
}
