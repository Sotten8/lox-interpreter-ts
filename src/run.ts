import {
  type CompileError,
  type RuntimeError,
  type RuntimeErrorInfo,
} from './common/errors';
import {
  EXIT_COMPILE_ERROR,
  EXIT_OK,
  EXIT_RUNTIME_ERROR,
} from './common/exit-codes';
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

export type ExitCode = RunResult['exitCode'];

/**
 * The outcome of a run, one variant per exit code: 0 for success, 65 for a
 * syntax or static error (nothing runs, so there is no output), 70 for a
 * runtime error (the output printed before it is kept). Errors are returned as
 * data; the command-line program formats them.
 */
export type RunResult =
  | {
      /**
       * One entry per `print`, possibly with line breaks; empty if the caller
       * passed `RunOptions.output`.
       */
      readonly output: readonly string[];
      readonly errors: readonly [];
      readonly exitCode: typeof EXIT_OK;
    }
  | {
      readonly output: readonly [];
      readonly errors: readonly CompileError[];
      readonly exitCode: typeof EXIT_COMPILE_ERROR;
    }
  | {
      /** The entries printed before the error, as for exit code 0. */
      readonly output: readonly string[];
      readonly errors: readonly [RuntimeErrorInfo];
      readonly exitCode: typeof EXIT_RUNTIME_ERROR;
    };

/**
 * The result of `printAst`: the printed tree of each statement, or the syntax
 * errors that stopped the parser.
 */
export type PrintAstResult =
  | {
      readonly trees: readonly string[];
      readonly errors: readonly [];
      readonly exitCode: typeof EXIT_OK;
    }
  | {
      readonly trees: readonly [];
      readonly errors: readonly CompileError[];
      readonly exitCode: typeof EXIT_COMPILE_ERROR;
    };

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

function checkBackend(backend: Backend | undefined): void {
  if (backend !== undefined && !BACKENDS.includes(backend)) {
    throw new RangeError(`backend must be 'tree' or 'vm', got '${backend}'.`);
  }
}

function scanAndParse(source: string): ParseResult {
  const scanned = scan(source);
  const parsed = parse(scanned.tokens);
  return {
    statements: parsed.statements,
    errors: [...scanned.errors, ...parsed.errors],
  };
}

export function printAst(source: string): PrintAstResult {
  const parsed = scanAndParse(source);

  if (parsed.errors.length > 0) {
    return { trees: [], errors: parsed.errors, exitCode: EXIT_COMPILE_ERROR };
  }

  return {
    trees: parsed.statements.map(printStmt),
    errors: [],
    exitCode: EXIT_OK,
  };
}

export function run(source: string, options: RunOptions = {}): RunResult {
  checkMaxCallDepth(options.maxCallDepth);
  checkBackend(options.backend);
  const parsed = scanAndParse(source);

  if (parsed.errors.length > 0) {
    return { output: [], errors: parsed.errors, exitCode: EXIT_COMPILE_ERROR };
  }

  const resolved = resolve(parsed.statements);

  if (resolved.errors.length > 0) {
    return {
      output: [],
      errors: resolved.errors,
      exitCode: EXIT_COMPILE_ERROR,
    };
  }

  const prepare = BACKEND_PREPARERS[options.backend ?? 'tree'];
  const executable = prepare(parsed.statements, resolved.bindings);

  if (executable.errors.length > 0) {
    return {
      output: [],
      errors: executable.errors,
      exitCode: EXIT_COMPILE_ERROR,
    };
  }

  const output: string[] = [];
  const error = executable.execute(
    options.output ?? ((line) => output.push(line)),
    options.maxCallDepth,
  );

  if (error !== null) {
    const { line, message } = error;
    return {
      output,
      errors: [{ line, message }],
      exitCode: EXIT_RUNTIME_ERROR,
    };
  }

  return { output, errors: [], exitCode: EXIT_OK };
}
