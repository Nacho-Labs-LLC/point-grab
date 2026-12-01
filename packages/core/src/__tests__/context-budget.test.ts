import { describe, expect, it } from 'vitest';
import { boundContext, CONTEXT_OMITTED } from '../clipboard/context-budget';

const markerCost = CONTEXT_OMITTED.length + 1;

describe('atomic context truncation', () => {
  it.each(['$f1', '$f10', '$f123', '$c1', '$c10', '$c123'])('never shortens %s at any token boundary', (reference) => {
    for (const prefix of ['target: ', 'source: ', 'via: Component@', 'plugin transformed: ']) {
      const text = prefix + reference + ':123:45\n' + 'x'.repeat(200);
      for (let cut = 1; cut < reference.length; cut++) {
        const result = boundContext(text, prefix.length + cut + markerCost);
        expect(result, `${prefix}${reference}, cut ${cut}`).not.toMatch(/\$[fc]?\d*/);
        expect(result).toContain(CONTEXT_OMITTED);
        expect(result.length).toBeLessThanOrEqual(prefix.length + cut + markerCost);
      }
    }
  });

  it.each(['source: $f123:123:45', 'via: Component@$f123:123:45', 'source: src/Component.tsx:123:45'])('omits a partial location field instead of reporting a different location: %s', (field) => {
    const text = field + '\n' + 'x'.repeat(200);
    for (let cut = 1; cut < field.length; cut++) {
      const result = boundContext(text, cut + markerCost);
      expect(result, `cut ${cut}`).not.toMatch(/^(source:|via:)/m);
      expect(result).toContain(CONTEXT_OMITTED);
    }
    expect(boundContext(text, field.length + markerCost)).toContain(field);
  });

  it('omits a partial source in the target/source preservation branch', () => {
    const target = 'target: ' + 'x'.repeat(100);
    const source = 'source: ' + 'a'.repeat(20) + '$f123:123:45';
    const text = `${target}\n${source}\n${'x'.repeat(300)}`;
    for (let limit = 60; limit < 180; limit++) {
      const result = boundContext(text, limit);
      const retainedSource = result.split('\n').find(line => line.startsWith('source:'));
      expect(retainedSource, `limit ${limit}`).toBeOneOf([undefined, source]);
      expect(result.length).toBeLessThanOrEqual(limit);
      expect(result).toContain(CONTEXT_OMITTED);
    }
  });
});
