/**
@module-tag component-integration
*/
import { afterAll, test } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert';
import { RuleTester } from 'eslint';
import markdown from '@eslint/markdown';
import { extractFrontmatterText, parseFrontmatter, getClicksValidation } from '@v-slidev/eslint-shared';
import {
  calculateExpectedClicks,
  validateClicks,
  validateClicksCount,
  validateClicksRequired,
} from '../lib/utils/clicks-validator.ts';
import validateClicksRule from '../lib/rules/validate-clicks.ts';
import { explains } from '../../../../../../../../tools/living-docs/src/vitest/explains.js';
import { testFeature } from '../../../../../../../../tools/living-docs/src/vitest/test-feature.js';
import { givenStepSync, whenStepSync, thenStepSync } from '../../../../../../../../tools/living-docs/src/vitest/step.js';

testFeature('PV-MCP-SLIDE_LINT');

test('frontmatter があるテキストを渡すと、その本文を取り出す', async () => {
  await explains('`extractFrontmatterText` のテストです。frontmatter を持つテキストの場合に、前後の `---` を除いた frontmatter の本文を取り出すことを確認します。');
  const text = givenStepSync('layout と clicks を持つ frontmatter のテキストがある', () => '---\nlayout: agenda\nclicks: 2\n---\n');
  const result = whenStepSync('extractFrontmatterText を呼ぶ', () => extractFrontmatterText(text));
  thenStepSync('前後の --- を除いた frontmatter の本文を返す', () => {
    assert.strictEqual(result, 'layout: agenda\nclicks: 2');
  });
});

test('frontmatter が無いテキストを渡すと、本文を取り出せず null を返す', async () => {
  await explains('`extractFrontmatterText` のテストです。frontmatter を持たないテキストの場合に、`null` を返すことを確認します。');
  const text = givenStepSync('frontmatter の無いテキストがある', () => '# Title\nContent');
  const result = whenStepSync('extractFrontmatterText を呼ぶ', () => extractFrontmatterText(text));
  thenStepSync('null を返す', () => {
    assert.strictEqual(result, null);
  });
});

test('空文字列を渡すと、本文を取り出せず null を返す', async () => {
  await explains('`extractFrontmatterText` のテストです。空の文字列を渡した場合に、`null` を返すことを確認します。');
  const text = givenStepSync('空の文字列がある', () => '');
  const result = whenStepSync('extractFrontmatterText を呼ぶ', () => extractFrontmatterText(text));
  thenStepSync('null を返す', () => {
    assert.strictEqual(result, null);
  });
});

test('閉じの --- が無いテキストを渡すと、本文を取り出せず null を返す', async () => {
  await explains('`extractFrontmatterText` のテストです。終端の `---` が存在しないテキストの場合に、`null` を返すことを確認します。');
  const text = givenStepSync('終端の --- が無い frontmatter のテキストがある', () => '---\nlayout: default\n');
  const result = whenStepSync('extractFrontmatterText を呼ぶ', () => extractFrontmatterText(text));
  thenStepSync('null を返す', () => {
    assert.strictEqual(result, null);
  });
});

test('layout と clicks を含む frontmatter を渡すと、両方をパースする', async () => {
  await explains('`parseFrontmatter` のテストです。`layout` と `clicks` を含む frontmatter の場合に、両方の値を解析して取得することを確認します。');
  const text = givenStepSync('layout と clicks を持つ frontmatter のテキストがある', () => '---\nlayout: agenda\nclicks: 2\n---\n');
  const fm = whenStepSync('parseFrontmatter を呼ぶ', () => parseFrontmatter(text) as { layout: string; clicks: number });
  thenStepSync('layout と clicks の値を取得する', () => {
    assert.strictEqual(fm.layout, 'agenda');
    assert.strictEqual(fm.clicks, 2);
  });
});

test('items 配列を含む frontmatter を渡すと、配列をパースする', async () => {
  await explains('`parseFrontmatter` のテストです。`items` の配列を含む frontmatter の場合に、配列の要素数と各要素の値を解析して取得することを確認します。');
  const text = givenStepSync('items の配列を持つ frontmatter のテキストがある', () => `---
layout: agenda
clicks: 2
titleContent:
  type: heading
  title: "AGENDA"
items:
  - section: "プロジェクト概要"
    time: "10 min"
    description: "背景と目的"
  - section: "技術"
    time: "15 min"
    description: "システム構成"
---
`);
  const fm = whenStepSync('parseFrontmatter を呼ぶ', () =>
    parseFrontmatter(text) as {
      layout: string;
      clicks: number;
      items: Array<{ section: string }>;
    },
  );
  thenStepSync('2 件の items を、各要素の値とともに取得する', () => {
    assert.strictEqual(fm.layout, 'agenda');
    assert.strictEqual(fm.items.length, 2);
    assert.strictEqual(fm.clicks, 2);
    assert.strictEqual(fm.items[0].section, 'プロジェクト概要');
  });
});

