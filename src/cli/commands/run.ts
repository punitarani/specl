import type { CriterionEntry } from '../../compile/types.ts';
import { headCommit } from '../../drift/git.ts';
import { SpeclError } from '../../errors.ts';
import { recordFileOf } from '../../evidence/digest.ts';
import { currentInputs } from '../../evidence/freshness.ts';
import { runRecipe } from '../../evidence/recipes.ts';
import { saveRecipeResults } from '../../evidence/store.ts';
import type { RecipeResult } from '../../model/evidence.ts';
import { canonicalId } from '../../model/ids.ts';
import { traceProject } from '../../trace/scan.ts';
import { requireContract, type Command } from '../command.ts';

function selectRecipes(all: readonly CriterionEntry[], ids: readonly string[]): CriterionEntry[] {
  if (ids.length === 0) {
    return all.filter(
      ({ criterion }) => criterion.verify.kind === 'recipe' && criterion.status === 'active',
    );
  }
  return ids.map(canonicalId).map((id) => {
    const entry = all.find((candidate) => candidate.id === id);
    if (entry?.criterion.verify.kind !== 'recipe') {
      throw new SpeclError(`${id} is not a criterion verified by a recipe.`);
    }
    return entry;
  });
}

function describe(result: RecipeResult): string {
  const steps = result.steps.map((step) => {
    const detail = step.ok
      ? `${step.durationMs} ms`
      : `${step.failure}\n${step.stdout}${step.stderr}`;
    return `    ${step.ok ? '✓' : '✗'} ${step.name ?? step.run} (${detail.trimEnd()})`;
  });
  return [`${result.ok ? '✓' : '✗'} ${result.criterion}`, ...steps].join('\n');
}

export const runCommand: Command = {
  name: 'run',
  summary: 'Run the recipe of each recipe criterion, or of the ones named, and record the results.',
  usage: '[criterion-id]...',
  async run({ project, args, report }) {
    const contract = await requireContract(project);
    const commit = await headCommit(project.root);
    const { links } = await traceProject(project, contract);
    const { junit } = project.config;
    const inputs = await currentInputs(project, contract, links, [
      ...junit,
      ...junit.map(recordFileOf),
    ]);
    const results: RecipeResult[] = [];
    for (const entry of selectRecipes(contract.criteria, args)) {
      const recorded = Object.fromEntries(inputs.get(entry.id) ?? []);
      results.push(await runRecipe(entry, project.root, commit, recorded));
    }
    await saveRecipeResults(project, results);
    const failed = results.filter((result) => !result.ok).length;
    const summary = `${results.length - failed} of ${results.length} recipes passed.`;
    report({ ok: failed === 0, results }, [...results.map(describe), summary].join('\n'));
    return failed === 0 ? 0 : 1;
  },
};
