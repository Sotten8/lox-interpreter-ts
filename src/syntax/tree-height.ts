import type { Expr, Stmt } from './ast';

type Node = Expr | Stmt;

function childrenOf(node: Node): readonly Node[] {
  switch (node.kind) {
    case 'literal':
    case 'variable':
    case 'this':
    case 'super':
      return [];
    case 'grouping':
    case 'expression':
    case 'print':
      return [node.expression];
    case 'unary':
      return [node.right];
    case 'binary':
    case 'logical':
      return [node.left, node.right];
    case 'assign':
      return [node.value];
    case 'call':
      return [node.callee, ...node.args];
    case 'get':
      return [node.object];
    case 'set':
      return [node.object, node.value];
    case 'var':
      return node.initializer === null ? [] : [node.initializer];
    case 'block':
      return node.statements;
    case 'if':
      return node.elseBranch === null
        ? [node.condition, node.thenBranch]
        : [node.condition, node.thenBranch, node.elseBranch];
    case 'while':
      return [node.condition, node.body];
    case 'function':
      return node.body;
    case 'return':
      return node.value === null ? [] : [node.value];
    case 'class':
      return node.methods;
  }
}

export function isTallerThan(root: Stmt, limit: number): boolean {
  const pending: { node: Node; level: number }[] = [{ node: root, level: 1 }];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    if (next.level > limit) {
      return true;
    }
    for (const node of childrenOf(next.node)) {
      pending.push({ node, level: next.level + 1 });
    }
  }
  return false;
}
