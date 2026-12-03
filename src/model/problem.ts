/** Something specl found wrong. Errors fail a command; warnings are reported and do not. */
export interface Problem {
  severity: 'error' | 'warning';
  /** A stable, kebab-case identifier that tools and agents can match on. */
  code: string;
  message: string;
  /** Root-relative path of the file the problem is in, when there is one. */
  file?: string;
  line?: number;
  criterion?: string;
}

type Where = Pick<Problem, 'file' | 'line' | 'criterion'>;

export function error(code: string, message: string, where: Where = {}): Problem {
  return { severity: 'error', code, message, ...where };
}

export function warning(code: string, message: string, where: Where = {}): Problem {
  return { severity: 'warning', code, message, ...where };
}

export function hasErrors(problems: readonly Problem[]): boolean {
  return problems.some((problem) => problem.severity === 'error');
}
