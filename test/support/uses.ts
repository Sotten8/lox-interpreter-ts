const USES: readonly unknown[] = ['variable', 'assign', 'this', 'super'];

export const usesIn = (node: unknown): object[] => {
  if (typeof node !== 'object' || node === null) {
    return [];
  }
  const inner = Object.values(node).flatMap(usesIn);
  return 'kind' in node && USES.includes(node.kind) ? [node, ...inner] : inner;
};
