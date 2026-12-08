import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';
import * as esm from '@maheshmthorat/env-drift';
import { project } from './helpers.ts';

const require = createRequire(import.meta.url);

describe('package', () => {
  it('exposes the same API from the ESM and CommonJS builds', () => {
    const cjs = require('@maheshmthorat/env-drift') as typeof esm;
    assert.deepEqual(Object.keys(cjs).sort(), Object.keys(esm).sort());
    const p = project({ '.env.example': 'PORT=3000\n', '.env': 'PORT=4000\n' });
    assert.equal(cjs.loadEnv<{ PORT: number }>({ cwd: p.dir, processEnv: {} }).PORT, 4000);
  });

  it('keeps VERSION in sync with package.json', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
    assert.equal(esm.VERSION, pkg.version);
  });

  it('keeps PACKAGE_NAME in sync with package.json', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { name: string };
    assert.equal(esm.PACKAGE_NAME, pkg.name);
  });

  it('has no runtime dependencies', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as Record<string, unknown>;
    assert.equal(pkg.dependencies, undefined);
  });
});
