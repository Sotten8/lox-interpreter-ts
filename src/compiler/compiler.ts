import {
  Chunk,
  CompiledFunction,
  MAX_CONSTANTS,
  MAX_JUMP,
  MAX_LOCALS,
  MAX_UPVALUES,
  OpCode,
  type UpvalueDescriptor,
} from '../bytecode/chunk';
import { assertNever } from '../common/assert-never';
import { compileErrorAt, type CompileError } from '../common/errors';
import type {
  BinaryOperator,
  ClassStmt,
  Expr,
  FunctionStmt,
  IfStmt,
  LiteralExpr,
  LogicalExpr,
  LogicalOperator,
  SetExpr,
  Stmt,
  SuperExpr,
  UnaryOperator,
  VariableExpr,
  VarStmt,
  WhileStmt,
} from '../syntax/ast';
import type { LoxValue } from '../runtime/values';
import { INIT_NAME, SUPER_NAME, THIS_NAME } from '../syntax/reserved-names';
import type { Token } from '../syntax/token';

const UNARY_CODE: Readonly<Record<UnaryOperator['type'], OpCode>> = {
  BANG: OpCode.Not,
  MINUS: OpCode.Negate,
};

const BINARY_CODE: Readonly<Record<BinaryOperator['type'], readonly OpCode[]>> =
  {
    BANG_EQUAL: [OpCode.Equal, OpCode.Not],
    EQUAL_EQUAL: [OpCode.Equal],
    GREATER: [OpCode.Greater],
    GREATER_EQUAL: [OpCode.GreaterEqual],
    LESS: [OpCode.Less],
    LESS_EQUAL: [OpCode.LessEqual],
    MINUS: [OpCode.Subtract],
    PLUS: [OpCode.Add],
    SLASH: [OpCode.Divide],
    STAR: [OpCode.Multiply],
  };

const SHORT_CIRCUIT_CODE: Readonly<Record<LogicalOperator['type'], OpCode>> = {
  AND: OpCode.JumpIfFalse,
  OR: OpCode.JumpIfTrue,
};

export interface CompileResult {
  readonly chunk: Chunk;
  readonly errors: readonly CompileError[];
}

/** Correct only for statements that `resolve` accepted without errors. */
export function compile(statements: readonly Stmt[]): CompileResult {
  return new Compiler().compile(statements);
}

class LimitError extends Error {
  readonly error: CompileError;

  constructor(token: Token, message: string) {
    super(message);
    this.error = compileErrorAt(token, message);
  }
}

const CALLEE_SLOT = '';

const GET_CODES: VariableCodes = {
  local: OpCode.GetLocal,
  upvalue: OpCode.GetUpvalue,
  global: OpCode.GetGlobal,
};

const SET_CODES: VariableCodes = {
  local: OpCode.SetLocal,
  upvalue: OpCode.SetUpvalue,
  global: OpCode.SetGlobal,
};

interface VariableCodes {
  readonly local: OpCode;
  readonly upvalue: OpCode;
  readonly global: OpCode;
}

interface Local {
  readonly name: string;
}

type FunctionKind = 'function' | 'method' | 'initializer';

interface FunctionState {
  readonly enclosing: FunctionState | null;
  readonly isInitializer: boolean;
  readonly chunk: Chunk;
  readonly locals: Local[];
  readonly captured: Set<number>;
  readonly upvalues: UpvalueDescriptor[];
  scopeDepth: number;
}

function newFunctionState(
  enclosing: FunctionState | null,
  slotNames: readonly string[],
  scopeDepth: number,
  isInitializer: boolean,
): FunctionState {
  return {
    enclosing,
    isInitializer,
    chunk: new Chunk(),
    locals: slotNames.map((name) => ({ name })),
    captured: new Set(),
    upvalues: [],
    scopeDepth,
  };
}

function findLocal(state: FunctionState, name: string): number | null {
  for (let slot = state.locals.length - 1; slot >= 0; slot--) {
    if (state.locals[slot]?.name === name) {
      return slot;
    }
  }
  return null;
}