test('frontmatter が無いテキストを渡すと、パース結果は null になる', async () => {
  await explains('`parseFrontmatter` のテストです。frontmatter を持たないテキストの場合に、`null` を返すことを確認します。');
  const text = givenStepSync('frontmatter の無いテキストがある', () => '# Title\nContent');
  const result = whenStepSync('parseFrontmatter を呼ぶ', () => parseFrontmatter(text));
  thenStepSync('null を返す', () => {
    assert.strictEqual(result, null);
  });
});

test('空文字列を渡すと、パース結果は null になる', async () => {
  await explains('`parseFrontmatter` のテストです。空の文字列を渡した場合に、`null` を返すことを確認します。');
  const text = givenStepSync('空の文字列がある', () => '');
  const result = whenStepSync('parseFrontmatter を呼ぶ', () => parseFrontmatter(text));
  thenStepSync('null を返す', () => {
    assert.strictEqual(result, null);
  });
});

test('空の frontmatter を渡すと、パース結果は null になる', async () => {
  await explains('`parseFrontmatter` のテストです。内容を持たない frontmatter の場合に、`null` を返すことを確認します。');
  const text = givenStepSync('内容を持たない frontmatter のテキストがある', () => '---\n---\n');
  const result = whenStepSync('parseFrontmatter を呼ぶ', () => parseFrontmatter(text));
  thenStepSync('null を返す', () => {
    assert.strictEqual(result, null);
  });
});

test('項目が 0 件だと、期待する clicks は 0 になる', async () => {
  await explains('項目数から期待する clicks を求める `calculateExpectedClicks` のテストです。1 ページあたり 6 件で項目が 0 件の場合に、期待する clicks が 0 になることを確認します。');
  const input = givenStepSync('項目が 0 件で、1 ページに 6 件まで載せる設定がある', () => ({ itemCount: 0, perPage: 6 }));
  const result = whenStepSync('期待する clicks を求める', () => calculateExpectedClicks(input.itemCount, input.perPage));
  thenStepSync('期待する clicks として 0 を返す', () => {
    assert.strictEqual(result, 0);
  });
});

test('項目が 3 件だと、期待する clicks は 0 になる', async () => {
  await explains('項目数から期待する clicks を求める `calculateExpectedClicks` のテストです。1 ページあたり 6 件で項目が 3 件の場合に、期待する clicks が 0 になることを確認します。');
  const input = givenStepSync('項目が 3 件で、1 ページに 6 件まで載せる設定がある', () => ({ itemCount: 3, perPage: 6 }));
  const result = whenStepSync('期待する clicks を求める', () => calculateExpectedClicks(input.itemCount, input.perPage));
  thenStepSync('期待する clicks として 0 を返す', () => {
    assert.strictEqual(result, 0);
  });
});

test('項目が 6 件だと、期待する clicks は 0 になる', async () => {
  await explains('項目数から期待する clicks を求める `calculateExpectedClicks` のテストです。1 ページあたり 6 件で項目が 6 件の場合に、期待する clicks が 0 になることを確認します。');
  const input = givenStepSync('項目が 6 件で、1 ページに 6 件まで載せる設定がある', () => ({ itemCount: 6, perPage: 6 }));
  const result = whenStepSync('期待する clicks を求める', () => calculateExpectedClicks(input.itemCount, input.perPage));
  thenStepSync('期待する clicks として 0 を返す', () => {
    assert.strictEqual(result, 0);
  });
});

test('項目が 7 件だと、期待する clicks は 1 になる', async () => {
  await explains('項目数から期待する clicks を求める `calculateExpectedClicks` のテストです。1 ページあたり 6 件で項目が 7 件の場合に、期待する clicks が 1 になることを確認します。');
  const input = givenStepSync('項目が 7 件で、1 ページに 6 件まで載せる設定がある', () => ({ itemCount: 7, perPage: 6 }));
  const result = whenStepSync('期待する clicks を求める', () => calculateExpectedClicks(input.itemCount, input.perPage));
  thenStepSync('期待する clicks として 1 を返す', () => {
    assert.strictEqual(result, 1);
  });
});

test('項目が 12 件だと、期待する clicks は 1 になる', async () => {
  await explains('項目数から期待する clicks を求める `calculateExpectedClicks` のテストです。1 ページあたり 6 件で項目が 12 件の場合に、期待する clicks が 1 になることを確認します。');
  const input = givenStepSync('項目が 12 件で、1 ページに 6 件まで載せる設定がある', () => ({ itemCount: 12, perPage: 6 }));
  const result = whenStepSync('期待する clicks を求める', () => calculateExpectedClicks(input.itemCount, input.perPage));
  thenStepSync('期待する clicks として 1 を返す', () => {
    assert.strictEqual(result, 1);
  });
});

