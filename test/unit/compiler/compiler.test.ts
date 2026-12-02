import { describe, expect, it } from 'vitest';
import {
  CompiledFunction,
  OpCode,
  type Chunk,
} from '../../../src/bytecode/chunk';
import { compile } from '../../../src/compiler/compiler';
import { parse } from '../../../src/syntax/parser';
import { scan } from '../../../src/syntax/scanner';

function compileSource(source: string): Chunk {
  return compile(parse(scan(source).tokens).statements);
}

const codeOf = (source: string): number[] => compileSource(source).code;

describe('compiler: statements', () => {
  it('compiles an empty program to Return', () => {
    expect(codeOf('')).toEqual([OpCode.Return]);
  });

  it('drops the value of an expression statement', () => {
    expect(codeOf('nil;')).toEqual([OpCode.Nil, OpCode.Pop, OpCode.Return]);
  });

  it('prints the value of a print statement', () => {
    expect(codeOf('print nil;')).toEqual([
      OpCode.Nil,
      OpCode.Print,
      OpCode.Return,
    ]);
  });

  it('compiles statements in their order', () => {
    expect(codeOf('true; print false;')).toEqual([
      ...[OpCode.True, OpCode.Pop],
      ...[OpCode.False, OpCode.Print],
      OpCode.Return,
    ]);
  });
});

describe('compiler: literals', () => {
  it.each([
    ['nil', OpCode.Nil],
    ['true', OpCode.True],
    ['false', OpCode.False],
  ])('uses an own instruction for %s', (source, opcode) => {
    const chunk = compileSource(`${source};`);

    expect(chunk.code).toEqual([opcode, OpCode.Pop, OpCode.Return]);
    expect(chunk.constants).toEqual([]);
  });

  it.each([
    ['48.5', 48.5],
    ['0', 0],
    ['"fig"', 'fig'],
    ['""', ''],
  ])('puts %s into the constants', (source, value) => {
    const chunk = compileSource(`${source};`);

    expect(chunk.code).toEqual([OpCode.Constant, 0, OpCode.Pop, OpCode.Return]);
    expect(chunk.constants).toEqual([value]);
  });

  it('adds no instruction for parentheses', () => {
    expect(codeOf('((nil));')).toEqual(codeOf('nil;'));
  });
});

describe('compiler: operators', () => {
  it.each([
    ['!', [OpCode.Not]],
    ['-', [OpCode.Negate]],
  ])('puts the operand before unary %s', (operator, opcodes) => {
    expect(codeOf(`${operator}true;`)).toEqual([
      OpCode.True,
      ...opcodes,
      OpCode.Pop,
      OpCode.Return,
    ]);
  });

  it.each([
    ['+', [OpCode.Add]],
    ['-', [OpCode.Subtract]],
    ['*', [OpCode.Multiply]],
    ['/', [OpCode.Divide]],
    ['==', [OpCode.Equal]],
    ['!=', [OpCode.Equal, OpCode.Not]],
    ['>', [OpCode.Greater]],
    ['>=', [OpCode.GreaterEqual]],
    ['<', [OpCode.Less]],
    ['<=', [OpCode.LessEqual]],
  ])('puts both operands before %s', (operator, opcodes) => {
    expect(codeOf(`true ${operator} false;`)).toEqual([
      OpCode.True,
      OpCode.False,
      ...opcodes,
      OpCode.Pop,
      OpCode.Return,
    ]);
  });

  it('keeps the order of the constants of an expression', () => {
    const chunk = compileSource('8 - 3 * 2;');

    expect(chunk.code).toEqual([
      ...[OpCode.Constant, 0],
      ...[OpCode.Constant, 1],
      ...[OpCode.Constant, 2],
      ...[OpCode.Multiply, OpCode.Subtract],
      ...[OpCode.Pop, OpCode.Return],
    ]);
    expect(chunk.constants).toEqual([8, 3, 2]);
  });
});

describe('compiler: lines', () => {
  it('gives a binary instruction the line of its operator', () => {
    const chunk = compileSource('true\n+\n\nfalse;');

    expect(chunk.lineAt(2)).toBe(2);
  });

  it('gives a unary instruction the line of its operator', () => {
    const chunk = compileSource('\n-\n\ntrue;');

    expect(chunk.lineAt(1)).toBe(2);
  });

  it('gives both instructions of != the line of the operator', () => {
    const chunk = compileSource('true\n\n!= false;');

    expect([chunk.lineAt(2), chunk.lineAt(3)]).toEqual([3, 3]);
  });

  it('starts on the first line', () => {
    expect(compileSource('nil;').lineAt(0)).toBe(1);
  });
});

