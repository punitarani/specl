import { defineSpec } from 'specl';

export default defineSpec({
  id: 'workspace',
  title: 'Workspaces',
  summary: 'Several specl projects in one repository, with one index, one gate and unique IDs.',
  intent: './workspace.md',
  links: { adr: ['ADR-019'] },
  scope: ['src/workspace/**', 'src/model/workspace.ts'],
  criteria: [
    {
      id: 'WORK-001',
      title: 'A criterion or spec ID declared in two projects is an error',
      status: 'draft',
      given: 'a specl.workspace.json that lists two projects',
      when: 'both declare the same criterion ID or spec ID, and either project compiles or gates on its own',
      then: 'it fails with "workspace-duplicate-id", naming the other project',
      verify: 'test',
    },
    {
      id: 'WORK-002',
      title: 'Compiling at the root compiles every project and writes a root index',
      status: 'draft',
      when: 'specl compile runs in the directory that holds specl.workspace.json',
      then: [
        'each listed project is compiled into its own generated directory',
        'the workspace index lists every criterion with the project that owns it',
        'a listed directory without a specl config or specs is skipped with a warning',
      ],
      verify: 'test',
    },
    {
      id: 'WORK-003',
      title: 'The root gate passes only when every gated project passes',
      status: 'draft',
      when: 'specl gate runs at the workspace root',
      then: [
        'each project is gated with the same flags and base, and the gate fails if any project fails',
        'with --project only those projects are gated, the others are reported as not gated, and IDs are still checked across all of them',
      ],
      verify: 'test',
    },
    {
      id: 'WORK-004',
      title: 'Context and brief at the root route files to their project',
      status: 'draft',
      when: 'specl context or specl brief runs at the workspace root',
      then: [
        'each file is looked up in the deepest project that holds it',
        'files that no project holds are listed as such',
      ],
      verify: 'test',
    },
  ],
});