test('項目が 13 件だと、期待する clicks は 2 になる', async () => {
  await explains('項目数から期待する clicks を求める `calculateExpectedClicks` のテストです。1 ページあたり 6 件で項目が 13 件の場合に、期待する clicks が 2 になることを確認します。');
  const input = givenStepSync('項目が 13 件で、1 ページに 6 件まで載せる設定がある', () => ({ itemCount: 13, perPage: 6 }));
  const result = whenStepSync('期待する clicks を求める', () => calculateExpectedClicks(input.itemCount, input.perPage));
  thenStepSync('期待する clicks として 2 を返す', () => {
    assert.strictEqual(result, 2);
  });
});

test('項目が 16 件だと、期待する clicks は 2 になる', async () => {
  await explains('項目数から期待する clicks を求める `calculateExpectedClicks` のテストです。1 ページあたり 6 件で項目が 16 件の場合に、期待する clicks が 2 になることを確認します。');
  const input = givenStepSync('項目が 16 件で、1 ページに 6 件まで載せる設定がある', () => ({ itemCount: 16, perPage: 6 }));
  const result = whenStepSync('期待する clicks を求める', () => calculateExpectedClicks(input.itemCount, input.perPage));
  thenStepSync('期待する clicks として 2 を返す', () => {
    assert.strictEqual(result, 2);
  });
});

test('項目が 18 件だと、期待する clicks は 2 になる', async () => {
  await explains('項目数から期待する clicks を求める `calculateExpectedClicks` のテストです。1 ページあたり 6 件で項目が 18 件の場合に、期待する clicks が 2 になることを確認します。');
  const input = givenStepSync('項目が 18 件で、1 ページに 6 件まで載せる設定がある', () => ({ itemCount: 18, perPage: 6 }));
  const result = whenStepSync('期待する clicks を求める', () => calculateExpectedClicks(input.itemCount, input.perPage));
  thenStepSync('期待する clicks として 2 を返す', () => {
    assert.strictEqual(result, 2);
  });
});

test('項目が 19 件だと、期待する clicks は 3 になる', async () => {
  await explains('項目数から期待する clicks を求める `calculateExpectedClicks` のテストです。1 ページあたり 6 件で項目が 19 件の場合に、期待する clicks が 3 になることを確認します。');
  const input = givenStepSync('項目が 19 件で、1 ページに 6 件まで載せる設定がある', () => ({ itemCount: 19, perPage: 6 }));
  const result = whenStepSync('期待する clicks を求める', () => calculateExpectedClicks(input.itemCount, input.perPage));
  thenStepSync('期待する clicks として 3 を返す', () => {
    assert.strictEqual(result, 3);
  });
});

test('items が 3 件で clicks が未設定だと、OK を返す', async () => {
  await explains('ページ分割の clicks を検証する `validateClicks` のテストです。1 ページに収まる 3 件の場合に、clicks が未設定でも妥当と判定することを確認します。');
  const args = givenStepSync<Parameters<typeof validateClicks>[0]>('items が 3 件で clicks が未設定の入力がある', () => ({ actualClicks: undefined, itemCount: 3, perPage: 6, sourceProp: 'items' }));
  const result = whenStepSync('validateClicks を呼ぶ', () => validateClicks(args));
  thenStepSync('妥当と判定する', () => {
    assert.strictEqual(result.valid, true);
  });
});

test('items が 6 件で clicks が未設定だと、OK を返す', async () => {
  await explains('ページ分割の clicks を検証する `validateClicks` のテストです。1 ページにちょうど収まる 6 件の場合に、clicks が未設定でも妥当と判定することを確認します。');
  const args = givenStepSync<Parameters<typeof validateClicks>[0]>('items が 6 件で clicks が未設定の入力がある', () => ({ actualClicks: undefined, itemCount: 6, perPage: 6, sourceProp: 'items' }));
  const result = whenStepSync('validateClicks を呼ぶ', () => validateClicks(args));
  thenStepSync('妥当と判定する', () => {
    assert.strictEqual(result.valid, true);
  });
});

test('items が 3 件で clicks が 0 だと、OK を返す', async () => {
  await explains('ページ分割の clicks を検証する `validateClicks` のテストです。1 ページに収まる 3 件で clicks が 0 の場合に、妥当と判定することを確認します。');
  const args = givenStepSync<Parameters<typeof validateClicks>[0]>('items が 3 件で clicks が 0 の入力がある', () => ({ actualClicks: 0, itemCount: 3, perPage: 6, sourceProp: 'items' }));
  const result = whenStepSync('validateClicks を呼ぶ', () => validateClicks(args));
  thenStepSync('妥当と判定する', () => {
    assert.strictEqual(result.valid, true);
  });
});

