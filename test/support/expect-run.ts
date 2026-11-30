import { expect } from 'vitest';
import { run, type Backend } from '../../src/run';

export function expectOutput(
  backend: Backend,
  source: string,
  output: readonly string[],
): void {
  expect(run(source, { backend })).toEqual({
    output,
    errors: [],
    exitCode: 0,
  });
}

export function expectRuntimeError(
  backend: Backend,
  source: string,
  line: number,
  message: string,
): void {
  expect(run(source, { backend })).toMatchObject({
    errors: [`${message}\n[line ${line}]`],
    exitCode: 70,
  });
}
