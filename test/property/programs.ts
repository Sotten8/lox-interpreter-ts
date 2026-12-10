import fc from 'fast-check';
import { DEFAULT_MAX_CALL_DEPTH } from '../../src/runtime/limits';
import { recipes } from './recipes';
import { writeProgram } from './writer';

const statements = fc.array(recipes.stmt, {
  minLength: 1,
  maxLength: 8,
  size: 'max',
});

const wideBody = fc
  .integer({ min: 20, max: 100 })
  .map(
    (terms) =>
      `{\nfun wide(n) { return n${' + n'.repeat(terms)}; }\nprint wide(${terms});\n}`,
  );

const sometimesWide = fc.oneof(
  { arbitrary: fc.constant(''), weight: 4 },
  { arbitrary: wideBody, weight: 1 },
);

export const program: fc.Arbitrary<string> = fc
  .tuple(statements, sometimesWide, fc.nat(8))
  .map(([list, wide, position]) => writeProgram(list, wide, position));

const FAILURES = [
  'print 1 + "x";',
  'print "x" - 1;',
  'print 2 < nil;',
  'print -true;',
  'print missing;',
  'missing = 1;',
  '"text"();',
  'nil.size;',
  'var plain = 1;\nplain.size = missing;',
  'fun two(a, b) {}\ntwo(1);',
  'class Empty {}\nprint Empty().absent;',
  'class Bare {}\nBare(1);',
  'var NotAClass = 1;\nclass Sub < NotAClass {}',
  'class Base {}\nclass Heir < Base { f() { return super.g(); } }\nHeir().f();',
  'fun forever() { forever(); }\nforever();',
  '{\nfun late() { return other; }\nlate();\nvar other = 1;\n}',
  'print 1\n+\n"x";',
  'print -\ntrue;',
  'fun pair(a, b) {}\npair(\n1\n);',
  'nil\n.size;',
  'var flat = 1;\nflat\n.size =\n2;',
] as const;

export const failingProgram: fc.Arbitrary<string> = fc
  .tuple(statements, fc.constantFrom(...FAILURES), fc.nat(8))
  .map(([list, failure, position]) => writeProgram(list, failure, position));

const RECURSIONS = {
  function: (depth: number) =>
    `fun down(n) {\nif (n > 0) down(n - 1);\nprint n;\n}\ndown(${depth});`,
  method: (depth: number) =>
    `class Walker {\nwalk(n) {\nif (n > 0) this.walk(n - 1);\nprint n;\n}\n}\nWalker().walk(${depth});`,
  initializer: (depth: number) =>
    `class Nest {\ninit(n) {\nif (n > 0) Nest(n - 1);\nprint n;\n}\n}\nNest(${depth});`,
  inherited: (depth: number) =>
    `class A {\nstep(n) {\nif (n > 0) this.step(n - 1);\n}\n}\nclass B < A {\nstep(n) {\nprint n;\nsuper.step(n);\n}\n}\nB().step(${depth});`,
  mutual: (depth: number) =>
    `fun even(n) {\nif (n == 0) return true;\nreturn odd(n - 1);\n}\nfun odd(n) {\nif (n == 0) return false;\nreturn even(n - 1);\n}\nprint even(${depth});`,
} as const;

const tallSum = (depth: number, terms: number): string =>
  `fun total(n) {\nif (n == 0) return 0;\nreturn total(n - 1)${' + n'.repeat(terms)};\n}\nprint total(${depth});`;

const shape = fc.oneof(
  {
    arbitrary: fc.record({
      kind: fc.constantFrom(
        ...(Object.keys(RECURSIONS) as (keyof typeof RECURSIONS)[]),
      ),
      terms: fc.constant(0),
    }),
    weight: 2,
  },
  {
    arbitrary: fc.record({
      kind: fc.constant('sum' as const),
      terms: fc.integer({ min: 0, max: 100 }),
    }),
    weight: 1,
  },
);

export interface Recursion {
  readonly source: string;
  readonly maxCallDepth: number;
  readonly terms: number;
}

export const recursion: fc.Arbitrary<Recursion> = fc
  .record({
    shape,
    depth: fc.oneof(fc.nat(12), fc.integer({ min: 0, max: 210 })),
    maxCallDepth: fc.oneof(
      fc.integer({ min: 1, max: 12 }),
      fc.constant(DEFAULT_MAX_CALL_DEPTH),
    ),
  })
  .map(({ shape: { kind, terms }, depth, maxCallDepth }) => ({
    source: kind === 'sum' ? tallSum(depth, terms) : RECURSIONS[kind](depth),
    maxCallDepth,
    terms,
  }));