test('items が 3 件で clicks が 1 だと、unnecessaryClicks を返す', async () => {
  await explains('ページ分割の clicks を検証する `validateClicks` のテストです。1 ページに収まる 3 件で clicks が 1 の場合に、不要な clicks として `unnecessaryClicks` を返し、実際の値を含めることを確認します。');
  const args = givenStepSync<Parameters<typeof validateClicks>[0]>('items が 3 件で clicks が 1 の入力がある', () => ({ actualClicks: 1, itemCount: 3, perPage: 6, sourceProp: 'items' }));
  const result = whenStepSync('validateClicks を呼ぶ', () => validateClicks(args));
  thenStepSync('不要な clicks として unnecessaryClicks を、実際の値 1 とともに返す', () => {
    assert.strictEqual(result.valid, false);
    assert.strictEqual(result.messageId, 'unnecessaryClicks');
    assert.strictEqual(result.data.actual, 1);
  });
});

test('items が 16 件で clicks が未設定だと、missingClicks を返す', async () => {
  await explains('ページ分割の clicks を検証する `validateClicks` のテストです。3 ページに分かれる 16 件で clicks が未設定の場合に、`missingClicks` を返し、期待結果の 2 を含めることを確認します。');
  const args = givenStepSync<Parameters<typeof validateClicks>[0]>('items が 16 件で clicks が未設定の入力がある', () => ({ actualClicks: undefined, itemCount: 16, perPage: 6, sourceProp: 'items' }));
  const result = whenStepSync('validateClicks を呼ぶ', () => validateClicks(args));
  thenStepSync('missingClicks を期待結果 2 とともに返す', () => {
    assert.strictEqual(result.valid, false);
    assert.strictEqual(result.messageId, 'missingClicks');
    assert.strictEqual(result.data.expected, 2);
  });
});

test('items が 16 件で clicks が 2 だと、OK を返す', async () => {
  await explains('ページ分割の clicks を検証する `validateClicks` のテストです。16 件で clicks が期待結果の 2 と一致する場合に、妥当と判定することを確認します。');
  const args = givenStepSync<Parameters<typeof validateClicks>[0]>('items が 16 件で clicks が 2 の入力がある', () => ({ actualClicks: 2, itemCount: 16, perPage: 6, sourceProp: 'items' }));
  const result = whenStepSync('validateClicks を呼ぶ', () => validateClicks(args));
  thenStepSync('妥当と判定する', () => {
    assert.strictEqual(result.valid, true);
  });
});

test('items が 16 件で clicks が 1 だと、incorrectClicks を返す', async () => {
  await explains('ページ分割の clicks を検証する `validateClicks` のテストです。16 件で clicks が期待結果より少ない 1 の場合に、`incorrectClicks` を返し、期待結果と実際の結果を含めることを確認します。');
  const args = givenStepSync<Parameters<typeof validateClicks>[0]>('items が 16 件で clicks が 1 の入力がある', () => ({ actualClicks: 1, itemCount: 16, perPage: 6, sourceProp: 'items' }));
  const result = whenStepSync('validateClicks を呼ぶ', () => validateClicks(args));
  thenStepSync('incorrectClicks を期待結果 2 と実際の結果 1 とともに返す', () => {
    assert.strictEqual(result.valid, false);
    assert.strictEqual(result.messageId, 'incorrectClicks');
    assert.strictEqual(result.data.expected, 2);
    assert.strictEqual(result.data.actual, 1);
  });
});

test('items が 16 件で clicks が 3 だと、incorrectClicks を返す', async () => {
  await explains('ページ分割の clicks を検証する `validateClicks` のテストです。16 件で clicks が期待結果より多い 3 の場合に、`incorrectClicks` を返し、期待結果と実際の結果を含めることを確認します。');
  const args = givenStepSync<Parameters<typeof validateClicks>[0]>('items が 16 件で clicks が 3 の入力がある', () => ({ actualClicks: 3, itemCount: 16, perPage: 6, sourceProp: 'items' }));
  const result = whenStepSync('validateClicks を呼ぶ', () => validateClicks(args));
  thenStepSync('incorrectClicks を期待結果 2 と実際の結果 3 とともに返す', () => {
    assert.strictEqual(result.valid, false);
    assert.strictEqual(result.messageId, 'incorrectClicks');
    assert.strictEqual(result.data.expected, 2);
    assert.strictEqual(result.data.actual, 3);
  });
});

test('items が 7 件で clicks が 1 だと、OK を返す', async () => {
  await explains('ページ分割の clicks を検証する `validateClicks` のテストです。2 ページに分かれる最小の 7 件で clicks が 1 の場合に、妥当と判定することを確認します。');
  const args = givenStepSync<Parameters<typeof validateClicks>[0]>('items が 7 件で clicks が 1 の入力がある', () => ({ actualClicks: 1, itemCount: 7, perPage: 6, sourceProp: 'items' }));
  const result = whenStepSync('validateClicks を呼ぶ', () => validateClicks(args));
  thenStepSync('妥当と判定する', () => {
    assert.strictEqual(result.valid, true);
  });
});