class Compiler {
  private fn = newFunctionState(null, [], 0, false);
  private line = 1;

  compile(statements: readonly Stmt[]): CompileResult {
    const script = this.fn.chunk;
    try {
      for (const statement of statements) {
        this.statement(statement);
      }
    } catch (error) {
      if (error instanceof LimitError) {
        return { chunk: script, errors: [error.error] };
      }
      throw error;
    }
    this.emit(OpCode.Return);
    return { chunk: script, errors: [] };
  }

  private statement(stmt: Stmt): void {
    switch (stmt.kind) {
      case 'expression':
        this.expression(stmt.expression);
        this.emit(OpCode.Pop);
        return;
      case 'print':
        this.expression(stmt.expression);
        this.emit(OpCode.Print);
        return;
      case 'var':
        this.varDeclaration(stmt);
        return;
      case 'block':
        this.block(stmt.statements);
        return;
      case 'if':
        this.ifStatement(stmt);
        return;
      case 'while':
        this.whileStatement(stmt);
        return;
      case 'function':
        this.functionDeclaration(stmt);
        return;
      case 'return':
        this.returnStatement(stmt.value);
        return;
      case 'class':
        this.classDeclaration(stmt);
        return;
      // Stryker disable next-line ConditionalExpression: the switch is exhaustive
      /* v8 ignore next -- the switch is exhaustive */
      default:
        return assertNever(stmt);
    }
  }

  private classDeclaration(stmt: ClassStmt): void {
    this.declareLocal(stmt.name);
    this.emit(OpCode.Class, this.nameConstant(stmt.name));
    this.defineGlobal(stmt.name);
    const superclass = stmt.superclass;
    if (superclass === null) {
      this.methods(stmt);
      return;
    }
    this.scoped(() => {
      this.inherit(stmt.name, superclass);
      this.methods(stmt);
    });
  }

  private inherit(name: Token, superclass: VariableExpr): void {
    this.expression(superclass);
    this.addLocal(SUPER_NAME, superclass.name);
    this.namedVariable(name, GET_CODES);
    this.line = superclass.name.line;
    this.emit(OpCode.Inherit);
  }

  private methods(stmt: ClassStmt): void {
    this.namedVariable(stmt.name, GET_CODES);
    for (const method of stmt.methods) {
      this.method(method);
    }
    this.emit(OpCode.Pop);
  }

  private method(stmt: FunctionStmt): void {
    const kind = stmt.name.lexeme === INIT_NAME ? 'initializer' : 'method';
    const compiled = this.functionBody(stmt, kind);
    this.emit(OpCode.Closure, this.constant(compiled, stmt.name));
    this.emit(OpCode.Method, this.nameConstant(stmt.name));
  }

  private declareLocal(name: Token): void {
    if (this.fn.scopeDepth > 0) {
      this.addLocal(name.lexeme, name);
    }
  }

  private addLocal(name: string, token: Token): void {
    if (this.fn.locals.length >= MAX_LOCALS) {
      throw new LimitError(token, 'Too many local variables in function.');
    }
    this.fn.locals.push({ name });
  }

  private defineGlobal(name: Token): void {
    if (this.fn.scopeDepth === 0) {
      this.emit(OpCode.DefineGlobal, this.nameConstant(name));
    }
  }

  private functionDeclaration(stmt: FunctionStmt): void {
    this.declareLocal(stmt.name);
    const compiled = this.functionBody(stmt, 'function');
    this.emit(OpCode.Closure, this.constant(compiled, stmt.name));
    this.defineGlobal(stmt.name);
  }

  private functionBody(
    stmt: FunctionStmt,
    kind: FunctionKind,
  ): CompiledFunction {
    const enclosing = this.fn;
    const slotNames = [
      kind === 'function' ? CALLEE_SLOT : THIS_NAME,
      ...stmt.params.map((param) => param.lexeme),
    ];
    this.fn = newFunctionState(enclosing, slotNames, 1, kind === 'initializer');
    for (const statement of stmt.body) {
      this.statement(statement);
    }
    this.returnStatement(null);
    const compiled = new CompiledFunction(
      stmt.name.lexeme,
      stmt.params.length,
      this.fn.chunk,
      this.fn.upvalues,
    );
    this.fn = enclosing;
    return compiled;
  }

