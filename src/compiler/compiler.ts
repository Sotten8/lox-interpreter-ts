import { Chunk, CompiledFunction, OpCode } from '../bytecode/chunk';
import type {
  BinaryOperator,
  Expr,
  FunctionStmt,
  IfStmt,
  LiteralValue,
  LogicalExpr,
  LogicalOperator,
  Stmt,
  UnaryOperator,
  VarStmt,
  WhileStmt,
} from '../syntax/ast';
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

function unsupported(kind: string): Error {
  return new Error(`The VM does not support '${kind}' yet.`);
}

class Compiler {
  private chunk = new Chunk();
  private locals: string[] = [];
  private readonly enclosingLocals: string[][] = [];
  private scopeDepth = 0;
  private line = 1;

  compile(statements: readonly Stmt[]): Chunk {
    for (const statement of statements) {
      this.statement(statement);
    }
    this.emit(OpCode.Return);
    return this.chunk;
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
      default:
        throw unsupported(stmt.kind);
    }
  }

  private functionDeclaration(stmt: FunctionStmt): void {
    if (this.scopeDepth > 0) {
      this.locals.push(stmt.name.lexeme);
    }
    const compiled = this.functionBody(stmt);
    this.emit(OpCode.Constant, this.chunk.addConstant(compiled));
    if (this.scopeDepth === 0) {
      this.emit(OpCode.DefineGlobal, this.chunk.addConstant(stmt.name.lexeme));
    }
  }

  private functionBody(stmt: FunctionStmt): CompiledFunction {
    const outerChunk = this.chunk;
    const outerLocals = this.locals;
    const outerDepth = this.scopeDepth;
    this.enclosingLocals.push(outerLocals);
    this.chunk = new Chunk();
    this.locals = [CALLEE_SLOT, ...stmt.params.map((param) => param.lexeme)];
    this.scopeDepth = 1;
    for (const statement of stmt.body) {
      this.statement(statement);
    }
    this.emit(OpCode.Nil, OpCode.Return);
    const compiled = new CompiledFunction(
      stmt.name.lexeme,
      stmt.params.length,
      this.chunk,
    );
    this.chunk = outerChunk;
    this.locals = outerLocals;
    this.scopeDepth = outerDepth;
    this.enclosingLocals.pop();
    return compiled;
  }

  private returnStatement(value: Expr | null): void {
    if (value === null) {
      this.emit(OpCode.Nil);
    } else {
      this.expression(value);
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
    const loopStart = this.chunk.code.length;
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
    if (this.scopeDepth > 0) {
      this.locals.push(stmt.name.lexeme);
    } else {
      this.emit(OpCode.DefineGlobal, this.chunk.addConstant(stmt.name.lexeme));
    }
  }

  private block(statements: readonly Stmt[]): void {
    const outerLocals = this.locals.length;
    this.scopeDepth++;
    for (const statement of statements) {
      this.statement(statement);
    }
    this.scopeDepth--;
    while (this.locals.length > outerLocals) {
      this.locals.pop();
      this.emit(OpCode.Pop);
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
        this.namedVariable(expr.name, OpCode.GetLocal, OpCode.GetGlobal);
        return;
      case 'assign':
        this.expression(expr.value);
        this.namedVariable(expr.name, OpCode.SetLocal, OpCode.SetGlobal);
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
      default:
        throw unsupported(expr.kind);
    }
  }

  private logical(expr: LogicalExpr): void {
    this.expression(expr.left);
    const endJump = this.emitJump(SHORT_CIRCUIT_CODE[expr.operator.type]);
    this.emit(OpCode.Pop);
    this.expression(expr.right);
    this.patchJump(endJump);
  }

  private namedVariable(name: Token, local: OpCode, global: OpCode): void {
    this.line = name.line;
    const slot = this.locals.lastIndexOf(name.lexeme);
    if (slot === -1) {
      if (this.enclosingLocals.some((outer) => outer.includes(name.lexeme))) {
        throw unsupported('closure');
      }
      this.emit(global, this.chunk.addConstant(name.lexeme));
    } else {
      this.emit(local, slot);
    }
  }

  private literal(value: LiteralValue): void {
    if (value === null) {
      this.emit(OpCode.Nil);
    } else if (typeof value === 'boolean') {
      this.emit(value ? OpCode.True : OpCode.False);
    } else {
      this.emit(OpCode.Constant, this.chunk.addConstant(value));
    }
  }

  private emitJump(opcode: OpCode): number {
    this.emit(opcode, 0);
    return this.chunk.code.length - 1;
  }

  private patchJump(operand: number): void {
    this.chunk.code[operand] = this.chunk.code.length;
  }

  private emit(...bytes: number[]): void {
    for (const byte of bytes) {
      this.chunk.write(byte, this.line);
    }
  }
}
