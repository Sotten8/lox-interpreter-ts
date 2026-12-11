import { describe, expect, it } from 'vitest';
import { Interpreter } from '../../../src/interpreter/interpreter';
import { resolve } from '../../../src/resolver/resolver';
import { parse } from '../../../src/syntax/parser';
import { scan } from '../../../src/syntax/scanner';

const printedBy = (...programs: string[]): string[] => {
  const lines: string[] = [];
  const interpreter = new Interpreter((line) => lines.push(line));
  for (const source of programs) {
    const { statements } = parse(scan(source).tokens);
    const { bindings, errors } = resolve(statements);
    expect(errors).toEqual([]);
    expect(interpreter.interpret(statements, bindings)).toBeNull();
  }
  return lines;
};

describe('interpret: a second program on the same interpreter', () => {
  it('keeps reading the locals of a function from the first one', () => {
    expect(
      printedBy(
        'var tone = "outer"; fun sing() { var tone = "inner"; print tone; }',
        'sing();',
      ),
    ).toEqual(['inner']);
  });

  it('keeps assigning the locals of a function from the first one', () => {
    expect(
      printedBy(
        'var total = 100; fun add() { var total = 1; total = total + 1; print total; }',
        'add(); print total;',
      ),
    ).toEqual(['2', '100']);
  });

  it('keeps this and super of the classes from the first one', () => {
    expect(
      printedBy(
        'class Base { hail() { return "base"; } } class Heir < Base { hail() { this.last = super.hail(); return this.last; } }',
        'print Heir().hail();',
      ),
    ).toEqual(['base']);
  });

  it('keeps the globals of the first one', () => {
    expect(
      printedBy('var stock = 3;', 'stock = stock + 1;', 'print stock;'),
    ).toEqual(['4']);
  });
});

describe('interpret: a use that the resolver did not record', () => {
  it.each([
    ['read', 'var depth = 1; print depth;'],
    ['assigned', 'var depth = 1; depth = 2;'],
  ])('fails loudly when a variable is %s', (_, source) => {
    const { statements } = parse(scan(source).tokens);

    expect(() =>
      new Interpreter(() => undefined).interpret(statements, new Map()),
    ).toThrow("Resolver bug: 'depth' is not resolved.");
  });

  it('hands the internal error itself to the caller', () => {
    const { statements } = parse(scan('print depth;').tokens);
    let thrown: unknown;

    try {
      new Interpreter(() => undefined).interpret(statements, new Map());
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(Error);
  });
});
