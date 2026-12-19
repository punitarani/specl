/** `npx specl` followed by a space, a quote or a backtick: the command as the bundled texts write it. */
const BUNDLED = /\bnpx specl(?=[\s`"'])/g;

/**
 * Rewrites the command in a text specl writes into a repository, such as a skill or the CI
 * workflow, to the command that repository runs specl with.
 */
export function withCommand(text: string, command: string): string {
  return text.replaceAll(BUNDLED, command);
}
