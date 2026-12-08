import test from 'node:test';
import assert from 'node:assert/strict';
import { actualCoreUrl } from './framework-api-url.mjs';

for (const root of ['file:///home/runner/work/point-grab/point-grab/', 'file:///workspace/relocated%20checkout/']) {
  test(`actual API observation follows the current checkout: ${root}`, () => {
    const core = new URL('packages/core/dist/index.js', root);
    for (const host of ['vanilla', 'react', 'vue', 'svelte', 'web-components', 'solid']) {
      const result = actualCoreUrl(host, 'http://127.0.0.1:5199', core);
      assert.equal(result, `http://127.0.0.1:5199/@fs${core.pathname}`);
      assert.doesNotMatch(result, /point-grab-implementation\/staging/);
    }
  });
}
test('Angular observes its real compiled main bundle on the configured origin', () => {
  assert.equal(actualCoreUrl('angular', 'http://127.0.0.1:5199'), 'http://127.0.0.1:5199/main.js');
});
test('default core URL is relative to this helper, not a producer workspace', () => {
  const core = new URL('../packages/core/dist/index.js', import.meta.url);
  assert.equal(actualCoreUrl('vanilla', 'http://127.0.0.1:5188'), `http://127.0.0.1:5188/@fs${core.pathname}`);
});