describe('compiler: global variables', () => {
  it('defines a global with the value of its initializer', () => {
    const chunk = compileSource('var size = 4;');

    expect(chunk.code).toEqual([
      ...[OpCode.Constant, 0],
      ...[OpCode.DefineGlobal, 1],
      OpCode.Return,
    ]);
    expect(chunk.constants).toEqual([4, 'size']);
  });

  it('defines a global without an initializer as nil', () => {
    expect(codeOf('var size;')).toEqual([
      OpCode.Nil,
      ...[OpCode.DefineGlobal, 0],
      OpCode.Return,
    ]);
  });

  it('reads a global by its name', () => {
    const chunk = compileSource('size;');

    expect(chunk.code).toEqual([
      ...[OpCode.GetGlobal, 0],
      ...[OpCode.Pop, OpCode.Return],
    ]);
    expect(chunk.constants).toEqual(['size']);
  });

  it('compiles the value before it assigns a global', () => {
    const chunk = compileSource('size = 4;');

    expect(chunk.code).toEqual([
      ...[OpCode.Constant, 0],
      ...[OpCode.SetGlobal, 1],
      ...[OpCode.Pop, OpCode.Return],
    ]);
    expect(chunk.constants).toEqual([4, 'size']);
  });
});

describe('compiler: local variables', () => {
  it('keeps a local on the stack without its name', () => {
    const chunk = compileSource('{ var a = 7; print a; }');

    expect(chunk.code).toEqual([
      ...[OpCode.Constant, 0],
      ...[OpCode.GetLocal, 0, OpCode.Print],
      ...[OpCode.Pop, OpCode.Return],
    ]);
    expect(chunk.constants).toEqual([7]);
  });

  it('gives locals slots in the order of declaration', () => {
    expect(codeOf('{ var a; var b; b; a; }')).toEqual([
      ...[OpCode.Nil, OpCode.Nil],
      ...[OpCode.GetLocal, 1, OpCode.Pop],
      ...[OpCode.GetLocal, 0, OpCode.Pop],
      ...[OpCode.Pop, OpCode.Pop, OpCode.Return],
    ]);
  });

  it('assigns a local by its slot', () => {
    expect(codeOf('{ var a; var b; b = true; }')).toEqual([
      ...[OpCode.Nil, OpCode.Nil],
      ...[OpCode.True, OpCode.SetLocal, 1, OpCode.Pop],
      ...[OpCode.Pop, OpCode.Pop, OpCode.Return],
    ]);
  });

  it('prefers the innermost local of a name', () => {
    expect(codeOf('{ var a; { var a; a; } a; }')).toEqual([
      ...[OpCode.Nil, OpCode.Nil],
      ...[OpCode.GetLocal, 1, OpCode.Pop],
      OpCode.Pop,
      ...[OpCode.GetLocal, 0, OpCode.Pop],
      ...[OpCode.Pop, OpCode.Return],
    ]);
  });

  it('reuses the slot of a block that ended', () => {
    expect(codeOf('{ { var a; } var b; b; }')).toEqual([
      ...[OpCode.Nil, OpCode.Pop],
      ...[OpCode.Nil, OpCode.GetLocal, 0, OpCode.Pop],
      ...[OpCode.Pop, OpCode.Return],
    ]);
  });

  it('forgets a local after its block', () => {
    expect(codeOf('{ var a; } a;')).toEqual([
      ...[OpCode.Nil, OpCode.Pop],
      ...[OpCode.GetGlobal, 0, OpCode.Pop],
      OpCode.Return,
    ]);
  });

  it('treats a name declared later in the block as outer', () => {
    expect(codeOf('{ var b = a; var a; }')).toEqual([
      ...[OpCode.GetGlobal, 0],
      ...[OpCode.Nil, OpCode.Pop, OpCode.Pop],
      OpCode.Return,
    ]);
  });

  it('declares a global again after a block', () => {
    expect(codeOf('{} var a;')).toEqual([
      OpCode.Nil,
      ...[OpCode.DefineGlobal, 0],
      OpCode.Return,
    ]);
  });
});

describe('compiler: lines of variables', () => {
  it('gives a read the line of the name', () => {
    expect(compileSource('print\n\nmissing;').lineAt(0)).toBe(3);
  });

  it('gives an assignment the line of the name, not of the value', () => {
    const chunk = compileSource('missing\n=\ntrue;');

    expect(chunk.lineAt(1)).toBe(1);
  });
});

