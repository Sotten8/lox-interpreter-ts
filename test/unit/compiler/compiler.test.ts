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
  return compile(parse(scan(source).tokens).statements).chunk;
}

const codeOf = (source: string): number[] => compileSource(source).code;

const codeAndConstants = (source: string) => {
  const { code, constants } = compileSource(source);
  return { code, constants };
};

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
    expect(codeAndConstants(`${source};`)).toEqual({
      code: [opcode, OpCode.Pop, OpCode.Return],
      constants: [],
    });
  });

  it.each([
    ['48.5', 48.5],
    ['0', 0],
    ['"fig"', 'fig'],
    ['""', ''],
  ])('puts %s into the constants', (source, value) => {
    expect(codeAndConstants(`${source};`)).toEqual({
      code: [OpCode.Constant, 0, OpCode.Pop, OpCode.Return],
      constants: [value],
    });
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
    expect(codeAndConstants('8 - 3 * 2;')).toEqual({
      code: [
        ...[OpCode.Constant, 0],
        ...[OpCode.Constant, 1],
        ...[OpCode.Constant, 2],
        ...[OpCode.Multiply, OpCode.Subtract],
        ...[OpCode.Pop, OpCode.Return],
      ],
      constants: [8, 3, 2],
    });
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
    expect(codeAndConstants('var size = 4;')).toEqual({
      code: [
        ...[OpCode.Constant, 0],
        ...[OpCode.DefineGlobal, 1],
        OpCode.Return,
      ],
      constants: [4, 'size'],
    });
  });

  it('defines a global without an initializer as nil', () => {
    expect(codeOf('var size;')).toEqual([
      OpCode.Nil,
      ...[OpCode.DefineGlobal, 0],
      OpCode.Return,
    ]);
  });

  it('reads a global by its name', () => {
    expect(codeAndConstants('size;')).toEqual({
      code: [...[OpCode.GetGlobal, 0], ...[OpCode.Pop, OpCode.Return]],
      constants: ['size'],
    });
  });

  it('compiles the value before it assigns a global', () => {
    expect(codeAndConstants('size = 4;')).toEqual({
      code: [
        ...[OpCode.Constant, 0],
        ...[OpCode.SetGlobal, 1],
        ...[OpCode.Pop, OpCode.Return],
      ],
      constants: [4, 'size'],
    });
  });
});

