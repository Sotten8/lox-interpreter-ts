import {
  formatCompileError,
  formatRuntimeError,
  type CompileError,
  type RuntimeError,
} from './common/errors';
import { compile } from './compiler/compiler';
import { resolve, type Bindings } from './resolver/resolver';
import { Interpreter } from './interpreter/interpreter';
import type { Output } from './runtime/output';
import type { Stmt } from './syntax/ast';
import { printStmt } from './syntax/ast-printer';
import { parse, type ParseResult } from './syntax/parser';
import { scan } from './syntax/scanner';
import { VM } from './vm/vm';

export const BACKENDS = ['tree', 'vm'] as const;

export type Backend = (typeof BACKENDS)[number];

export type ExitCode = 0 | 65 | 70;

export interface RunResult {
  /**
   * One entry per `print`, possibly with line breaks; empty if the caller
   * passed `RunOptions.output`.
   */
  readonly output: readonly string[];
  readonly errors: readonly string[];
  readonly exitCode: ExitCode;
}

export interface RunOptions {
  readonly backend?: Backend;
  readonly maxCallDepth?: number;
  readonly output?: Output;
}

interface Executable {
  readonly errors: readonly CompileError[];
  execute(
    output: Output,
    maxCallDepth: number | undefined,
  ): RuntimeError | null;
}

type Prepare = (statements: readonly Stmt[], bindings: Bindings) => Executable;

const BACKEND_PREPARERS: Record<Backend, Prepare> = {
  tree: (statements, bindings) => ({
    errors: [],
    execute: (output, maxCallDepth) =>
      new Interpreter(output, maxCallDepth).interpret(statements, bindings),
  }),
  vm: (statements) => {
    const { chunk, errors } = compile(statements);
    return {
      errors,
      execute: (output, maxCallDepth) =>
        new VM(output, maxCallDepth).interpret(chunk),
    };
  },
};

function checkMaxCallDepth(depth: number | undefined): void {
  if (depth !== undefined && !(Number.isInteger(depth) && depth > 0)) {
    throw new RangeError(
      `maxCallDepth must be a positive integer, got ${depth}.`,
    );
  }
}

function compileFailure(errors: readonly CompileError[]): RunResult {
  return { output: [], errors: errors.map(formatCompileError), exitCode: 65 };
}

function scanAndParse(source: string): ParseResult {
  const scanned = scan(source);
  const parsed = parse(scanned.tokens);
  return {
    statements: parsed.statements,
    errors: [...scanned.errors, ...parsed.errors],
  };
}

export function printAst(source: string): RunResult {
  const parsed = scanAndParse(source);

  if (parsed.errors.length > 0) {
    return compileFailure(parsed.errors);
  }

  return { output: parsed.statements.map(printStmt), errors: [], exitCode: 0 };
}

export function run(source: string, options: RunOptions = {}): RunResult {
  checkMaxCallDepth(options.maxCallDepth);
  const parsed = scanAndParse(source);

  if (parsed.errors.length > 0) {
    return compileFailure(parsed.errors);
  }

  const resolved = resolve(parsed.statements);

  if (resolved.errors.length > 0) {
    return compileFailure(resolved.errors);
  }

  const prepare = BACKEND_PREPARERS[options.backend ?? 'tree'];
  const executable = prepare(parsed.statements, resolved.bindings);

  if (executable.errors.length > 0) {
    return compileFailure(executable.errors);
  }

  const output: string[] = [];
  const error = executable.execute(
    options.output ?? ((line) => output.push(line)),
    options.maxCallDepth,
  );

  const result: RunResult =
    error !== null
      ? { output, errors: [formatRuntimeError(error)], exitCode: 70 }
      : { output, errors: [], exitCode: 0 };

  return result;
}
