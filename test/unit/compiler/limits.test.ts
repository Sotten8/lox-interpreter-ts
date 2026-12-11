import { describe, expect, it } from 'vitest';
import { formatCompileError } from '../../../src/common/errors';
import { compile } from '../../../src/compiler/compiler';
import type { Expr } from '../../../src/syntax/ast';
import { parse } from '../../../src/syntax/parser';
import { scan } from '../../../src/syntax/scanner';

function errorsOf(source: string): string[] {
  const parsed = parse(scan(source).tokens);
  expect(parsed.errors).toEqual([]);
  return compile(parsed.statements).errors.map(formatCompileError);
}

const times = (count: number, piece: (index: number) => string): string =>
  Array.from({ length: count }, (_, index) => piece(index)).join('');

const numbers = (count: number): string => times(count, (index) => `${index};`);

const locals = (prefix: string, count: number): string =>
  times(count, (index) => `var ${prefix}${index};`);

const reads = (prefix: string, count: number): string =>
  times(count, (index) => `${prefix}${index};`);

const tooManyConstants = (lexeme: string): string[] => [
  `[line 1] Error at '${lexeme}': Too many constants in one chunk.`,
];

describe('compiler limits: constants', () => {
  it('accepts 256 constants in one chunk', () => {
    expect(errorsOf(numbers(256))).toEqual([]);
  });

  it('rejects the 257th constant', () => {
    expect(errorsOf(`${numbers(256)} 999;`)).toEqual(tooManyConstants('999'));
  });

  it('does not reuse equal constants', () => {
    expect(errorsOf(`${'4;'.repeat(256)} 4.5;`)).toEqual(
      tooManyConstants('4.5'),
    );
  });

  it('does not count nil and booleans', () => {
    expect(errorsOf(`${numbers(256)} nil; true; false;`)).toEqual([]);
  });

  it('gives every function its own constants', () => {
    const source = `fun f() { ${numbers(200)} } ${numbers(200)}`;

    expect(errorsOf(source)).toEqual([]);
  });

  it.each([
    ['a string', '"extra";', '"extra"'],
    ['a global read', 'print extra;', 'extra'],
    ['a global write', 'extra = nil;', 'extra'],
    ['a global declaration', 'var extra;', 'extra'],
    ['a function', 'fun extra() {}', 'extra'],
    ['a class', 'class Extra {}', 'Extra'],
    ['a property read', 'nil.size;', 'size'],
    ['a property write', 'nil.size = nil;', 'size'],
  ])('counts %s as a constant', (_, statement, lexeme) => {
    expect(errorsOf(`${numbers(256)} ${statement}`)).toEqual(
      tooManyConstants(lexeme),
    );
  });

  it('counts a method as a constant', () => {
    const source = `{ ${numbers(255)} class C { run() {} } }`;

    expect(errorsOf(source)).toEqual(tooManyConstants('run'));
  });

  it('accepts a local class whose name is the last constant', () => {
    expect(errorsOf(`{ ${numbers(255)} class Box {} }`)).toEqual([]);
  });

  it('counts the name of a local class as a constant', () => {
    expect(errorsOf(`{ ${numbers(256)} class Box {} }`)).toEqual(
      tooManyConstants('Box'),
    );
  });

  it('accepts a method whose name is the last constant', () => {
    expect(errorsOf(`{ ${numbers(253)} class Box { open() {} } }`)).toEqual([]);
  });

  it('counts the name of a method apart from its body', () => {
    expect(errorsOf(`{ ${numbers(254)} class Box { open() {} } }`)).toEqual(
      tooManyConstants('open'),
    );
  });

  it('counts a superclass method name as a constant', () => {
    const source = `class A {} class B < A { f() { ${numbers(256)} super.g; } }`;

    expect(errorsOf(source)).toEqual(tooManyConstants('g'));
  });

  it('reports only the first broken limit', () => {
    const source = `${numbers(256)} "one"; "two";`;

    expect(errorsOf(source)).toEqual(tooManyConstants('"one"'));
  });
});

describe('compiler limits: local variables', () => {
  const tooMany = (name: string): string[] => [
    `[line 1] Error at '${name}': Too many local variables in function.`,
  ];

  it('accepts 255 locals next to the function itself', () => {
    expect(errorsOf(`fun f() { ${locals('v', 255)} }`)).toEqual([]);
  });

  it('rejects one more local in a function', () => {
    const source = `fun f() { ${locals('v', 255)} var extra; }`;

    expect(errorsOf(source)).toEqual(tooMany('extra'));
  });

  it('accepts 256 locals in a block of the script', () => {
    expect(errorsOf(`{ ${locals('v', 256)} }`)).toEqual([]);
  });

  it('rejects one more local in a block of the script', () => {
    const source = `{ ${locals('v', 256)} var extra; }`;

    expect(errorsOf(source)).toEqual(tooMany('extra'));
  });

  it('counts parameters as locals', () => {
    const params = times(255, (index) => `p${index},`).slice(0, -1);

    expect(errorsOf(`fun f(${params}) { var extra; }`)).toEqual(
      tooMany('extra'),
    );
  });

  const subclassAfter = (count: number): string =>
    `class Base {} fun f() { ${locals('v', count)} class Child < Base {} }`;

  it('accepts a subclass whose hidden super is the last local', () => {
    expect(errorsOf(subclassAfter(253))).toEqual([]);
  });

  it('rejects a subclass whose hidden super is one local too many', () => {
    expect(errorsOf(subclassAfter(254))).toEqual(tooMany('Base'));
  });

  it('frees the locals of a finished block', () => {
    const source = `fun f() { { ${locals('a', 200)} } { ${locals('b', 200)} } }`;

    expect(errorsOf(source)).toEqual([]);
  });
});

