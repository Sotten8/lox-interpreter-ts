import type { Token } from '../syntax/token';

export interface CompileError {
  readonly line: number;
  /** Counted from 1 in UTF-16 code units, so an emoji can take two columns. */
  readonly column: number;
  /** Where the error is, as "at 'x'" or "at end"; empty when it has no place. */
  readonly where: string;
  readonly message: string;
}

export function compileErrorAt(token: Token, message: string): CompileError {
  const where = token.type === 'EOF' ? 'at end' : `at '${token.lexeme}'`;
  return { line: token.line, column: token.column, where, message };
}

export function formatCompileError(error: CompileError): string {
  const where = error.where === '' ? '' : ` ${error.where}`;
  return `[line ${error.line}] Error${where}: ${error.message}`;
}

export interface RuntimeErrorInfo {
  readonly line: number;
  readonly message: string;
}

export class RuntimeError extends Error implements RuntimeErrorInfo {
  readonly line: number;

  constructor(line: number, message: string) {
    super(message);
    this.line = line;
  }
}

export function undefinedVariable(line: number, name: string): RuntimeError {
  return new RuntimeError(line, `Undefined variable '${name}'.`);
}

export function notCallable(line: number): RuntimeError {
  return new RuntimeError(line, 'Can only call functions and classes.');
}

export function wrongArity(
  line: number,
  expected: number,
  actual: number,
): RuntimeError {
  return new RuntimeError(
    line,
    `Expected ${expected} arguments but got ${actual}.`,
  );
}

export function stackOverflow(line: number): RuntimeError {
  return new RuntimeError(line, 'Stack overflow.');
}

export function onlyInstancesHaveProperties(line: number): RuntimeError {
  return new RuntimeError(line, 'Only instances have properties.');
}

export function onlyInstancesHaveFields(line: number): RuntimeError {
  return new RuntimeError(line, 'Only instances have fields.');
}

export function undefinedProperty(line: number, name: string): RuntimeError {
  return new RuntimeError(line, `Undefined property '${name}'.`);
}

export function superclassMustBeClass(line: number): RuntimeError {
  return new RuntimeError(line, 'Superclass must be a class.');
}

export function formatRuntimeError(error: RuntimeErrorInfo): string {
  return `${error.message}\n[line ${error.line}]`;
}

export function formatError(error: CompileError | RuntimeErrorInfo): string {
  return 'column' in error
    ? formatCompileError(error)
    : formatRuntimeError(error);
}
