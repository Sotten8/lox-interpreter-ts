import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { cpus, release, type } from 'node:os';
import { join } from 'node:path';
import { formatError } from '../../src/common/errors';
import { BACKENDS, run, type Backend } from '../../src/run';

const SUITE = join(import.meta.dirname, '..', 'official', 'suite', 'benchmark');

const PROGRAMS = [
  'binary_trees',
  'equality',
  'fib',
  'instantiation',
  'invocation',
  'method_call',
  'properties',
  'trees',
  'zoo',
];

const DEFAULT_RUNS = 3;

const COLUMNS = ['program', 'tree-walker, s', 'VM, s', 'VM speed-up'];

const NAME_WIDTH = Math.max(...PROGRAMS.map((name) => name.length));

function row([name = '', ...numbers]: readonly string[]): string {
  const aligned = numbers.map((number, index) =>
    number.padStart(COLUMNS[index + 1]?.length ?? 0),
  );
  return `| ${[name.padEnd(NAME_WIDTH), ...aligned].join(' | ')} |`;
}

function timeHere(program: string, backend: Backend): number {
  const source = readFileSync(join(SUITE, `${program}.lox`), 'utf8');
  const start = performance.now();
  const result = run(source, { backend, output: () => {} });
  const elapsed = performance.now() - start;
  if (result.exitCode !== 0) {
    throw new Error(
      `${program} on ${backend}: ${result.errors.map(formatError).join('\n')}`,
    );
  }
  return elapsed;
}

function timeInNewProcess(program: string, backend: Backend): number {
  const child = spawnSync(
    process.execPath,
    ['--import', 'tsx', import.meta.filename, '--one', program, backend],
    { encoding: 'utf8' },
  );
  if (child.status !== 0) {
    throw new Error(child.stderr);
  }
  return Number(child.stdout);
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const below = sorted[(sorted.length - 1) >> 1] ?? NaN;
  const above = sorted[sorted.length >> 1] ?? NaN;
  return (below + above) / 2;
}

function measure(program: string, runs: number): Record<Backend, number> {
  const times: Record<Backend, number[]> = { tree: [], vm: [] };
  for (let round = 0; round < runs; round++) {
    for (const backend of BACKENDS) {
      times[backend].push(timeInNewProcess(program, backend));
    }
  }
  return { tree: median(times.tree), vm: median(times.vm) };
}

function resultRow(
  name: string,
  { tree, vm }: Record<Backend, number>,
): string {
  const seconds = (time: number): string => (time / 1000).toFixed(2);
  return row([name, seconds(tree), seconds(vm), `${(tree / vm).toFixed(2)}x`]);
}

function report(args: readonly string[]): void {
  const runs = Number(args.find((arg) => /^\d+$/.test(arg)) ?? DEFAULT_RUNS);
  const wanted = args.filter((arg) => !/^\d+$/.test(arg));
  const unknown = wanted.filter((name) => !PROGRAMS.includes(name));
  if (runs < 1 || unknown.length > 0) {
    throw new Error(
      `Usage: npm run benchmark -- [runs] [${PROGRAMS.join(' | ')}]...`,
    );
  }

  console.log(
    `Node ${process.version}, ${type()} ${release()}, ${cpus()[0]?.model}`,
  );
  console.log(`Median of ${runs} runs, every run in a new process.`);
  console.log('VM speed-up is tree-walker time divided by VM time.\n');
  console.log(row(COLUMNS));
  console.log(
    row(
      COLUMNS.map((title, index) =>
        index === 0
          ? '-'.repeat(NAME_WIDTH)
          : `${'-'.repeat(title.length - 1)}:`,
      ),
    ),
  );
  const programs = wanted.length > 0 ? wanted : PROGRAMS;
  const total: Record<Backend, number> = { tree: 0, vm: 0 };
  for (const program of programs) {
    const medians = measure(program, runs);
    for (const backend of BACKENDS) {
      total[backend] += medians[backend];
    }
    console.log(resultRow(program, medians));
  }
  if (programs.length > 1) {
    console.log(resultRow('total', total));
  }
}

const [first, program, backend] = process.argv.slice(2);

if (first === '--one') {
  process.stdout.write(String(timeHere(program ?? '', backend as Backend)));
} else {
  report(process.argv.slice(2));
}
