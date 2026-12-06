import { readFileSync } from 'node:fs';
import {
  formatError,
  type CompileError,
  type RuntimeErrorInfo,
} from './common/errors';
import { printAst, run } from './run';

export type Write = (text: string) => void;

export type WriteBytes = (bytes: Uint8Array) => number;

export function writeAll(write: WriteBytes, text: string): void {
  let rest: Uint8Array = Buffer.from(text);
  while (rest.length > 0) {
    try {
      rest = rest.subarray(write(rest));
    } catch (error) {
      if (!hasCode(error, 'EAGAIN')) {
        throw error;
      }
    }
  }
}

export function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && 'code' in error && error.code === code;
}

export function cli(
  args: readonly string[],
  stdout: Write,
  stderr: Write,
): number {
  const astMode = args[0] === '--ast';
  const vmMode = args[0] === '--vm';
  const [path, ...rest] = astMode || vmMode ? args.slice(1) : args;

  if (
    path === undefined ||
    path === '--ast' ||
    path === '--vm' ||
    rest.length > 0
  ) {
    stderr('Usage: lox [--ast | --vm] <script>\n');
    return 64;
  }

  let source: string;
  try {
    source = readFileSync(path, 'utf8');
  } catch {
    stderr(`Cannot read file '${path}'.\n`);
    return 66;
  }

  const writeLine = (line: string): void => stdout(`${line}\n`);
  if (astMode) {
    const result = printAst(source);
    for (const tree of result.trees) {
      writeLine(tree);
    }
    return report(result, stderr);
  }
  return report(
    run(source, { backend: vmMode ? 'vm' : 'tree', output: writeLine }),
    stderr,
  );
}

function report(
  result: {
    readonly errors: readonly (CompileError | RuntimeErrorInfo)[];
    readonly exitCode: number;
  },
  stderr: Write,
): number {
  for (const error of result.errors) {
    stderr(`${formatError(error)}\n`);
  }
  return result.exitCode;
}