test('items が 12 件で clicks が 1 だと、OK を返す', async () => {
  await explains('ページ分割の clicks を検証する `validateClicks` のテストです。2 ページにちょうど収まる 12 件で clicks が 1 の場合に、妥当と判定することを確認します。');
  const args = givenStepSync<Parameters<typeof validateClicks>[0]>('items が 12 件で clicks が 1 の入力がある', () => ({ actualClicks: 1, itemCount: 12, perPage: 6, sourceProp: 'items' }));
  const result = whenStepSync('validateClicks を呼ぶ', () => validateClicks(args));
  thenStepSync('妥当と判定する', () => {
    assert.strictEqual(result.valid, true);
  });
});

test('cards が 3 件で clicks が 3 だと、OK を返す', async () => {
  await explains('項目数と clicks を一致させる `validateClicksCount` のテストです。cards が 3 件で clicks も 3 の場合に、妥当と判定することを確認します。');
  const args = givenStepSync<Parameters<typeof validateClicksCount>[0]>('cards が 3 件で clicks が 3 の入力がある', () => ({ actualClicks: 3, itemCount: 3, sourceProp: 'cards' }));
  const result = whenStepSync('validateClicksCount を呼ぶ', () => validateClicksCount(args));
  thenStepSync('妥当と判定する', () => {
    assert.strictEqual(result.valid, true);
  });
});

test('cards が 1 件で clicks が 1 だと、OK を返す', async () => {
  await explains('項目数と clicks を一致させる `validateClicksCount` のテストです。cards が 1 件で clicks も 1 の場合に、妥当と判定することを確認します。');
  const args = givenStepSync<Parameters<typeof validateClicksCount>[0]>('cards が 1 件で clicks が 1 の入力がある', () => ({ actualClicks: 1, itemCount: 1, sourceProp: 'cards' }));
  const result = whenStepSync('validateClicksCount を呼ぶ', () => validateClicksCount(args));
  thenStepSync('妥当と判定する', () => {
    assert.strictEqual(result.valid, true);
  });
});

test('cards が 3 件で clicks が未設定だと、missingClicksCount を返す', async () => {
  await explains('項目数と clicks を一致させる `validateClicksCount` のテストです。cards が 3 件で clicks が未設定の場合に、`missingClicksCount` を返し、期待結果の 3 を含めることを確認します。');
  const args = givenStepSync<Parameters<typeof validateClicksCount>[0]>('cards が 3 件で clicks が未設定の入力がある', () => ({ actualClicks: undefined, itemCount: 3, sourceProp: 'cards' }));
  const result = whenStepSync('validateClicksCount を呼ぶ', () => validateClicksCount(args));
  thenStepSync('missingClicksCount を期待結果 3 とともに返す', () => {
    assert.strictEqual(result.valid, false);
    assert.strictEqual(result.messageId, 'missingClicksCount');
    assert.strictEqual(result.data.expected, 3);
  });
});

test('cards が 3 件で clicks が 2 だと、incorrectClicksCount を返す', async () => {
  await explains('項目数と clicks を一致させる `validateClicksCount` のテストです。cards が 3 件で clicks が 2 の場合に、`incorrectClicksCount` を返し、期待結果と実際の結果を含めることを確認します。');
  const args = givenStepSync<Parameters<typeof validateClicksCount>[0]>('cards が 3 件で clicks が 2 の入力がある', () => ({ actualClicks: 2, itemCount: 3, sourceProp: 'cards' }));
  const result = whenStepSync('validateClicksCount を呼ぶ', () => validateClicksCount(args));
  thenStepSync('incorrectClicksCount を期待結果 3 と実際の結果 2 とともに返す', () => {
    assert.strictEqual(result.valid, false);
    assert.strictEqual(result.messageId, 'incorrectClicksCount');
    assert.strictEqual(result.data.expected, 3);
    assert.strictEqual(result.data.actual, 2);
  });
});

test('cards が 3 件で clicks が 4 だと、incorrectClicksCount を返す', async () => {
  await explains('項目数と clicks を一致させる `validateClicksCount` のテストです。cards が 3 件で clicks が 4 の場合に、`incorrectClicksCount` を返し、期待結果と実際の結果を含めることを確認します。');
  const args = givenStepSync<Parameters<typeof validateClicksCount>[0]>('cards が 3 件で clicks が 4 の入力がある', () => ({ actualClicks: 4, itemCount: 3, sourceProp: 'cards' }));
  const result = whenStepSync('validateClicksCount を呼ぶ', () => validateClicksCount(args));
  thenStepSync('incorrectClicksCount を期待結果 3 と実際の結果 4 とともに返す', () => {
    assert.strictEqual(result.valid, false);
    assert.strictEqual(result.messageId, 'incorrectClicksCount');
    assert.strictEqual(result.data.expected, 3);
    assert.strictEqual(result.data.actual, 4);
  });
});

