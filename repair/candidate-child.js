import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { instrument } from './patch.js';

// Validate again at the execution boundary. No filesystem path comes from a model.
const code = instrument(readFileSync(0, 'utf8'));
const harness = new URL('../experiments/verification/child.js', import.meta.url).href;
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL === harness && specifier === './fixtures.js') {
      return { url: `data:text/javascript,${encodeURIComponent(code)}`, shortCircuit: true };
    }
    return next(specifier, context);
  },
});
await import(harness);
