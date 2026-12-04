import type { Token, TokenType } from './token';

export type LiteralValue = number | string | boolean | null;

export type Operator<Type extends TokenType> = Token & { readonly type: Type };

export type UnaryOperator = Operator<'BANG' | 'MINUS'>;

export type BinaryOperator = Operator<
  | 'BANG_EQUAL'
  | 'EQUAL_EQUAL'
  | 'GREATER'
  | 'GREATER_EQUAL'
  | 'LESS'
  | 'LESS_EQUAL'
  | 'MINUS'
  | 'PLUS'
  | 'SLASH'
  | 'STAR'
>;

export type LogicalOperator = Operator<'AND' | 'OR'>;

export interface LiteralExpr {
  readonly kind: 'literal';
  readonly value: LiteralValue;
  readonly token: Token;
}

export interface GroupingExpr {
  readonly kind: 'grouping';
  readonly expression: Expr;
}

export interface UnaryExpr {
  readonly kind: 'unary';
  readonly operator: UnaryOperator;
  readonly right: Expr;
}

export interface BinaryExpr {
  readonly kind: 'binary';
  readonly left: Expr;
  readonly operator: BinaryOperator;
  readonly right: Expr;
}

export interface LogicalExpr {
  readonly kind: 'logical';
  readonly left: Expr;
  readonly operator: LogicalOperator;
  readonly right: Expr;
}

export interface VariableExpr {
  readonly kind: 'variable';
  readonly name: Token;
}

export interface AssignExpr {
  readonly kind: 'assign';
  readonly name: Token;
  readonly value: Expr;
}

export interface CallExpr {
  readonly kind: 'call';
  readonly callee: Expr;
  readonly paren: Token;
  readonly args: readonly Expr[];
}

export interface GetExpr {
  readonly kind: 'get';
  readonly object: Expr;
  readonly name: Token;
}

export interface SetExpr {
  readonly kind: 'set';
  readonly object: Expr;
  readonly name: Token;
  readonly value: Expr;
}

export interface ThisExpr {
  readonly kind: 'this';
  readonly keyword: Token;
}

export interface SuperExpr {
  readonly kind: 'super';
  readonly keyword: Token;
  readonly method: Token;
}

export type Expr =
  | LiteralExpr
  | GroupingExpr
  | UnaryExpr
  | BinaryExpr
  | LogicalExpr
  | VariableExpr
  | AssignExpr
  | CallExpr
  | GetExpr
  | SetExpr
  | ThisExpr
  | SuperExpr;

export interface ExpressionStmt {
  readonly kind: 'expression';
  readonly expression: Expr;
}

export interface PrintStmt {
  readonly kind: 'print';
  readonly expression: Expr;
}

export interface VarStmt {
  readonly kind: 'var';
  readonly name: Token;
  readonly initializer: Expr | null;
}

export interface BlockStmt {
  readonly kind: 'block';
  readonly statements: readonly Stmt[];
}

export interface IfStmt {
  readonly kind: 'if';
  readonly condition: Expr;
  readonly thenBranch: Stmt;
  readonly thenEnd: Token;
  readonly elseBranch: Stmt | null;
}

export interface WhileStmt {
  readonly kind: 'while';
  readonly condition: Expr;
  readonly body: Stmt;
  readonly bodyEnd: Token;
}

export interface FunctionStmt {
  readonly kind: 'function';
  readonly name: Token;
  readonly params: readonly Token[];
  readonly body: readonly Stmt[];
}

export interface ReturnStmt {
  readonly kind: 'return';
  readonly keyword: Token;
  readonly value: Expr | null;
}

export interface ClassStmt {
  readonly kind: 'class';
  readonly name: Token;
  readonly superclass: VariableExpr | null;
  readonly methods: readonly FunctionStmt[];
}

export type Stmt =
  | ExpressionStmt
  | PrintStmt
  | VarStmt
  | BlockStmt
  | IfStmt
  | WhileStmt
  | FunctionStmt
  | ReturnStmt
  | ClassStmt;
