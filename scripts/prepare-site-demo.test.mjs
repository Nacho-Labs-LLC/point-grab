import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { marketingDemoSource } from './prepare-site-demo.mjs';

test('marketing deployment keeps canonical player and disables all automatic delivery', async () => {
  const source = await readFile(new URL('../examples/vanilla/main.js', import.meta.url), 'utf8');
  const output = marketingDemoSource(source);
  assert.match(output, /mcpWebhook: false/);
  assert.doesNotMatch(output, /fetch\(|localhost:3456|checkMcp|MCP server connected/);
  assert.match(output, /Browser-only demo · no AI backend connected/);
  assert.equal(output.slice(output.indexOf('const tracks = [')), source.slice(source.indexOf('const tracks = [')));
  assert.match(output, /pointGrab.showToolbar\(\)/);
});

test('canonical initialization changes fail closed rather than silently re-enable transport', () => {
  assert.throws(() => marketingDemoSource('init({ changed: true });'), /Review the marketing demo transport policy/);
});
