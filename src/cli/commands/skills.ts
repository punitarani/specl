import { DEFAULT_SKILL_DIRS, installSkills } from '../../adapters/skills.ts';
import { listFlag, type Command } from '../command.ts';

export const skillsCommand: Command = {
  name: 'skills',
  summary: 'Install or update the bundled agent skills in this repository.',
  usage: '[--dir <directory>]...',
  options: { dir: { type: 'string', multiple: true } },
  async run({ project, flags, report }) {
    const directories = listFlag(flags, 'dir');
    const installed = await installSkills(
      project.root,
      directories.length > 0 ? directories : DEFAULT_SKILL_DIRS,
      project.config.command,
    );
    report({ installed }, installed.map((skill) => `installed ${skill}`).join('\n'));
    return 0;
  },
};
