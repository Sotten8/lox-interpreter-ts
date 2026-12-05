import fc from 'fast-check';
import { recipes } from './recipes';
import { writeProgram } from './writer';

const statements = fc.array(recipes.stmt, {
  minLength: 1,
  maxLength: 8,
  size: 'max',
});

export const program: fc.Arbitrary<string> = statements.map((list) =>
  writeProgram(list),
);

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

export const recursion: fc.Arbitrary<{ source: string; maxCallDepth: number }> =
  fc
    .record({
      kind: fc.constantFrom(
        ...(Object.keys(RECURSIONS) as (keyof typeof RECURSIONS)[]),
      ),
      depth: fc.nat(12),
      maxCallDepth: fc.integer({ min: 1, max: 12 }),
    })
    .map(({ kind, depth, maxCallDepth }) => ({
      source: RECURSIONS[kind](depth),
      maxCallDepth,
    }));