test('正しい validation 設定を渡すと、設定を返す', async () => {
  await explains('`getClicksValidation` のテストです。ページ分割（`pagination`）の検証設定を持つ reference の場合に、種類・`source_prop`・`per_page` を設定として返すことを確認します。');
  const reference = givenStepSync('pagination の検証設定を持つ reference がある', () => ({
    clicks: {
      supported: true,
      validation: {
        type: 'pagination',
        source_prop: 'items',
        per_page: 6,
        formula: 'ceil(count / per_page) - 1',
      },
    },
  }));
  const result = whenStepSync('getClicksValidation を呼ぶ', () => getClicksValidation(reference));
  thenStepSync('種類・source_prop・per_page を設定として返す', () => {
    assert.strictEqual(result?.type, 'pagination');
    assert.strictEqual(result?.source_prop, 'items');
    assert.strictEqual(result?.per_page, 6);
  });
});

test('clicks.validation が無いと、null を返す', async () => {
  await explains('`getClicksValidation` のテストです。reference の `clicks` が `validation` を持たない場合に、`null` を返すことを確認します。');
  const reference = givenStepSync('clicks が validation を持たない reference がある', () => ({ clicks: { supported: true } }));
  const result = whenStepSync('getClicksValidation を呼ぶ', () => getClicksValidation(reference));
  thenStepSync('null を返す', () => {
    assert.strictEqual(result, null);
  });
});

test('clicks が無いと、null を返す', async () => {
  await explains('`getClicksValidation` のテストです。reference が `clicks` を持たない場合に、`null` を返すことを確認します。');
  const reference = givenStepSync('clicks を持たない reference がある', () => ({}));
  const result = whenStepSync('getClicksValidation を呼ぶ', () => getClicksValidation(reference));
  thenStepSync('null を返す', () => {
    assert.strictEqual(result, null);
  });
});

test('必須フィールドが欠けていると、null を返す', async () => {
  await explains('`getClicksValidation` のテストです。`pagination` の検証設定で必須の項目が欠けている場合に、`null` を返すことを確認します。');
  const reference = givenStepSync('必須の項目が欠けた pagination の検証設定を持つ reference がある', () => ({ clicks: { validation: { type: 'pagination' } } }));
  const result = whenStepSync('getClicksValidation を呼ぶ', () => getClicksValidation(reference));
  thenStepSync('null を返す', () => {
    assert.strictEqual(result, null);
  });
});

test('count タイプだと、per_page が無くても設定を返す', async () => {
  await explains('`getClicksValidation` のテストです。種類が `count` の検証設定の場合に、`per_page` が存在しなくても設定を返すことを確認します。');
  const reference = givenStepSync('per_page の無い count の検証設定を持つ reference がある', () => ({
    clicks: {
      supported: true,
      validation: { type: 'count', source_prop: 'cards' },
    },
  }));
  const result = whenStepSync('getClicksValidation を呼ぶ', () => getClicksValidation(reference));
  thenStepSync('種類 count と source_prop cards の設定を返す', () => {
    assert.strictEqual(result?.type, 'count');
    assert.strictEqual(result?.source_prop, 'cards');
  });
});

test('count タイプで source_prop が欠けていると、null を返す', async () => {
  await explains('`getClicksValidation` のテストです。種類が `count` の検証設定で `source_prop` が欠けている場合に、`null` を返すことを確認します。');
  const reference = givenStepSync('source_prop が欠けた count の検証設定を持つ reference がある', () => ({ clicks: { validation: { type: 'count' } } }));
  const result = whenStepSync('getClicksValidation を呼ぶ', () => getClicksValidation(reference));
  thenStepSync('null を返す', () => {
    assert.strictEqual(result, null);
  });
});

test('clicks が 1 だと、OK を返す', async () => {
  await explains('最小の clicks を求める `validateClicksRequired` のテストです。最小値を指定せず clicks が 1 の場合に、妥当と判定することを確認します。');
  const args = givenStepSync<Parameters<typeof validateClicksRequired>[0]>('clicks が 1 の入力がある', () => ({ actualClicks: 1, matchedProps: 'gen-artifact' }));
  const result = whenStepSync('validateClicksRequired を呼ぶ', () => validateClicksRequired(args));
  thenStepSync('妥当と判定する', () => {
    assert.strictEqual(result.valid, true);
  });
});

test('clicks が 3 だと、OK を返す', async () => {
  await explains('最小の clicks を求める `validateClicksRequired` のテストです。最小値を指定せず clicks が 3 の場合に、妥当と判定することを確認します。');
  const args = givenStepSync<Parameters<typeof validateClicksRequired>[0]>('clicks が 3 の入力がある', () => ({ actualClicks: 3, matchedProps: 'gen-artifact' }));
  const result = whenStepSync('validateClicksRequired を呼ぶ', () => validateClicksRequired(args));
  thenStepSync('妥当と判定する', () => {
    assert.strictEqual(result.valid, true);
  });
});

