import {
  formatError,
  type CompileError,
  type RuntimeErrorInfo,
} from '../../src/common/errors';
import { run, type ExitCode, type RunOptions } from '../../src/run';

export interface TextResult {
  readonly output: readonly string[];
  readonly errors: readonly string[];
  readonly exitCode: ExitCode;
}

export function runText(source: string, options?: RunOptions): TextResult {
  const result = run(source, options);
  const errors: readonly (CompileError | RuntimeErrorInfo)[] = result.errors;
  return {
    output: result.output,
    errors: errors.map(formatError),
    exitCode: result.exitCode,
  };
}