describe('compiler: local variables', () => {
  it('keeps a local on the stack without its name', () => {
    expect(codeAndConstants('{ var a = 7; print a; }')).toEqual({
      code: [
        ...[OpCode.Constant, 0],
        ...[OpCode.GetLocal, 0, OpCode.Print],
        ...[OpCode.Pop, OpCode.Return],
      ],
      constants: [7],
    });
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
      ...[OpCode.Closure, 0],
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
      ...[OpCode.Closure, 0],
      ...[OpCode.Pop, OpCode.Return],
    ]);
  });

  it('reads a local function by its slot', () => {
    expect(codeOf('{ fun f() {} f; }')).toEqual([
      ...[OpCode.Closure, 0],
      ...[OpCode.GetLocal, 0],
      ...[OpCode.Pop, OpCode.Pop, OpCode.Return],
    ]);
  });

  it('keeps a function declared inside a function as its local', () => {
    expect(functionIn('fun outer() { fun inner() {} }').chunk.code).toEqual([
      ...[OpCode.Closure, 0],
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
      ...[OpCode.Closure, 0, OpCode.DefineGlobal, 1],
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

function compiledScript(source: string): CompiledFunction {
  return new CompiledFunction('script', 0, compileSource(source));
}

function firstFunctionIn(outer: CompiledFunction): CompiledFunction {
  const found = outer.chunk.constants.find(
    (value) => value instanceof CompiledFunction,
  );
  if (!(found instanceof CompiledFunction)) {
    throw new Error(`${outer.name} has no function constant.`);
  }
  return found;
}

describe('compiler: upvalues', () => {
  it('reads a local of the outer function through an upvalue', () => {
    const source = 'fun o() { var a; fun i() { return a; } }';
    const inner = firstFunctionIn(functionIn(source));

    expect(inner.chunk.code).toEqual([
      ...[OpCode.GetUpvalue, 0, OpCode.Return],
      ...[OpCode.Nil, OpCode.Return],
    ]);
  });

  it('records a captured local by its slot', () => {
    const source = 'fun o() { var a; fun i() { return a; } }';

    expect(firstFunctionIn(functionIn(source)).upvalues).toEqual([
      { index: 1, isLocal: true },
    ]);
  });

  it('captures a parameter of the outer function', () => {
    const source = 'fun o(x, y) { fun i() { return y; } }';

    expect(firstFunctionIn(functionIn(source)).upvalues).toEqual([
      { index: 2, isLocal: true },
    ]);
  });

  it('writes a captured variable with SetUpvalue', () => {
    const source = 'fun o() { var a; fun i() { a = 2; } }';
    const inner = firstFunctionIn(functionIn(source));

    expect(inner.chunk.code).toEqual([
      ...[OpCode.Constant, 0, OpCode.SetUpvalue, 0, OpCode.Pop],
      ...[OpCode.Nil, OpCode.Return],
    ]);
  });

  it('reaches a variable two functions out through an upvalue of an upvalue', () => {
    const source = 'fun a() { var x; fun b() { fun c() { return x; } } }';
    const middle = firstFunctionIn(functionIn(source));
    const innermost = firstFunctionIn(middle);

    expect({ middle: middle.upvalues, innermost: innermost.upvalues }).toEqual({
      middle: [{ index: 1, isLocal: true }],
      innermost: [{ index: 0, isLocal: false }],
    });
  });

  it('reuses the upvalue for the same variable', () => {
    const source = 'fun o() { var a; fun i() { a; a = 1; return a; } }';

    expect(firstFunctionIn(functionIn(source)).upvalues).toEqual([
      { index: 1, isLocal: true },
    ]);
  });

  it('gives two captured variables two upvalues in order of use', () => {
    const source = 'fun o() { var a; var b; fun i() { return b + a; } }';
    const inner = firstFunctionIn(functionIn(source));

    expect({ upvalues: inner.upvalues, code: inner.chunk.code }).toEqual({
      upvalues: [
        { index: 2, isLocal: true },
        { index: 1, isLocal: true },
      ],
      code: [
        ...[OpCode.GetUpvalue, 0, OpCode.GetUpvalue, 1],
        ...[OpCode.Add, OpCode.Return, OpCode.Nil, OpCode.Return],
      ],
    });
  });

  it('prefers a parameter over a local of the outer function', () => {
    const source = 'fun o() { var a; fun i(a) { return a; } }';
    const inner = firstFunctionIn(functionIn(source));

    expect({ upvalues: inner.upvalues, code: inner.chunk.code }).toEqual({
      upvalues: [],
      code: [
        ...[OpCode.GetLocal, 1, OpCode.Return],
        ...[OpCode.Nil, OpCode.Return],
      ],
    });
  });

  it('reads a global of the same name after the block ended', () => {
    const source = '{ var a; } fun f() { return a; }';

    expect(firstFunctionIn(compiledScript(source)).upvalues).toEqual([]);
  });

  it('creates a closure from a function constant in the enclosing chunk', () => {
    const source = 'fun o() { var a; fun i() { return a; } }';

    expect(functionIn(source).chunk.code).toEqual([
      ...[OpCode.Nil, OpCode.Closure, 0],
      ...[OpCode.Nil, OpCode.Return],
    ]);
  });
});

describe('compiler: closing upvalues', () => {
  it('closes a captured local at the end of its block', () => {
    expect(codeOf('{ var a = 1; fun f() { return a; } }')).toEqual([
      ...[OpCode.Constant, 0, OpCode.Closure, 1],
      ...[OpCode.Pop, OpCode.CloseUpvalue, OpCode.Return],
    ]);
  });

  it('pops a local that no function captured', () => {
    expect(codeOf('{ var a = 1; fun f() { return 2; } }')).toEqual([
      ...[OpCode.Constant, 0, OpCode.Closure, 1],
      ...[OpCode.Pop, OpCode.Pop, OpCode.Return],
    ]);
  });

  it('forgets a capture when a later block reuses the slot', () => {
    const source = '{ var first; fun peek() { first; } } { var second; }';

    expect(codeOf(source)).toEqual([
      ...[OpCode.Nil, OpCode.Closure, 0],
      ...[OpCode.Pop, OpCode.CloseUpvalue],
      ...[OpCode.Nil, OpCode.Pop],
      OpCode.Return,
    ]);
  });

  it('lets a local function capture itself', () => {
    expect(codeOf('{ fun f() { f(); } }')).toEqual([
      ...[OpCode.Closure, 0, OpCode.CloseUpvalue, OpCode.Return],
    ]);
  });

  it('gives a local function that calls itself an upvalue to its own slot', () => {
    const source = '{ fun f() { f(); } }';

    expect(firstFunctionIn(compiledScript(source)).upvalues).toEqual([
      { index: 0, isLocal: true },
    ]);
  });
});

describe('compiler: classes', () => {
  it('defines a global class by its name', () => {
    expect(codeOf('class Kettle {}')).toEqual([
      ...[OpCode.Class, 0],
      ...[OpCode.DefineGlobal, 1],
      ...[OpCode.GetGlobal, 2, OpCode.Pop],
      OpCode.Return,
    ]);
  });

  it('keeps the class name for each of its global instructions', () => {
    expect(compileSource('class Kettle {}').constants).toEqual([
      'Kettle',
      'Kettle',
      'Kettle',
    ]);
  });

  it('keeps a class in a block as a local', () => {
    expect(codeOf('{ class Kettle {} Kettle; }')).toEqual([
      ...[OpCode.Class, 0],
      ...[OpCode.GetLocal, 0, OpCode.Pop],
      ...[OpCode.GetLocal, 0],
      ...[OpCode.Pop, OpCode.Pop, OpCode.Return],
    ]);
  });

  it('closes a captured local class', () => {
    expect(codeOf('{ class Kettle {} fun f() { Kettle; } }')).toEqual([
      ...[OpCode.Class, 0, OpCode.GetLocal, 0, OpCode.Pop],
      ...[OpCode.Closure, 1],
      ...[OpCode.Pop, OpCode.CloseUpvalue, OpCode.Return],
    ]);
  });
});

describe('compiler: properties', () => {
  it('reads a property after its object', () => {
    expect(codeOf('nil.size;')).toEqual([
      ...[OpCode.Nil, OpCode.GetProperty, 0],
      ...[OpCode.Pop, OpCode.Return],
    ]);
  });

  it('checks the object before it computes the value', () => {
    expect(codeOf('nil.size = true;')).toEqual([
      ...[OpCode.Nil, OpCode.CheckInstance, OpCode.True],
      ...[OpCode.SetProperty, 0],
      ...[OpCode.Pop, OpCode.Return],
    ]);
  });

  it.each(['nil.size;', 'nil.size = 1;'])(
    'keeps the property name as a constant in %s',
    (source) => {
      expect(compileSource(source).constants).toContain('size');
    },
  );

  it('reads a chain of properties from the left', () => {
    expect(compileSource('nil.lid.knob;').constants).toEqual(['lid', 'knob']);
  });

  it('gives a property read the line of the property name', () => {
    expect(compileSource('nil\n.\nsize;').lineAt(1)).toBe(3);
  });

  it('gives the instance check the line of the property name', () => {
    expect(compileSource('nil\n.size\n= 1;').lineAt(1)).toBe(2);
  });
});

function methodIn(source: string, name: string): CompiledFunction {
  const found = compileSource(source).constants.find(
    (value) => value instanceof CompiledFunction && value.name === name,
  );
  if (!(found instanceof CompiledFunction)) {
    throw new Error(`No method ${name}.`);
  }
  return found;
}

describe('compiler: methods', () => {
  it('adds a method to the class on top of the stack', () => {
    expect(codeOf('class Kettle { boil() {} }')).toEqual([
      ...[OpCode.Class, 0, OpCode.DefineGlobal, 1],
      ...[OpCode.GetGlobal, 2],
      ...[OpCode.Closure, 3, OpCode.Method, 4],
      ...[OpCode.Pop, OpCode.Return],
    ]);
  });

  it('keeps the method name as a constant', () => {
    expect(compileSource('class Kettle { boil() {} }').constants[4]).toBe(
      'boil',
    );
  });

  it('adds methods in their order', () => {
    expect(codeOf('class Kettle { boil() {} pour() {} }')).toEqual([
      ...[OpCode.Class, 0, OpCode.DefineGlobal, 1],
      ...[OpCode.GetGlobal, 2],
      ...[OpCode.Closure, 3, OpCode.Method, 4],
      ...[OpCode.Closure, 5, OpCode.Method, 6],
      ...[OpCode.Pop, OpCode.Return],
    ]);
  });

  it('adds a method to a local class', () => {
    expect(codeOf('{ class Kettle { boil() {} } }')).toEqual([
      ...[OpCode.Class, 0, OpCode.GetLocal, 0],
      ...[OpCode.Closure, 1, OpCode.Method, 2],
      ...[OpCode.Pop, OpCode.Pop, OpCode.Return],
    ]);
  });

  it('captures the local class that a method names', () => {
    const source = '{ class Kettle { copy() { Kettle; } } }';

    expect(methodIn(source, 'copy').upvalues).toEqual([
      { index: 0, isLocal: true },
    ]);
  });

  it('keeps the number of parameters of a method', () => {
    expect(methodIn('class K { fill(a, b) {} }', 'fill').arity).toBe(2);
  });

  it('returns nil at the end of a method', () => {
    expect(methodIn('class K { boil() {} }', 'boil').chunk.code).toEqual([
      OpCode.Nil,
      OpCode.Return,
    ]);
  });

  it('returns nil on a bare return in a method', () => {
    expect(
      methodIn('class K { boil() { return; } }', 'boil').chunk.code,
    ).toEqual([OpCode.Nil, OpCode.Return, OpCode.Nil, OpCode.Return]);
  });
});

describe('compiler: this', () => {
  it('reads this from the first slot of a method', () => {
    expect(methodIn('class K { me() { this; } }', 'me').chunk.code).toEqual([
      ...[OpCode.GetLocal, 0, OpCode.Pop],
      ...[OpCode.Nil, OpCode.Return],
    ]);
  });

  it('numbers the parameters of a method after this', () => {
    expect(methodIn('class K { give(a) { a; } }', 'give').chunk.code).toEqual([
      ...[OpCode.GetLocal, 1, OpCode.Pop],
      ...[OpCode.Nil, OpCode.Return],
    ]);
  });

  it('captures this in a function inside a method', () => {
    const method = methodIn(
      'class K { make() { fun inner() { this; } } }',
      'make',
    );

    expect(firstFunctionIn(method).upvalues).toEqual([
      { index: 0, isLocal: true },
    ]);
  });

  it('gives this the line of the keyword', () => {
    const method = methodIn('class K { me() {\n\nthis; } }', 'me');

    expect(method.chunk.lineAt(0)).toBe(3);
  });
});

describe('compiler: initializers', () => {
  it('returns this at the end of init', () => {
    expect(methodIn('class K { init() {} }', 'init').chunk.code).toEqual([
      ...[OpCode.GetLocal, 0],
      OpCode.Return,
    ]);
  });

  it('returns this on a bare return in init', () => {
    expect(
      methodIn('class K { init() { return; } }', 'init').chunk.code,
    ).toEqual([
      ...[OpCode.GetLocal, 0, OpCode.Return],
      ...[OpCode.GetLocal, 0, OpCode.Return],
    ]);
  });

  it('returns nil from a function inside init', () => {
    const init = methodIn('class K { init() { fun helper() {} } }', 'init');

    expect(firstFunctionIn(init).chunk.code).toEqual([
      OpCode.Nil,
      OpCode.Return,
    ]);
  });

  it('returns this from init again after a function inside it', () => {
    const init = methodIn('class K { init() { fun helper() {} } }', 'init');

    expect(init.chunk.code.slice(-3)).toEqual([
      ...[OpCode.GetLocal, 0],
      OpCode.Return,
    ]);
  });

  it('compiles a function named init outside a class as a function', () => {
    expect(functionIn('fun init() {}').chunk.code).toEqual([
      OpCode.Nil,
      OpCode.Return,
    ]);
  });
});

describe('compiler: inheritance', () => {
  it('copies the superclass into the class before it adds methods', () => {
    expect(codeOf('class Kettle < Pot {}')).toEqual([
      ...[OpCode.Class, 0, OpCode.DefineGlobal, 1],
      ...[OpCode.GetGlobal, 2, OpCode.GetGlobal, 3, OpCode.Inherit],
      ...[OpCode.GetGlobal, 4, OpCode.Pop],
      ...[OpCode.Pop, OpCode.Return],
    ]);
  });

  it('reads the superclass before the class', () => {
    expect(compileSource('class Kettle < Pot {}').constants).toEqual([
      'Kettle',
      'Kettle',
      'Pot',
      'Kettle',
      'Kettle',
    ]);
  });

  it('numbers the local slots of a class and its superclass', () => {
    expect(codeOf('{ var Pot; class Kettle < Pot {} }')).toEqual([
      ...[OpCode.Nil, OpCode.Class, 0],
      ...[OpCode.GetLocal, 0, OpCode.GetLocal, 1, OpCode.Inherit],
      ...[OpCode.GetLocal, 1, OpCode.Pop],
      ...[OpCode.Pop, OpCode.Pop, OpCode.Pop, OpCode.Return],
    ]);
  });

  it('closes super when a method captures it', () => {
    expect(codeOf('class Kettle < Pot { boil() { super.boil; } }')).toEqual([
      ...[OpCode.Class, 0, OpCode.DefineGlobal, 1],
      ...[OpCode.GetGlobal, 2, OpCode.GetGlobal, 3, OpCode.Inherit],
      ...[OpCode.GetGlobal, 4, OpCode.Closure, 5, OpCode.Method, 6],
      ...[OpCode.Pop, OpCode.CloseUpvalue, OpCode.Return],
    ]);
  });

  it('declares the next variable as global again', () => {
    expect(codeOf('class Kettle < Pot {} var lid;').slice(-5)).toEqual([
      ...[OpCode.Pop, OpCode.Nil],
      ...[OpCode.DefineGlobal, 5, OpCode.Return],
    ]);
  });

  it('gives the superclass read the line of the superclass name', () => {
    expect(compileSource('class Kettle\n<\nPot {}').lineAt(4)).toBe(3);
  });

  it('gives Inherit the line of the superclass name', () => {
    expect(compileSource('class Kettle\n<\nPot {}').lineAt(8)).toBe(3);
  });
});

describe('compiler: super', () => {
  const source = 'class Kettle < Pot { boil() { super.fill; } }';

  it('loads this, then the superclass, then looks the method up', () => {
    expect(methodIn(source, 'boil').chunk.code).toEqual([
      ...[OpCode.GetLocal, 0, OpCode.GetUpvalue, 0],
      ...[OpCode.GetSuper, 0, OpCode.Pop],
      ...[OpCode.Nil, OpCode.Return],
    ]);
  });

  it('keeps the method name as a constant', () => {
    expect(methodIn(source, 'boil').chunk.constants).toEqual(['fill']);
  });

  it('takes super from the scope around the method', () => {
    expect(methodIn(source, 'boil').upvalues).toEqual([
      { index: 0, isLocal: true },
    ]);
  });

  it('passes this and super down to a function inside a method', () => {
    const method = methodIn(
      'class Kettle < Pot { boil() { fun inner() { super.fill; } } }',
      'boil',
    );

    expect(firstFunctionIn(method).upvalues).toEqual([
      { index: 0, isLocal: true },
      { index: 0, isLocal: false },
    ]);
  });

  it('reads the arguments of a super call after the method', () => {
    const method = methodIn(
      'class Kettle < Pot { boil() { super.fill(true); } }',
      'boil',
    );

    expect(method.chunk.code.slice(4, 9)).toEqual([
      ...[OpCode.GetSuper, 0, OpCode.True],
      ...[OpCode.Call, 1],
    ]);
  });

  it('gives the lookup the line of the method name', () => {
    const method = methodIn(
      'class Kettle < Pot { boil() { super\n.\nfill; } }',
      'boil',
    );

    expect(method.chunk.lineAt(4)).toBe(3);
  });
});