test('clicks が未設定だと、missingClicksRequired を返す', async () => {
  await explains('最小の clicks を求める `validateClicksRequired` のテストです。clicks が未設定の場合に、`missingClicksRequired` を返すことを確認します。');
  const args = givenStepSync<Parameters<typeof validateClicksRequired>[0]>('clicks が未設定の入力がある', () => ({ actualClicks: undefined, matchedProps: 'gen-artifact' }));
  const result = whenStepSync('validateClicksRequired を呼ぶ', () => validateClicksRequired(args));
  thenStepSync('missingClicksRequired を返す', () => {
    assert.strictEqual(result.valid, false);
    assert.strictEqual(result.messageId, 'missingClicksRequired');
  });
});

test('clicks が 0 だと、insufficientClicks を返す', async () => {
  await explains('最小の clicks を求める `validateClicksRequired` のテストです。clicks が 0 の場合に、`insufficientClicks` を返し、実際の値と既定の最小値 1 を含めることを確認します。');
  const args = givenStepSync<Parameters<typeof validateClicksRequired>[0]>('clicks が 0 の入力がある', () => ({ actualClicks: 0, matchedProps: 'gen-artifact' }));
  const result = whenStepSync('validateClicksRequired を呼ぶ', () => validateClicksRequired(args));
  thenStepSync('insufficientClicks を実際の値 0 と既定の最小値 1 とともに返す', () => {
    assert.strictEqual(result.valid, false);
    assert.strictEqual(result.messageId, 'insufficientClicks');
    assert.strictEqual(result.data.actual, 0);
    assert.strictEqual(result.data.minClicks, 1);
  });
});

test('minClicks が 3 で clicks が 2 だと、insufficientClicks を返す', async () => {
  await explains('最小の clicks を求める `validateClicksRequired` のテストです。`minClicks` が 3 で clicks が 2 の場合に、`insufficientClicks` を返し、最小値の 3 を含めることを確認します。');
  const args = givenStepSync<Parameters<typeof validateClicksRequired>[0]>('minClicks が 3 で clicks が 2 の入力がある', () => ({ actualClicks: 2, matchedProps: 'gen-artifact', minClicks: 3 }));
  const result = whenStepSync('validateClicksRequired を呼ぶ', () => validateClicksRequired(args));
  thenStepSync('insufficientClicks を最小値 3 とともに返す', () => {
    assert.strictEqual(result.valid, false);
    assert.strictEqual(result.messageId, 'insufficientClicks');
    assert.strictEqual(result.data.minClicks, 3);
  });
});

test('minClicks が 3 で clicks が 3 だと、OK を返す', async () => {
  await explains('最小の clicks を求める `validateClicksRequired` のテストです。`minClicks` が 3 で clicks も 3 の場合に、妥当と判定することを確認します。');
  const args = givenStepSync<Parameters<typeof validateClicksRequired>[0]>('minClicks が 3 で clicks が 3 の入力がある', () => ({ actualClicks: 3, matchedProps: 'gen-artifact', minClicks: 3 }));
  const result = whenStepSync('validateClicksRequired を呼ぶ', () => validateClicksRequired(args));
  thenStepSync('妥当と判定する', () => {
    assert.strictEqual(result.valid, true);
  });
});

test('required タイプだと、source_prop が無くても設定を返す', async () => {
  await explains('`getClicksValidation` のテストです。種類が `required` の検証設定の場合に、`source_prop` が存在しなくても、`min_clicks` を含む設定を返すことを確認します。');
  const reference = givenStepSync('source_prop の無い required の検証設定を持つ reference がある', () => ({
    clicks: {
      supported: true,
      validation: { type: 'required', min_clicks: 1 },
    },
  }));
  const result = whenStepSync('getClicksValidation を呼ぶ', () => getClicksValidation(reference));
  thenStepSync('種類 required と min_clicks 1 を含む設定を返す', () => {
    assert.strictEqual(result?.type, 'required');
    assert.strictEqual(result?.min_clicks, 1);
  });
});

test('ルールオブジェクトを読むと、問題の種類・メッセージ・create 関数を持つ', async () => {
  await explains('`validate-clicks` ルールの定義のテストです。ルールオブジェクトが、種類 `problem`、clicks に関するメッセージ、`create` 関数を持つことを確認します。');
  const rule = givenStepSync('validate-clicks ルールがある', () => validateClicksRule);
  const meta = whenStepSync('ルールの定義を読む', () => rule.meta as { type: string; messages: Record<string, string> });
  thenStepSync('種類は problem で、clicks に関するメッセージと create 関数を持つ', () => {
    assert.strictEqual(meta.type, 'problem');
    assert.ok(meta.messages.missingClicks);
    assert.ok(meta.messages.incorrectClicks);
    assert.ok(meta.messages.unnecessaryClicks);
    assert.strictEqual(typeof rule.create, 'function');
  });
});

