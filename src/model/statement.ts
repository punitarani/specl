import type { Criterion } from './spec.ts';

function clauses(keyword: string, lines: string[] | undefined): string[] {
  return (lines ?? []).map((line, index) => `${index === 0 ? keyword : 'And'} ${line}`);
}

/** Starts with a capital and ends with a full stop, however the author wrote it. */
function sentence(text: string): string {
  const trimmed = text.trim();
  const capitalized = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  return /[.!?]$/.test(capitalized) ? capitalized : `${capitalized}.`;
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
