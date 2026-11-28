import fc from 'fast-check';

// A fixed seed makes a run repeatable. `npm run test:random` uses new seeds.
if (process.env['MODE'] !== 'random') {
  fc.configureGlobal({ seed: 20261205 });
}