// 規則を実 ESLint（RuleTester）で通す。references は layout ごとの yaml を一時ディレクトリに置く。
const referencesDirectory = mkdtempSync(join(tmpdir(), 'clicks-rule-'));
afterAll(() => {
  rmSync(referencesDirectory, { recursive: true, force: true });
});
const references: Record<string, string> = {
  list: 'layout: list\nclicks:\n  supported: true\n  validation:\n    type: pagination\n    source_prop: items\n    per_page: 2\n',
  cards: 'layout: cards\nclicks:\n  supported: true\n  validation:\n    type: count\n    source_prop: cards\n    offset: 1\n',
  'cards-no-offset': 'layout: cards-no-offset\nclicks:\n  validation:\n    type: count\n    source_prop: cards\n',
  scroll:
    'layout: scroll\nclicks:\n  supported: true\n  validation:\n    type: required\n    min_clicks: 2\n    scroll_prop: rows\n',
  plain: 'layout: plain\n',
};
for (const [name, body] of Object.entries(references)) {
  writeFileSync(join(referencesDirectory, `${name}.yaml`), body);
}

const page = (...lines: string[]): string => `${['---', ...lines, '---'].join('\n')}\n`;

const ruleTester = new RuleTester({
  plugins: { markdown },
  language: 'markdown/commonmark',
  settings: { 'slidev-theme': { referencesDirectories: [referencesDirectory] } },
});

ruleTester.run('validate-clicks', validateClicksRule, {
  valid: [
    { name: 'frontmatter が無いと、報告しない', code: '# 本文のみ\n' },
    { name: 'frontmatter に layout が無いと、報告しない', code: page('clicks: 3') },
    {
      name: 'settings の references のディレクトリが空だと、報告しない',
      code: page('layout: list', 'items: [a, b, c]'),
      settings: { 'slidev-theme': { referencesDirectories: [] } },
    },
    { name: 'layout の reference が無いと、報告しない', code: page('layout: unknown', 'clicks: 3') },
    { name: 'reference に clicks の検証が無いと、報告しない', code: page('layout: plain', 'clicks: 3') },
    {
      name: 'pagination で clicks が期待結果どおりだと、報告しない',
      code: page('layout: list', 'clicks: 2', 'items: [a, b, c, d, e]'),
    },
    {
      name: 'pagination の source_prop が配列でないと、報告しない',
      code: page('layout: list', 'clicks: 5', 'items: text'),
    },
    {
      name: 'required で scroll_prop が配列でないと、min_clicks だけで判定する',
      code: page('layout: scroll', 'clicks: 2', 'rows: text'),
    },
  ],
  invalid: [
    {
      name: 'pagination で項目がページ数を超えるのに clicks が無いと、missingClicks を期待結果つきで報告する',
      code: page('layout: list', 'items: [a, b, c, d, e]'),
      errors: [{ messageId: 'missingClicks', data: { count: 5, sourceProp: 'items', perPage: 2, expected: 2 } }],
    },
    {
      name: 'pagination で clicks が期待結果と違うと、incorrectClicks を報告する',
      code: page('layout: list', 'clicks: 1', 'items: [a, b, c, d, e]'),
      errors: [
        {
          messageId: 'incorrectClicks',
          data: { actual: 1, count: 5, sourceProp: 'items', perPage: 2, expected: 2 },
        },
      ],
    },
    {
      name: 'count で clicks が項目数と offset に合わないと、incorrectClicksCount を報告する',
      code: page('layout: cards', 'clicks: 9', 'cards: [a, b]'),
      errors: [
        { messageId: 'incorrectClicksCount', data: { actual: 9, count: 2, sourceProp: 'cards', expected: 3 } },
      ],
    },
    {
      name: 'count で clicks が無いと、missingClicksCount を報告する',
      code: page('layout: cards', 'cards: [a, b]'),
      errors: [{ messageId: 'missingClicksCount', data: { count: 2, sourceProp: 'cards', expected: 3 } }],
    },
    {
      name: 'count で offset が無いと、offset を 0 として数える',
      code: page('layout: cards-no-offset', 'cards: [a, b]'),
      errors: [{ messageId: 'missingClicksCount', data: { count: 2, sourceProp: 'cards', expected: 2 } }],
    },
    {
      name: 'required で clicks が無いと、missingClicksRequired を最小値つきで報告する',
      code: page('layout: scroll'),
      errors: [{ messageId: 'missingClicksRequired', data: { matchedProps: 'scroll', minClicks: 2 } }],
    },
    {
      name: 'required で scroll_prop の配列が min_clicks より長いと、その長さを最小値にする',
      code: page('layout: scroll', 'clicks: 3', 'rows: [a, b, c, d]'),
      errors: [
        { messageId: 'insufficientClicks', data: { actual: 3, matchedProps: 'scroll', minClicks: 4 } },
      ],
    },
    {
      name: 'required で scroll_prop が空の配列だと、min_clicks だけで判定する',
      code: page('layout: scroll', 'clicks: 1', 'rows: []'),
      errors: [
        { messageId: 'insufficientClicks', data: { actual: 1, matchedProps: 'scroll', minClicks: 2 } },
      ],
    },
  ],
});
