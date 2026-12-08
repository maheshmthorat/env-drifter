// Mark the CommonJS build as CommonJS (the package itself is "type": "module")
// and make the CLI executable for local runs.
import { chmodSync, writeFileSync } from 'node:fs';

writeFileSync(new URL('../dist/cjs/package.json', import.meta.url), '{\n  "type": "commonjs"\n}\n');
chmodSync(new URL('../dist/esm/cli.js', import.meta.url), 0o755);
