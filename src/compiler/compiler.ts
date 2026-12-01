import { Chunk, OpCode } from '../bytecode/chunk';
import type {
  BinaryOperator,
  Expr,
  LiteralValue,
  Stmt,
  UnaryOperator,
  VarStmt,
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

export function compile(statements: readonly Stmt[]): Chunk {
  return new Compiler().compile(statements);
}

function unsupported(kind: string): Error {
  return new Error(`The VM does not support '${kind}' yet.`);
}

class Compiler {
  private readonly chunk = new Chunk();
  private readonly locals: string[] = [];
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
      default:
        throw unsupported(stmt.kind);
    }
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
      default:
        throw unsupported(expr.kind);
    }
  }

  private namedVariable(name: Token, local: OpCode, global: OpCode): void {
    this.line = name.line;
    const slot = this.locals.lastIndexOf(name.lexeme);
    if (slot === -1) {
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

  private emit(...bytes: number[]): void {
    for (const byte of bytes) {
      this.chunk.write(byte, this.line);
    }
  }
}
