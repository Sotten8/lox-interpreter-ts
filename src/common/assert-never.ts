// Stryker disable all: only reachable through a node the types forbid
/* v8 ignore start -- only reachable through a node the types forbid */
export function assertNever(value: never): never {
  throw new Error(`Unexpected value: ${JSON.stringify(value)}`);
}
/* v8 ignore stop */
