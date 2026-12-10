import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { run, type Backend, type RunOptions } from '../../src/run';
import { failingProgram, program, recursion, type Recursion } from './programs';

const TIMEOUT = 60000;

const outcome = (
  source: string,
  backend: Backend,
  options: RunOptions = {},
) => {
  const streamed: string[] = [];
  const result = run(source, {
    ...options,
    backend,
    output: (text) => streamed.push(text),
  });
  return { streamed, result };
};

const agree = (source: string, options?: RunOptions): void => {
  expect(outcome(source, 'vm', options)).toEqual(
    outcome(source, 'tree', options),
  );
};

const SHORT_BODY_TERMS = 5;

const compare = ({ source, maxCallDepth, terms }: Recursion) => {
  const tree = outcome(source, 'tree', { maxCallDepth });
  const vm = outcome(source, 'vm', { maxCallDepth });
  const treeStoppedEarly =
    terms > SHORT_BODY_TERMS &&
    tree.result.exitCode === 70 &&
    vm.result.exitCode === 0;
  return { tree, vm, treeStoppedEarly };
};

describe('tree-walker against VM', () => {
  it(
    'agrees on random programs',
    () => {
      fc.assert(
        fc.property(program, (source) => agree(source)),
        { numRuns: 1000 },
      );
    },
    TIMEOUT,
  );

  it(
    'agrees on programs that fail while running',
    () => {
      fc.assert(
        fc.property(failingProgram, (source) => agree(source)),
        { numRuns: 500 },
      );
    },
    TIMEOUT,
  );

  it(
    'agrees on where recursion reaches the call depth limit',
    () => {
      fc.assert(
        fc.property(recursion, (sample) => {
          const { tree, vm, treeStoppedEarly } = compare(sample);

          if (treeStoppedEarly) {
            expect(tree.result.errors).toEqual([
              { line: 3, message: 'Stack overflow.' },
            ]);
          } else {
            expect(vm).toEqual(tree);
          }
        }),
        { numRuns: 300 },
      );
    },
    TIMEOUT,
  );
});

describe('generated recursion', () => {
  const sample = () => fc.sample(recursion, 300);

  it(
    'reaches the default call depth limit',
    () => {
      const overLimit = sample().filter(
        ({ source, maxCallDepth }) =>
          maxCallDepth === 200 &&
          run(source, { backend: 'vm', maxCallDepth }).exitCode === 70,
      );

      expect(overLimit).not.toEqual([]);
    },
    TIMEOUT,
  );

  it(
    'has bodies tall enough to stop the tree-walker early',
    () => {
      const early = sample().filter((item) => compare(item).treeStoppedEarly);

      expect(early).not.toEqual([]);
    },
    TIMEOUT,
  );
});

describe('generated programs', () => {
  const sample = () => fc.sample(program, 500);

  const shareOf = (sources: string[], test: (source: string) => boolean) =>
    sources.filter(test).length / sources.length;

  it(
    'run to the end on both backends',
    () => {
      fc.assert(
        fc.property(program, (source) => {
          expect(run(source, { backend: 'tree' }).exitCode).toBe(0);
          expect(run(source, { backend: 'vm' }).exitCode).toBe(0);
        }),
        { numRuns: 500 },
      );
    },
    TIMEOUT,
  );

  it('mostly print several lines', () => {
    const chatty = shareOf(
      sample(),
      (source) => run(source).output.length >= 3,
    );

    expect(chatty).toBeGreaterThan(0.5);
  });

  it.each([
    ['loops', /^for \(/m],
    ['functions', /^fun f_/m],
    ['closures that outlive their function', /var counter_\d+ = make_/],
    ['classes', /^class C_/m],
    ['inheritance', /^class C_\d+ < C_/m],
    ['bound methods', /var bound_/],
    ['early returns', /\) return /],
    ['functions with a wide body', /return n( \+ n){20}/],
  ])('contain %s', (_, pattern) => {
    expect(shareOf(sample(), (source) => pattern.test(source))).toBeGreaterThan(
      0.02,
    );
  });

  it('include failing programs that end with a runtime error', () => {
    const failed = shareOf(
      fc.sample(failingProgram, 200),
      (source) => run(source).exitCode === 70,
    );

    expect(failed).toBeGreaterThan(0.9);
  });
});
