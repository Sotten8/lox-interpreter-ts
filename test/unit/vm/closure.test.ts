import { describe, expect, it } from 'vitest';
import { Chunk, CompiledFunction } from '../../../src/bytecode/chunk';
import type { LoxValue } from '../../../src/runtime/values';
import { Closure, Upvalue } from '../../../src/vm/closure';

describe('upvalue: open', () => {
  it('reads the slot of the stack', () => {
    const stack: LoxValue[] = ['a', 'b', 'c'];

    expect(new Upvalue(stack, 1).value).toBe('b');
  });

  it('sees a later change of the slot', () => {
    const stack: LoxValue[] = ['a', 'b'];
    const upvalue = new Upvalue(stack, 1);

    stack[1] = 'z';

    expect(upvalue.value).toBe('z');
  });

  it('writes through to the slot', () => {
    const stack: LoxValue[] = ['a', 'b'];

    new Upvalue(stack, 0).value = 'w';

    expect(stack).toEqual(['w', 'b']);
  });

  it('keeps its slot number', () => {
    expect(new Upvalue(['a', 'b'], 1).slot).toBe(1);
  });

  it('reads a nil value of the slot', () => {
    expect(new Upvalue([null], 0).value).toBeNull();
  });

  it('fails loudly when the slot is gone', () => {
    const stack: LoxValue[] = ['a'];
    const upvalue = new Upvalue(stack, 0);

    stack.length = 0;

    expect(() => upvalue.value).toThrow(
      'VM bug: no stack slot 0 for an upvalue.',
    );
  });
});

describe('upvalue: closed', () => {
  it('keeps the value it had when it closed', () => {
    const stack: LoxValue[] = ['a', 'b'];
    const upvalue = new Upvalue(stack, 1);

    upvalue.close();

    expect(upvalue.value).toBe('b');
  });

  it('ignores later changes of the stack', () => {
    const stack: LoxValue[] = ['a', 'b'];
    const upvalue = new Upvalue(stack, 1);
    upvalue.close();

    stack[1] = 'z';

    expect(upvalue.value).toBe('b');
  });

  it('writes into itself, not into the stack', () => {
    const stack: LoxValue[] = ['a', 'b'];
    const upvalue = new Upvalue(stack, 1);
    upvalue.close();

    upvalue.value = 'n';

    expect(upvalue.value).toBe('n');
    expect(stack).toEqual(['a', 'b']);
  });

  it('keeps a nil value', () => {
    const upvalue = new Upvalue([null], 0);

    upvalue.close();

    expect(upvalue.value).toBeNull();
  });

  it('survives the end of the stack', () => {
    const stack: LoxValue[] = ['a'];
    const upvalue = new Upvalue(stack, 0);
    upvalue.close();

    stack.length = 0;

    expect(upvalue.value).toBe('a');
  });
});

describe('closure', () => {
  const compiled = new CompiledFunction('brew', 2, new Chunk());
  const captured = [new Upvalue(['a'], 0)];
  const closure = new Closure(compiled, captured);

  it('takes the name of the function', () => {
    expect(closure.name).toBe('brew');
  });

  it('takes the arity of the function', () => {
    expect(closure.arity).toBe(2);
  });

  it('is a function value', () => {
    expect(closure.kind).toBe('function');
  });

  it('keeps the compiled function', () => {
    expect(closure.compiled).toBe(compiled);
  });

  it('keeps its upvalues in order', () => {
    expect(closure.upvalues).toEqual(captured);
  });
});