describe('compiler limits: upvalues', () => {
  const capturing = (extra: string): string => `
    fun outer() {
      ${locals('a', 200)}
      fun middle() {
        ${locals('b', 57)}
        fun inner() { ${reads('a', 200)} ${reads('b', 56)} ${extra} }
      }
    }`;

  it('accepts 256 captured variables', () => {
    expect(errorsOf(capturing(''))).toEqual([]);
  });

  it('captures a variable once however often it is read', () => {
    expect(errorsOf(capturing('a0; b0; a199;'))).toEqual([]);
  });

  it('rejects the 257th captured variable', () => {
    expect(errorsOf(capturing('b56;'))).toEqual([
      "[line 6] Error at 'b56': Too many closure variables in function.",
    ]);
  });

  it('rejects a 257th variable that comes through the middle function', () => {
    const source = `
    fun outer() {
      ${locals('a', 201)}
      fun middle() {
        ${locals('b', 56)}
        fun inner() { ${reads('b', 56)} ${reads('a', 201)} }
      }
    }`;

    expect(errorsOf(source)).toEqual([
      "[line 6] Error at 'a200': Too many closure variables in function.",
    ]);
  });

  it('reports the instance that super needs at the word super', () => {
    const source = `
    class Base {}
    fun outer() {
      ${locals('a', 200)}
      fun middle() {
        ${locals('b', 56)}
        class Child < Base {
          run() {
            fun inner() { ${reads('a', 200)} ${reads('b', 56)} super.run; }
          }
        }
      }
    }`;

    expect(errorsOf(source)).toEqual([
      "[line 9] Error at 'super': Too many closure variables in function.",
    ]);
  });
});

describe('compiler limits: jumps', () => {
  const nils = (count: number): string => 'nil;'.repeat(count);
  const tooFar = (lexeme: string): string[] => [
    `[line 1] Error at '${lexeme}': Too much code to jump over.`,
  ];

  it('jumps over a then branch of the longest length', () => {
    expect(errorsOf(`if (false) { ${nils(32766)} }`)).toEqual([]);
  });

  it('rejects a longer then branch', () => {
    const source = `if (false) { ${nils(32765)} !nil; }`;

    expect(errorsOf(source)).toEqual(tooFar('}'));
  });

  it('jumps over an else branch of the longest length', () => {
    expect(errorsOf(`if (false) nil; else { ${nils(32767)} }`)).toEqual([]);
  });

  it('rejects a longer else branch', () => {
    const source = `if (false) nil; else { ${nils(32766)} !nil; }`;

    expect(errorsOf(source)).toEqual(tooFar(';'));
  });

  it('loops over a body of the longest length', () => {
    expect(errorsOf(`while (false) { ${nils(32763)} !nil; }`)).toEqual([]);
  });

  it('rejects a longer loop body', () => {
    expect(errorsOf(`while (false) { ${nils(32765)} }`)).toEqual([
      "[line 1] Error at '}': Loop body too large.",
    ]);
  });

  it('measures a loop body from the start of the loop, not of the chunk', () => {
    expect(errorsOf(`${nils(20000)} while (false) {}`)).toEqual([]);
  });

  const shortCircuit = (operator: string, lastArguments: string): string => {
    const inner = `f(${'nil,'.repeat(254)}nil)`;
    return `fun g(f) { false ${operator} f(${`${inner},`.repeat(253)}${lastArguments}); }`;
  };

  it.each(['and', 'or'])('jumps over the longest operand of %s', (operator) => {
    expect(errorsOf(shortCircuit(operator, 'nil, !nil'))).toEqual([]);
  });

  it.each(['and', 'or'])('rejects a longer operand of %s', (operator) => {
    expect(errorsOf(shortCircuit(operator, 'nil, !!nil'))).toEqual(
      tooFar(operator),
    );
  });
});

describe('compiler: failures that are not limits', () => {
  it('lets the stack overflow of JavaScript through instead of reporting it', () => {
    const [statement] = parse(scan('print 1;').tokens).statements;
    if (statement?.kind !== 'print') throw new Error('expected a print');
    let expression: Expr = statement.expression;
    for (let depth = 0; depth < 100_000; depth++) {
      expression = { kind: 'grouping', expression };
    }

    expect(() => compile([{ ...statement, expression }])).toThrow(RangeError);
  });
});