  private returnStatement(value: Expr | null): void {
    if (value !== null) {
      this.expression(value);
    } else if (this.fn.isInitializer) {
      this.emit(OpCode.GetLocal, 0);
    } else {
      this.emit(OpCode.Nil);
    }
    this.emit(OpCode.Return);
  }

  private ifStatement(stmt: IfStmt): void {
    this.expression(stmt.condition);
    const elseJump = this.emitJump(OpCode.JumpIfFalse);
    this.emit(OpCode.Pop);
    this.statement(stmt.thenBranch);
    const endJump = this.emitJump(OpCode.Jump);
    this.patchJump(elseJump, stmt.thenEnd);
    this.emit(OpCode.Pop);
    if (stmt.elseBranch !== null) {
      this.statement(stmt.elseBranch);
    }
    this.patchJump(endJump, stmt.thenEnd);
  }

  private whileStatement(stmt: WhileStmt): void {
    const loopStart = this.fn.chunk.code.length;
    this.expression(stmt.condition);
    const exitJump = this.emitJump(OpCode.JumpIfFalse);
    this.emit(OpCode.Pop);
    this.statement(stmt.body);
    this.emitLoop(loopStart, stmt.bodyEnd);
    this.patchJump(exitJump, stmt.bodyEnd);
    this.emit(OpCode.Pop);
  }

  private varDeclaration(stmt: VarStmt): void {
    if (stmt.initializer === null) {
      this.emit(OpCode.Nil);
    } else {
      this.expression(stmt.initializer);
    }
    this.declareLocal(stmt.name);
    this.defineGlobal(stmt.name);
  }

  private block(statements: readonly Stmt[]): void {
    this.scoped(() => {
      for (const statement of statements) {
        this.statement(statement);
      }
    });
  }

  private scoped(body: () => void): void {
    const outerLocals = this.fn.locals.length;
    this.fn.scopeDepth++;
    body();
    this.fn.scopeDepth--;
    for (let slot = this.fn.locals.length - 1; slot >= outerLocals; slot--) {
      const captured = this.fn.captured.delete(slot);
      this.emit(captured ? OpCode.CloseUpvalue : OpCode.Pop);
    }
    this.fn.locals.splice(outerLocals);
  }

  private expression(expr: Expr): void {
    switch (expr.kind) {
      case 'literal':
        this.literal(expr);
        return;
      case 'grouping':
        this.expression(expr.expression);
        return;
      case 'unary':
        this.expression(expr.right);
        this.line = expr.operator.line;
        this.emit(UNARY_CODE[expr.operator.type]);
        return;
      case 'binary':
        this.expression(expr.left);
        this.expression(expr.right);
        this.line = expr.operator.line;
        this.emit(...BINARY_CODE[expr.operator.type]);
        return;
      case 'variable':
        this.namedVariable(expr.name, GET_CODES);
        return;
      case 'assign':
        this.expression(expr.value);
        this.namedVariable(expr.name, SET_CODES);
        return;
      case 'logical':
        this.logical(expr);
        return;
      case 'call':
        this.expression(expr.callee);
        for (const argument of expr.args) {
          this.expression(argument);
        }
        this.line = expr.paren.line;
        this.emit(OpCode.Call, expr.args.length);
        return;
      case 'get':
        this.expression(expr.object);
        this.line = expr.name.line;
        this.emit(OpCode.GetProperty, this.nameConstant(expr.name));
        return;
      case 'set':
        this.setProperty(expr);
        return;
      case 'this':
        this.namedVariable(expr.keyword, GET_CODES, THIS_NAME);
        return;
      case 'super':
        this.superMethod(expr);
        return;
      // Stryker disable next-line ConditionalExpression: the switch is exhaustive
      /* v8 ignore next -- the switch is exhaustive */
      default:
        return assertNever(expr);
    }
  }

