import { z } from 'zod';

/** `specl.workspace.json`: the projects of a repository that holds more than one. */
export const workspaceSchema = z.strictObject({
  projects: z
    .array(z.string().min(1))
    .min(1)
    .describe(
      'Project directories relative to this file, globs allowed, such as packages/*. Each has its own specl config or specs.',
    ),
  outDir: z
    .string()
    .default('specs/workspace')
    .describe('Where the workspace index is written. Commit this directory.'),
});

export type Workspace = z.output<typeof workspaceSchema>;