describe('compiler: if', () => {
  it('pops the condition on both ways around the then branch', () => {
    expect(codeOf('if (true) nil;')).toEqual([
      ...[OpCode.True, OpCode.JumpIfFalse, 8],
      ...[OpCode.Pop, OpCode.Nil, OpCode.Pop, OpCode.Jump, 9],
      OpCode.Pop,
      OpCode.Return,
    ]);
  });

  it('jumps over the else branch after the then branch', () => {
    expect(codeOf('if (true) nil; else false;')).toEqual([
      ...[OpCode.True, OpCode.JumpIfFalse, 8],
      ...[OpCode.Pop, OpCode.Nil, OpCode.Pop, OpCode.Jump, 11],
      ...[OpCode.Pop, OpCode.False, OpCode.Pop],
      OpCode.Return,
    ]);
  });
});

describe('compiler: loops', () => {
  it('jumps back to the condition after the body', () => {
    expect(codeOf('while (true) nil;')).toEqual([
      ...[OpCode.True, OpCode.JumpIfFalse, 8],
      ...[OpCode.Pop, OpCode.Nil, OpCode.Pop, OpCode.Jump, 0],
      OpCode.Pop,
      OpCode.Return,
    ]);
  });

  it('counts the targets from the start of the chunk', () => {
    expect(codeOf('nil; while (true) nil;')).toEqual([
      ...[OpCode.Nil, OpCode.Pop],
      ...[OpCode.True, OpCode.JumpIfFalse, 10],
      ...[OpCode.Pop, OpCode.Nil, OpCode.Pop, OpCode.Jump, 2],
      OpCode.Pop,
      OpCode.Return,
    ]);
  });
});

describe('compiler: and, or', () => {
  it.each([
    ['and', OpCode.JumpIfFalse],
    ['or', OpCode.JumpIfTrue],
  ])('skips the right operand of %s with a jump', (operator, jump) => {
    expect(codeOf(`true ${operator} false;`)).toEqual([
      ...[OpCode.True, jump, 5],
      ...[OpCode.Pop, OpCode.False],
      ...[OpCode.Pop, OpCode.Return],
    ]);
  });
});

function functionIn(source: string, index = 0): CompiledFunction {
  const value = compileSource(source).constants[index];
  if (!(value instanceof CompiledFunction)) {
    throw new Error(`Constant ${index} is not a function.`);
  }
  return value;
}

describe('compiler: function declarations', () => {
  it('defines a global from a function constant', () => {
    expect(codeOf('fun f() {}')).toEqual([
      ...[OpCode.Constant, 0],
      ...[OpCode.DefineGlobal, 1],
      OpCode.Return,
    ]);
  });

  it('names the global after the function', () => {
    expect(compileSource('fun f() {}').constants[1]).toBe('f');
  });

  it('keeps the name of the function', () => {
    expect(functionIn('fun pair(a, b) {}').name).toBe('pair');
  });

  it('counts the parameters', () => {
    expect(functionIn('fun pair(a, b) {}').arity).toBe(2);
  });

  it('gives a function without parameters the arity 0', () => {
    expect(functionIn('fun f() {}').arity).toBe(0);
  });

  it('ends every body with an implicit nil return', () => {
    expect(functionIn('fun f() {}').chunk.code).toEqual([
      OpCode.Nil,
      OpCode.Return,
    ]);
  });

  it('declares a function in a block as a local', () => {
    expect(codeOf('{ fun f() {} }')).toEqual([
      ...[OpCode.Constant, 0],
      ...[OpCode.Pop, OpCode.Return],
    ]);
  });

  it('reads a local function by its slot', () => {
    expect(codeOf('{ fun f() {} f; }')).toEqual([
      ...[OpCode.Constant, 0],
      ...[OpCode.GetLocal, 0],
      ...[OpCode.Pop, OpCode.Pop, OpCode.Return],
    ]);
  });

  it('keeps a function declared inside a function as its local', () => {
    expect(functionIn('fun outer() { fun inner() {} }').chunk.code).toEqual([
      ...[OpCode.Constant, 0],
      ...[OpCode.Nil, OpCode.Return],
    ]);
  });
});

