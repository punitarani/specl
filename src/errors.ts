/** An error whose message is meant for the person or agent running specl. Printed without a stack. */
export class SpeclError extends Error {
  override readonly name = 'SpeclError';
}

export function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
