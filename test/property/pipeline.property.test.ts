import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { assertNever } from '../../src/common/assert-never';
import {
  formatError,
  type CompileError,
  type RuntimeErrorInfo,
} from '../../src/common/errors';
import {
  BACKENDS,
  printAst,
  run,
  type PrintAstResult,
  type RunResult,
} from '../../src/run';
import { anySource, RECURSIVE_INIT } from './sources';

const TIMEOUT = 60000;
const MAX_CALL_DEPTH = 20;
const COMPILE_ERROR = /^\[line \d+\] Error[^]*: [^]+$/;
const RUNTIME_ERROR = /^[^]+\n\[line \d+\]$/;

const errorTexts = (result: RunResult | PrintAstResult): string[] => {
  const errors: readonly (CompileError | RuntimeErrorInfo)[] = result.errors;
  return errors.map(formatError);
};

const expectKnownShape = (result: RunResult | PrintAstResult): void => {
  const printed = 'trees' in result ? result.trees : result.output;
  const texts = errorTexts(result);
  switch (result.exitCode) {
    case 0:
      expect(texts).toEqual([]);
      break;
    case 65:
      expect(printed).toEqual([]);
      expect(texts).not.toEqual([]);
      expect(texts.filter((error) => !COMPILE_ERROR.test(error))).toEqual([]);
      break;
    case 70:
      expect(texts).toEqual([expect.stringMatching(RUNTIME_ERROR)]);
      break;
    default:
      assertNever(result);
  }
};

describe('any source text', () => {
  it.each(BACKENDS)(
    'runs or gets a Lox error on %s',
    (backend) => {
      fc.assert(
        fc.property(anySource, (source) => {
          expectKnownShape(
            run(source, { backend, maxCallDepth: MAX_CALL_DEPTH }),
          );
        }),
        { numRuns: 1000, examples: [[RECURSIVE_INIT]] },
      );
    },
    TIMEOUT,
  );

  it(
    'is printed as a tree or gets a compile error',
    () => {
      fc.assert(
        fc.property(anySource, (source) => {
          const result = printAst(source);

          expect(result.exitCode).not.toBe(70);
          expectKnownShape(result);
        }),
        { numRuns: 1000 },
      );
    },
    TIMEOUT,
  );
});

describe('generated source texts', () => {
  const sample = () =>
    fc.sample(anySource, 1000).map((source) => ({
      source,
      result: run(source, { maxCallDepth: MAX_CALL_DEPTH }),
    }));

  const shareOf = (
    test: (item: ReturnType<typeof sample>[number]) => boolean,
  ) => sample().filter(test).length / 1000;

  it.each([0, 65, 70])(
    'often end with exit code %i',
    (exitCode) => {
      expect(
        shareOf(({ result }) => result.exitCode === exitCode),
      ).toBeGreaterThan(0.1);
    },
    TIMEOUT,
  );

  it.each([
    ['superclass calls that run', /return super\.m\(\)/, 0],
    ['recursion through `init`', /class R \{ init\(\) \{ R\(\); \} \}/, 70],
    ['loops that finish', /for \(var k/, 0],
    ['long programs that run', /^[^]{2000,}$/, 0],
    [
      'long chains that run',
      /( - 1){100}|( or false){100}|(\(\)){100}|( else if \(false\) \{\}){100}/,
      0,
    ],
  ])(
    'include %s',
    (_, pattern, exitCode) => {
      expect(
        shareOf(
          ({ source, result }) =>
            result.exitCode === exitCode && pattern.test(source),
        ),
      ).toBeGreaterThan(0);
    },
    TIMEOUT,
  );

  it(
    'include programs over the nesting limits',
    () => {
      expect(
        shareOf(({ result }) =>
          errorTexts(result).some((error) =>
            error.endsWith('Too much nesting.'),
          ),
        ),
      ).toBeGreaterThan(0.05);
    },
    TIMEOUT,
  );
});
