import {
  formatError,
  type CompileError,
  type RuntimeErrorInfo,
} from '../../src/common/errors';
import type { ExitCode } from '../../src/run';
import type { Expectations } from './expectations';

export interface ActualResult {
  readonly output: readonly string[];
  readonly errors: readonly (CompileError | RuntimeErrorInfo)[];
  readonly exitCode: ExitCode;
}

const MAX_OUTPUT_MISMATCHES = 5;

function show(line: string | undefined): string {
  return line === undefined ? 'nothing' : JSON.stringify(line);
}

function outputMismatches(
  expected: readonly string[],
  actual: readonly string[],
): string[] {
  const length = Math.max(expected.length, actual.length);
  const mismatches: string[] = [];
  for (let index = 0; index < length; index += 1) {
    if (expected[index] !== actual[index]) {
      mismatches.push(
        `Output differs at line ${index + 1}: expected ${show(expected[index])}, got ${show(actual[index])}`,
      );
    }
  }
  if (mismatches.length <= MAX_OUTPUT_MISMATCHES) {
    return mismatches;
  }
  const hidden = mismatches.length - MAX_OUTPUT_MISMATCHES;
  return [
    ...mismatches.slice(0, MAX_OUTPUT_MISMATCHES),
    `... and ${hidden} more`,
  ];
}

function sameItems(left: readonly string[], right: readonly string[]): boolean {
  const sortedLeft = [...left].sort();
  const sortedRight = [...right].sort();
  return (
    sortedLeft.length === sortedRight.length &&
    sortedLeft.every((item, index) => item === sortedRight[index])
  );
}

export function findMismatches(
  expected: Expectations,
  actual: ActualResult,
): string[] {
  const mismatches: string[] = [];

  if (actual.exitCode !== expected.exitCode) {
    mismatches.push(
      `Expected exit code ${expected.exitCode}, got ${actual.exitCode}`,
    );
  }

  const actualLines = actual.output.flatMap((line) => line.split('\n'));
  mismatches.push(...outputMismatches(expected.output, actualLines));

  const { runtimeError } = expected;
  const expectedErrors =
    runtimeError === null
      ? expected.compileErrors
      : [`${runtimeError.message}\n[line ${runtimeError.line}]`];
  const actualErrors = actual.errors.map(formatError);
  if (!sameItems(expectedErrors, actualErrors)) {
    mismatches.push(
      `Expected errors ${JSON.stringify(expectedErrors)}, got ${JSON.stringify(actualErrors)}`,
    );
  }

  return mismatches;
}
