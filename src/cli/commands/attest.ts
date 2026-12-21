import { headCommit } from '../../drift/git.ts';
import { SpeclError } from '../../errors.ts';
import { saveAttestation } from '../../evidence/store.ts';
import type { Attestation } from '../../model/evidence.ts';
import { canonicalId } from '../../model/ids.ts';
import { requireContract, stringFlag, type Command } from '../command.ts';

export const attestCommand: Command = {
  name: 'attest',
  summary: 'Record that a person performed a manual check. Commit the file it writes.',
  usage: '<criterion-id> (--pass | --fail) --by <name> [--note <text>]',
  options: {
    pass: { type: 'boolean' },
    fail: { type: 'boolean' },
    by: { type: 'string' },
    note: { type: 'string' },
  },
  async run({ project, args, flags, report }) {
    const id = args[0] === undefined ? undefined : canonicalId(args[0]);
    const by = stringFlag(flags, 'by') ?? process.env.SPECL_ATTESTOR;
    if (!id || flags.pass === flags.fail || !by) {
      throw new SpeclError(`Usage: specl attest ${attestCommand.usage}`);
    }
    const contract = await requireContract(project);
    const entry = contract.criteria.find((candidate) => candidate.id === id);
    if (entry?.criterion.verify.kind !== 'manual') {
      throw new SpeclError(`${id} is not a criterion verified by a manual check.`);
    }
    const note = stringFlag(flags, 'note');
    const attestation: Attestation = {
      criterion: id,
      fingerprint: entry.fingerprint,
      status: flags.pass === true ? 'passed' : 'failed',
      by,
      at: new Date().toISOString(),
      commit: await headCommit(project.root),
      ...(note ? { note } : {}),
    };
    const file = await saveAttestation(project, attestation);
    report(
      { file, attestation },
      `Recorded ${attestation.status} for ${id} by ${by} in ${file}. Commit this file.`,
    );
    return 0;
  },
};
