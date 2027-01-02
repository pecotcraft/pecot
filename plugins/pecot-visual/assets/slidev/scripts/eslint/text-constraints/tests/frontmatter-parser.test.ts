/**
@module-tag component
*/
import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { parseFrontmatter } from '@v-slidev/eslint-shared';
import { explains } from '../../../../../../../../tools/living-docs/src/vitest/explains.js';
import { testFeature } from '../../../../../../../../tools/living-docs/src/vitest/test-feature.js';
import { givenStepSync, thenStepSync, whenStep } from '../../../../../../../../tools/living-docs/src/vitest/step.js';

testFeature('PV-MCP-SLIDE_LINT');

describe('parseFrontmatter', () => {
  it('YAML の最上位が文字列だと、null を返す', async () => {
    await explains('`parseFrontmatter` が最上位を文字列とする YAML を扱うテストです。YAML の最上位が文字列の場合に、`null` が返ることを確認します。');
    const input = givenStepSync('最上位が文字列の YAML を含む frontmatter がある', () => '---\n"hello"\n---\n');
    const result = await whenStep('frontmatter を解析する', () => parseFrontmatter(input));
    thenStepSync('null を返す', () => {
      assert.strictEqual(result, null);
    });
  });

  it('YAML の最上位が配列だと、null を返す', async () => {
    await explains('`parseFrontmatter` が最上位を配列とする YAML を扱うテストです。YAML の最上位が配列の場合に、`null` が返ることを確認します。');
    const input = givenStepSync('最上位が配列の YAML を含む frontmatter がある', () => '---\n- a\n- b\n---\n');
    const result = await whenStep('frontmatter を解析する', () => parseFrontmatter(input));
    thenStepSync('null を返す', () => {
      assert.strictEqual(result, null);
    });
  });

  it('YAML が不正だと、null を返す', async () => {
    await explains('`parseFrontmatter` が不正な YAML を扱うテストです。YAML の構文が不正な場合に、例外を発生させず `null` が返ることを確認します。');
    const input = givenStepSync('構文が不正な YAML を含む frontmatter がある', () => '---\nkey: [unclosed\n---\n');
    const result = await whenStep('frontmatter を解析する', () => parseFrontmatter(input));
    thenStepSync('null を返す', () => {
      assert.strictEqual(result, null);
    });
  });
});
