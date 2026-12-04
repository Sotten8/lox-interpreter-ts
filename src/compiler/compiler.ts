import {
  Chunk,
  CompiledFunction,
  OpCode,
  type UpvalueDescriptor,
} from '../bytecode/chunk';
import { assertNever } from '../common/assert-never';
import type {
  BinaryOperator,
  ClassStmt,
  Expr,
  FunctionStmt,
  IfStmt,
  LiteralValue,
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

export function compile(statements: readonly Stmt[]): Chunk {
  return new Compiler().compile(statements);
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
  isCaptured: boolean;
}

type FunctionKind = 'function' | 'method' | 'initializer';

interface FunctionState {
  readonly enclosing: FunctionState | null;
  readonly isInitializer: boolean;
  readonly chunk: Chunk;
  readonly locals: Local[];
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
    locals: slotNames.map((name) => ({ name, isCaptured: false })),
    upvalues: [],
    scopeDepth,
  };
}

function findLocal(state: FunctionState, name: string): number {
  for (let slot = state.locals.length - 1; slot >= 0; slot--) {
    if (state.locals[slot]?.name === name) {
      return slot;
    }
  }
  return -1;
}

class Compiler {
  private fn = newFunctionState(null, [], 0, false);
  private line = 1;

  compile(statements: readonly Stmt[]): Chunk {
    for (const statement of statements) {
      this.statement(statement);
    }
    this.emit(OpCode.Return);
    return this.fn.chunk;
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
      default:
        return assertNever(stmt);
    }
  }

  private classDeclaration(stmt: ClassStmt): void {
    this.declareLocal(stmt.name);
    this.emit(OpCode.Class, this.fn.chunk.addConstant(stmt.name.lexeme));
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
    this.addLocal(SUPER_NAME);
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
    const name = stmt.name.lexeme;
    const kind = name === INIT_NAME ? 'initializer' : 'method';
    const compiled = this.functionBody(stmt, kind);
    this.emit(OpCode.Closure, this.fn.chunk.addConstant(compiled));
    this.emit(OpCode.Method, this.fn.chunk.addConstant(name));
  }

  private declareLocal(name: Token): void {
    if (this.fn.scopeDepth > 0) {
      this.addLocal(name.lexeme);
    }
  }

  private addLocal(name: string): void {
    this.fn.locals.push({ name, isCaptured: false });
  }

  private defineGlobal(name: Token): void {
    if (this.fn.scopeDepth === 0) {
      this.emit(OpCode.DefineGlobal, this.fn.chunk.addConstant(name.lexeme));
    }
  }

  private functionDeclaration(stmt: FunctionStmt): void {
    this.declareLocal(stmt.name);
    const compiled = this.functionBody(stmt, 'function');
    this.emit(OpCode.Closure, this.fn.chunk.addConstant(compiled));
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
    this.patchJump(elseJump);
    this.emit(OpCode.Pop);
    if (stmt.elseBranch !== null) {
      this.statement(stmt.elseBranch);
    }
    this.patchJump(endJump);
  }

  private whileStatement(stmt: WhileStmt): void {
    const loopStart = this.fn.chunk.code.length;
    this.expression(stmt.condition);
    const exitJump = this.emitJump(OpCode.JumpIfFalse);
    this.emit(OpCode.Pop);
    this.statement(stmt.body);
    this.emit(OpCode.Jump, loopStart);
    this.patchJump(exitJump);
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
    while (this.fn.locals.length > outerLocals) {
      const local = this.fn.locals.pop();
      this.emit(local?.isCaptured ? OpCode.CloseUpvalue : OpCode.Pop);
    }
  }

  private expression(expr: Expr): void {
    switch (expr.kind) {
      case 'literal':
        this.literal(expr.value);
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
        this.emit(
          OpCode.GetProperty,
          this.fn.chunk.addConstant(expr.name.lexeme),
        );
        return;
      case 'set':
        this.setProperty(expr);
        return;
      case 'this':
        this.namedVariable(expr.keyword, GET_CODES);
        return;
      case 'super':
        this.superMethod(expr);
        return;
      default:
        return assertNever(expr);
    }
  }

  private superMethod(expr: SuperExpr): void {
    this.namedVariable({ ...expr.keyword, lexeme: THIS_NAME }, GET_CODES);
    this.namedVariable(expr.keyword, GET_CODES);
    this.line = expr.method.line;
    this.emit(OpCode.GetSuper, this.fn.chunk.addConstant(expr.method.lexeme));
  }

  private setProperty(expr: SetExpr): void {
    this.expression(expr.object);
    this.line = expr.name.line;
    this.emit(OpCode.CheckInstance);
    this.expression(expr.value);
    this.emit(OpCode.SetProperty, this.fn.chunk.addConstant(expr.name.lexeme));
  }

  private logical(expr: LogicalExpr): void {
    this.expression(expr.left);
    const endJump = this.emitJump(SHORT_CIRCUIT_CODE[expr.operator.type]);
    this.emit(OpCode.Pop);
    this.expression(expr.right);
    this.patchJump(endJump);
  }

  private namedVariable(name: Token, codes: VariableCodes): void {
    this.line = name.line;
    const slot = findLocal(this.fn, name.lexeme);
    if (slot !== -1) {
      this.emit(codes.local, slot);
      return;
    }
    const upvalue = this.resolveUpvalue(this.fn, name.lexeme);
    if (upvalue !== -1) {
      this.emit(codes.upvalue, upvalue);
      return;
    }
    this.emit(codes.global, this.fn.chunk.addConstant(name.lexeme));
  }

  private resolveUpvalue(state: FunctionState, name: string): number {
    const enclosing = state.enclosing;
    if (enclosing === null) {
      return -1;
    }
    const slot = findLocal(enclosing, name);
    const local = enclosing.locals[slot];
    if (local !== undefined) {
      local.isCaptured = true;
      return this.addUpvalue(state, { index: slot, isLocal: true });
    }
    const outer = this.resolveUpvalue(enclosing, name);
    if (outer !== -1) {
      return this.addUpvalue(state, { index: outer, isLocal: false });
    }
    return -1;
  }

  private addUpvalue(state: FunctionState, wanted: UpvalueDescriptor): number {
    const existing = state.upvalues.findIndex(
      (upvalue) =>
        upvalue.index === wanted.index && upvalue.isLocal === wanted.isLocal,
    );
    if (existing !== -1) {
      return existing;
    }
    return state.upvalues.push(wanted) - 1;
  }

  private literal(value: LiteralValue): void {
    if (value === null) {
      this.emit(OpCode.Nil);
    } else if (typeof value === 'boolean') {
      this.emit(value ? OpCode.True : OpCode.False);
    } else {
      this.emit(OpCode.Constant, this.fn.chunk.addConstant(value));
    }
  }

  private emitJump(opcode: OpCode): number {
    this.emit(opcode, 0);
    return this.fn.chunk.code.length - 1;
  }

  private patchJump(operand: number): void {
    this.fn.chunk.code[operand] = this.fn.chunk.code.length;
  }

  private emit(...bytes: number[]): void {
    for (const byte of bytes) {
      this.fn.chunk.write(byte, this.line);
    }
  }
}