  private superMethod(expr: SuperExpr): void {
    this.namedVariable(expr.keyword, GET_CODES, THIS_NAME);
    this.namedVariable(expr.keyword, GET_CODES, SUPER_NAME);
    this.line = expr.method.line;
    this.emit(OpCode.GetSuper, this.nameConstant(expr.method));
  }

  private setProperty(expr: SetExpr): void {
    this.expression(expr.object);
    this.line = expr.name.line;
    this.emit(OpCode.CheckInstance);
    this.expression(expr.value);
    this.emit(OpCode.SetProperty, this.nameConstant(expr.name));
  }

  private logical(expr: LogicalExpr): void {
    this.expression(expr.left);
    const endJump = this.emitJump(SHORT_CIRCUIT_CODE[expr.operator.type]);
    this.emit(OpCode.Pop);
    this.expression(expr.right);
    this.patchJump(endJump, expr.operator);
  }

  private namedVariable(
    token: Token,
    codes: VariableCodes,
    name: string = token.lexeme,
  ): void {
    this.line = token.line;
    const slot = findLocal(this.fn, name);
    if (slot !== null) {
      this.emit(codes.local, slot);
      return;
    }
    const upvalue = this.resolveUpvalue(this.fn, name, token);
    if (upvalue !== null) {
      this.emit(codes.upvalue, upvalue);
      return;
    }
    this.emit(codes.global, this.nameConstant(token));
  }

  private resolveUpvalue(
    state: FunctionState,
    name: string,
    token: Token,
  ): number | null {
    const enclosing = state.enclosing;
    if (enclosing === null) {
      return null;
    }
    const slot = findLocal(enclosing, name);
    if (slot !== null) {
      enclosing.captured.add(slot);
      return this.addUpvalue(state, { index: slot, isLocal: true }, token);
    }
    const outer = this.resolveUpvalue(enclosing, name, token);
    if (outer !== null) {
      return this.addUpvalue(state, { index: outer, isLocal: false }, token);
    }
    return null;
  }

  private addUpvalue(
    state: FunctionState,
    wanted: UpvalueDescriptor,
    token: Token,
  ): number {
    const existing = state.upvalues.findIndex(
      (upvalue) =>
        upvalue.index === wanted.index && upvalue.isLocal === wanted.isLocal,
    );
    if (existing !== -1) {
      return existing;
    }
    if (state.upvalues.length >= MAX_UPVALUES) {
      throw new LimitError(token, 'Too many closure variables in function.');
    }
    return state.upvalues.push(wanted) - 1;
  }

  private literal({ value, token }: LiteralExpr): void {
    if (value === null) {
      this.emit(OpCode.Nil);
    } else if (typeof value === 'boolean') {
      this.emit(value ? OpCode.True : OpCode.False);
    } else {
      this.emit(OpCode.Constant, this.constant(value, token));
    }
  }

  private nameConstant(name: Token): number {
    return this.constant(name.lexeme, name);
  }

  private constant(value: LoxValue, token: Token): number {
    const index = this.fn.chunk.addConstant(value);
    if (index >= MAX_CONSTANTS) {
      throw new LimitError(token, 'Too many constants in one chunk.');
    }
    return index;
  }

  private emitJump(opcode: OpCode): number {
    this.emit(opcode, 0);
    return this.fn.chunk.code.length - 1;
  }

  private patchJump(operand: number, token: Token): void {
    const target = this.fn.chunk.code.length;
    if (target - (operand + 1) > MAX_JUMP) {
      throw new LimitError(token, 'Too much code to jump over.');
    }
    this.fn.chunk.code[operand] = target;
  }

  private emitLoop(loopStart: number, token: Token): void {
    this.emit(OpCode.Jump, loopStart);
    if (this.fn.chunk.code.length - loopStart > MAX_JUMP) {
      throw new LimitError(token, 'Loop body too large.');
    }
  }

  private emit(...bytes: number[]): void {
    for (const byte of bytes) {
      this.fn.chunk.write(byte, this.line);
    }
  }
}
