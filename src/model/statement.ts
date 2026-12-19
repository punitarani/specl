import type { Criterion } from './spec.ts';

function clauses(keyword: string, lines: string[] | undefined): string[] {
  return (lines ?? []).map((line, index) => `${index === 0 ? keyword : 'And'} ${line}`);
}

/**
 * Ends with a full stop. The casing is the author's: the first word may be an identifier, such as
 * `decide`, that must not be capitalized.
 */
function sentence(text: string): string {
  const trimmed = text.trim();
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

/** A criterion's statement as plain lines: `Given ...`, `When ...`, `Then ...`, or one sentence. */
export function statementLines(criterion: Criterion): string[] {
  if (criterion.then) {
    return [
      ...clauses('Given', criterion.given),
      ...clauses('When', criterion.when),
      ...clauses('Then', criterion.then),
    ];
  }
  if (criterion.shall) {
    const conditions = [
      criterion.where && `Where ${criterion.where}`,
      criterion.while && `While ${criterion.while}`,
      criterion.when && `When ${criterion.when.join(' and ')}`,
      criterion.if && `If ${criterion.if}`,
    ].filter((condition) => typeof condition === 'string');
    return [sentence([...conditions, criterion.shall].join(', '))];
  }
  return [criterion.text ?? ''];
}