describe('compiler: function bodies', () => {
  it('numbers the parameters after the slot of the callee', () => {
    expect(functionIn('fun f(a, b) { return b; }').chunk.code).toEqual([
      ...[OpCode.GetLocal, 2],
      ...[OpCode.Return, OpCode.Nil, OpCode.Return],
    ]);
  });

  it('numbers the locals of the body after the parameters', () => {
    const source = 'fun f(a) { var b = 1; return a + b; }';

    expect(functionIn(source).chunk.code).toEqual([
      ...[OpCode.Constant, 0],
      ...[OpCode.GetLocal, 1, OpCode.GetLocal, 2],
      ...[OpCode.Add, OpCode.Return, OpCode.Nil, OpCode.Return],
    ]);
  });

  it('reads a name that is not a local as a global', () => {
    expect(functionIn('fun f() { return g; }').chunk.code).toEqual([
      ...[OpCode.GetGlobal, 0],
      ...[OpCode.Return, OpCode.Nil, OpCode.Return],
    ]);
  });

  it('compiles a recursive call of a global function by name', () => {
    expect(functionIn('fun f() { f(); }').chunk.code).toEqual([
      ...[OpCode.GetGlobal, 0],
      ...[OpCode.Call, 0, OpCode.Pop],
      ...[OpCode.Nil, OpCode.Return],
    ]);
  });

  it('does not pop the locals of a function at its end', () => {
    expect(functionIn('fun f() { var a; }').chunk.code).toEqual([
      OpCode.Nil,
      ...[OpCode.Nil, OpCode.Return],
    ]);
  });

  it('keeps the scope depth of the script after a function', () => {
    expect(codeOf('fun f() {} var a;')).toEqual([
      ...[OpCode.Constant, 0, OpCode.DefineGlobal, 1],
      ...[OpCode.Nil, OpCode.DefineGlobal, 2],
      OpCode.Return,
    ]);
  });
});

describe('compiler: return', () => {
  it('returns the value', () => {
    expect(functionIn('fun f() { return 1; }').chunk.code).toEqual([
      ...[OpCode.Constant, 0, OpCode.Return],
      ...[OpCode.Nil, OpCode.Return],
    ]);
  });

  it('returns nil without a value', () => {
    expect(functionIn('fun f() { return; }').chunk.code).toEqual([
      ...[OpCode.Nil, OpCode.Return],
      ...[OpCode.Nil, OpCode.Return],
    ]);
  });
});

describe('compiler: calls', () => {
  it('pushes the callee and the arguments before Call', () => {
    expect(codeOf('f(1, 2);')).toEqual([
      ...[OpCode.GetGlobal, 0],
      ...[OpCode.Constant, 1, OpCode.Constant, 2],
      ...[OpCode.Call, 2, OpCode.Pop, OpCode.Return],
    ]);
  });

  it('calls without arguments', () => {
    expect(codeOf('f();')).toEqual([
      ...[OpCode.GetGlobal, 0],
      ...[OpCode.Call, 0, OpCode.Pop, OpCode.Return],
    ]);
  });

  it('calls the result of a call', () => {
    expect(codeOf('f()();')).toEqual([
      ...[OpCode.GetGlobal, 0],
      ...[OpCode.Call, 0, OpCode.Call, 0],
      ...[OpCode.Pop, OpCode.Return],
    ]);
  });

  it('gives Call the line of the closing parenthesis', () => {
    expect(compileSource('f(\n1\n);').lineAt(4)).toBe(3);
  });
});

describe('compiler: names of enclosing functions', () => {
  it.each([
    ['a local of the script block', '{ var a = 1; fun f() { print a; } }'],
    ['a local of the outer function', 'fun o() { var a; fun i() { a; } }'],
    ['a parameter of the outer function', 'fun o(a) { fun i() { a; } }'],
    ['a local function of a block', '{ fun f() { f(); } }'],
  ])('rejects reading %s from an inner function', (_, source) => {
    expect(() => compileSource(source)).toThrow(
      new Error("The VM does not support 'closure' yet."),
    );
  });

  it('reads a global of the same name after the block ended', () => {
    expect(() => compileSource('{ var a; } fun f() { a; }')).not.toThrow();
  });
});

describe('compiler: not supported yet', () => {
  it.each([
    ['class A {}', 'class'],
    ['print nil.x;', 'get'],
    ['nil.x = 1;', 'set'],
    ['print this;', 'this'],
    ['print super.x;', 'super'],
  ])('rejects %s', (source, kind) => {
    expect(() => compileSource(source)).toThrow(
      new Error(`The VM does not support '${kind}' yet.`),
    );
  });
});
