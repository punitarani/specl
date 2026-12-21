import path from 'node:path';
import { z } from 'zod';
import type { Contract, CriterionEntry } from '../compile/types.ts';
import { findFiles, readFiles, toJsonText, writeText } from '../fs.ts';
import type { CriterionResult, Evidence } from '../model/evidence.ts';
import { error, warning, type Problem } from '../model/problem.ts';
import type { Project } from '../project.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

const tierRecordSchema = z.strictObject({
  speclTierRecord: z.literal(1),
  tier: z.string(),
  commit: z.string().nullable(),
  at: z.iso.datetime(),
  results: z.array(
    z.strictObject({
      criterion: z.string(),
      status: z.string(),
      fingerprint: z.string(),
      // The cases the run judged. A case set can grow without changing the fingerprint.
      cases: z.array(z.string()).optional(),
    }),
  ),
});

type TierRecord = z.infer<typeof tierRecordSchema>;

type TierResult = TierRecord['results'][number];

/** One judged criterion as a tier record keeps it. */
function recordedResult({ criterion, status, fingerprint, cases }: CriterionResult): TierResult {
  return {
    criterion,
    status,
    fingerprint,
    ...(cases ? { cases: cases.map((result) => result.case) } : {}),
  };
}

/**
 * Where a tier run leaves its record. A run with `--label` judged only some criteria, so it gets a
 * file of its own and never replaces the record of a run that judged the whole tier.
 */
function tierRecordFile(project: Project, tier: string, labels: readonly string[] = []): string {
  const name = [tier, ...labels.toSorted()].join('+');
  return `${project.config.evidenceDir}/tiers/${name}.json`;
}

/** The record a tier run leaves: each criterion it judged, with its status and fingerprint. */
export async function saveTierRecord(
  project: Project,
  tier: string,
  evidence: Evidence,
): Promise<string> {
  const file = tierRecordFile(project, tier, evidence.labels);
  const record: TierRecord = {
    speclTierRecord: 1,
    tier,
    commit: evidence.commit,
    at: evidence.createdAt,
    results: evidence.results
      .filter((result) => result.status !== 'deferred' && result.status !== 'draft')
      .map(recordedResult),
  };
  await writeText(path.join(project.root, file), toJsonText(record));
  return file;
}

/** Every tier record the config points at. A file that is not one is a warning, never a pass. */
async function readTierRecords(project: Project) {
  const patterns = project.config.tierRecords ?? [`${project.config.evidenceDir}/tiers/*.json`];
  const files = await readFiles(project.root, await findFiles(project.root, patterns));
  const records: TierRecord[] = [];
  const problems: Problem[] = [];
  for (const { file, text } of files) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = undefined;
    }
    const result = tierRecordSchema.safeParse(parsed);
    if (result.success) {
      records.push(result.data);
    } else {
      problems.push(warning('tier-record-invalid', `Not a specl tier record.`, { file }));
    }
  }
  return { records, problems };
}

const tierOf = (entry: CriterionEntry): string | undefined =>
  'tier' in entry.criterion.verify ? entry.criterion.verify.tier : undefined;

function maxAgeDays(project: Project, tier: string): number {
  const setting = project.config.tierMaxAgeDays;
  if (typeof setting === 'number') {
    return setting;
  }
  // Own keys only: a tier named `constructor` must not read Object's constructor.
  return (Object.hasOwn(setting, tier) ? setting[tier] : undefined) ?? 7;
}

/** Whether a recorded result passed the criterion as it reads now, with every case it needs now. */
function provesNow(result: TierResult, entry: CriterionEntry): boolean {
  const judged = new Set(result.cases ?? []);
  return (
    result.criterion === entry.id &&
    result.status === 'passed' &&
    result.fingerprint === entry.fingerprint &&
    (entry.cases ?? []).every((name) => judged.has(name))
  );
}

/** When a record of this tier, or of a slower one, last showed the criterion passing as worded now. */
function lastPassed(
  entry: CriterionEntry,
  records: readonly TierRecord[],
  tiers: readonly string[],
) {
  const tier = tierOf(entry) ?? '';
  const times = records
    .filter((record) => tiers.indexOf(record.tier) >= tiers.indexOf(tier))
    .filter((record) => record.results.some((result) => provesNow(result, entry)))
    .map((record) => Date.parse(record.at));
  return times.length > 0 ? Math.max(...times) : undefined;
}

/**
 * Deferred criteria whose tier never showed them passing with their current wording
 * (`tier-unproven`), or whose newest passing record is older than `tierMaxAgeDays`
 * (`tier-overdue`). The status stays `deferred`: a record can only quiet these, never pass a gate.
 */
export async function deferredProofProblems(
  project: Project,
  contract: Contract,
  results: readonly CriterionResult[],
): Promise<Problem[]> {
  const severity = project.config.deferredProof;
  const deferred = new Set(results.filter((r) => r.status === 'deferred').map((r) => r.criterion));
  if (severity === 'off' || deferred.size === 0) {
    return [];
  }
  const report = severity === 'error' ? error : warning;
  const { records, problems } = await readTierRecords(project);
  const now = Date.now();
  const found = contract.criteria
    // A tier the config does not list is already a `tier-unknown` error.
    .filter((entry) => deferred.has(entry.id) && project.config.tiers.includes(tierOf(entry) ?? ''))
    .flatMap((entry) => {
      const tier = tierOf(entry) ?? '';
      const at = lastPassed(entry, records, project.config.tiers);
      const where = { criterion: entry.id, file: entry.source };
      if (at === undefined) {
        const message = `${entry.id} is proven in tier ${tier}, and no record of that tier shows it passing as worded now. Run: ${project.config.command} gate --strict --tier ${tier}`;
        return [report('tier-unproven', message, where)];
      }
      const days = Math.floor((now - at) / DAY_MS);
      return days > maxAgeDays(project, tier)
        ? [
            report(
              'tier-overdue',
              `${entry.id} last passed in tier ${tier} ${days} days ago.`,
              where,
            ),
          ]
        : [];
    });
  return [...problems, ...found];
}
