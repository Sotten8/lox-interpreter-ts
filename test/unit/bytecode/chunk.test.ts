import { describe, expect, it } from 'vitest';
import { Chunk, CompiledFunction, OpCode } from '../../../src/bytecode/chunk';
import type { LoxValue } from '../../../src/runtime/values';

describe('chunk: code', () => {
  it('starts without code', () => {
    expect(new Chunk().code).toEqual([]);
  });

  it('keeps opcodes and operands in the order of writing', () => {
    const chunk = new Chunk();

    chunk.write(OpCode.Constant, 1);
    chunk.write(7, 1);
    chunk.write(OpCode.Return, 2);

    expect(chunk.code).toEqual([OpCode.Constant, 7, OpCode.Return]);
  });

  it('gives different opcodes different bytes', () => {
    expect(OpCode.Constant).not.toBe(OpCode.Return);
  });
});

describe('chunk: line numbers', () => {
  const chunk = new Chunk();
  chunk.write(OpCode.Constant, 3);
  chunk.write(0, 3);
  chunk.write(OpCode.Return, 8);
  chunk.write(OpCode.Return, 5);

  it.each([
    [0, 3],
    [1, 3],
    [2, 8],
    [3, 5],
  ])('byte %i comes from line %i', (offset, line) => {
    expect(chunk.lineAt(offset)).toBe(line);
  });

  it.each([-1, 4])('rejects the offset %i outside the code', (offset) => {
    expect(() => chunk.lineAt(offset)).toThrow(`No byte at offset ${offset}.`);
  });
});

describe('chunk: constants', () => {
  it('starts without constants', () => {
    expect(new Chunk().constants).toEqual([]);
  });

  it('returns the index of each added constant', () => {
    const chunk = new Chunk();

    const indexes = [chunk.addConstant(2.5), chunk.addConstant('tea')];

    expect(indexes).toEqual([0, 1]);
  });

  it('adds a second entry for a repeated value', () => {
    const chunk = new Chunk();
    chunk.addConstant('tea');

    expect(chunk.addConstant('tea')).toBe(1);
    expect(chunk.constants).toEqual(['tea', 'tea']);
  });

  it.each<LoxValue>([12, -0, NaN, '', true, false, null])(
    'stores %o unchanged',
    (value) => {
      const chunk = new Chunk();

      const index = chunk.addConstant(value);

      expect(chunk.constants[index]).toBe(value);
    },
  );

  it('writes no code for a constant', () => {
    const chunk = new Chunk();

    chunk.addConstant(1);

    expect(chunk.code).toEqual([]);
  });
});

describe('compiled function', () => {
  const body = new Chunk();
  const compiled = new CompiledFunction('brew', 2, body);

  it('keeps the name, the arity and the chunk', () => {
    expect(compiled).toMatchObject({ name: 'brew', arity: 2, chunk: body });
  });

  it('is a function value', () => {
    expect(compiled.kind).toBe('function');
  });

  it('can be stored as a constant', () => {
    const chunk = new Chunk();

    const index = chunk.addConstant(compiled);

    expect(chunk.constants[index]).toBe(compiled);
  });
});

describe('compiled function: upvalues', () => {
  it('has no upvalues by default', () => {
    expect(new CompiledFunction('brew', 0, new Chunk()).upvalues).toEqual([]);
  });

  it('keeps the descriptors in order', () => {
    const descriptors = [
      { index: 2, isLocal: true },
      { index: 0, isLocal: false },
    ];

    const compiled = new CompiledFunction('brew', 0, new Chunk(), descriptors);

    expect(compiled.upvalues).toEqual(descriptors);
  });
});
