import { test } from 'vitest';
import assert from 'node:assert';
import noTripleHyphenInFrontmatter, {
  findExtraSeparators,
} from '../lib/rules/no-triple-hyphen-in-frontmatter.ts';
import { explains } from '../../../../../../../../libs/interface-spec/src/vitest/explains.js';
import { givenStepSync, whenStepSync, thenStepSync } from '../../../../../../../../libs/interface-spec/src/vitest/step.js';

test('余分な --- が無い正常な frontmatter だと、検出しない', async () => {
  await explains('frontmatter の余分な `---` を検出する、`findExtraSeparators` のテストです。余分な `---` がない正常な frontmatter の場合に、空配列を返すことを確認します。');
  const code = givenStepSync('余分な --- を含まない正常な frontmatter がある', () => `---
layout: default
---
`);
  const result = whenStepSync('findExtraSeparators を呼ぶ', () => findExtraSeparators(code));
  thenStepSync('空配列を返す', () => {
    assert.deepStrictEqual(result, []);
  });
});

test('frontmatter が無い（1 行目が --- でない）と、検出しない', async () => {
  await explains('frontmatter の余分な `---` を検出する、`findExtraSeparators` のテストです。frontmatter がない（1 行目が `---` でない）場合に、空配列を返すことを確認します。');
  const code = givenStepSync('1 行目が --- でない、frontmatter の無い文書がある', () => `# Hello
`);
  const result = whenStepSync('findExtraSeparators を呼ぶ', () => findExtraSeparators(code));
  thenStepSync('空配列を返す', () => {
    assert.deepStrictEqual(result, []);
  });
});

test('空文字列を渡すと、検出しない', async () => {
  await explains('frontmatter の余分な `---` を検出する、`findExtraSeparators` のテストです。空文字列の場合に、空配列を返すことを確認します。');
  const code = givenStepSync('空文字列がある', () => '');
  const result = whenStepSync('findExtraSeparators を呼ぶ', () => findExtraSeparators(code));
  thenStepSync('空配列を返す', () => {
    assert.deepStrictEqual(result, []);
  });
});

test('null と undefined を渡すと、空配列を返す', async () => {
  await explains('frontmatter の余分な `---` を検出する、`findExtraSeparators` のテストです。`null` や `undefined` を渡した場合に、空配列を返すことを確認します。');
  const inputs = givenStepSync('null と undefined がある', () => [null as unknown as string, undefined as unknown as string]);
  const results = whenStepSync('それぞれで findExtraSeparators を呼ぶ', () => inputs.map((input) => findExtraSeparators(input)));
  thenStepSync('どちらも空配列を返す', () => {
    assert.deepStrictEqual(results, [[], []]);
  });
});

test('frontmatter が閉じていない（--- が 1 つだけ）と、検出しない', async () => {
  await explains('frontmatter の余分な `---` を検出する、`findExtraSeparators` のテストです。frontmatter が閉じていない（`---` が 1 つだけ）場合に、空配列を返すことを確認します。');
  const code = givenStepSync('--- が 1 つだけで閉じていない frontmatter がある', () => `---
layout: x
`);
  const result = whenStepSync('findExtraSeparators を呼ぶ', () => findExtraSeparators(code));
  thenStepSync('空配列を返す', () => {
    assert.deepStrictEqual(result, []);
  });
});

test('余分な --- が 1 箇所（3 個の --- 行）あると、その行を検出する', async () => {
  await explains('frontmatter の余分な `---` を検出する、`findExtraSeparators` のテストです。`---` の行が 3 つある場合に、余分な 3 つ目の行番号（5）を返すことを確認します。');
  const code = givenStepSync('--- の行を 3 つ持つ frontmatter がある', () => `---
title: "test"
---
layout: default
---
`);
  const result = whenStepSync('findExtraSeparators を呼ぶ', () => findExtraSeparators(code));
  thenStepSync('余分な 3 つ目の行番号 5 を 1 件だけ返す', () => {
    assert.strictEqual(result.length, 1);
    assert.strictEqual(result[0], 5);
  });
});

test('余分な --- が 2 箇所（4 個の --- 行）あると、2 箇所とも検出する', async () => {
  await explains('frontmatter の余分な `---` を検出する、`findExtraSeparators` のテストです。`---` の行が 4 つある場合に、余分な 2 か所の行番号（5 と 7）を返すことを確認します。');
  const code = givenStepSync('--- の行を 4 つ持つ frontmatter がある', () => `---
title: "test"
---
layout: default
---
description: "more"
---
`);
  const result = whenStepSync('findExtraSeparators を呼ぶ', () => findExtraSeparators(code));
  thenStepSync('余分な 2 か所の行番号 5 と 7 を返す', () => {
    assert.strictEqual(result.length, 2);
    assert.strictEqual(result[0], 5);
    assert.strictEqual(result[1], 7);
  });
});

test('末尾にスペースが付いた "--- " でも、検出する', async () => {
  await explains('frontmatter の余分な `---` を検出する、`findExtraSeparators` のテストです。末尾に空白が付いた `--- ` の場合でも、余分な区切りとして検出することを確認します。');
  const code = givenStepSync('3 つ目の --- の末尾に空白を持つ frontmatter がある', () => `---
title: "test"
---
layout: default
---${' '}
`);
  const result = whenStepSync('findExtraSeparators を呼ぶ', () => findExtraSeparators(code));
  thenStepSync('末尾に空白のある行を余分な区切りとして、行番号 5 を 1 件だけ返す', () => {
    assert.strictEqual(result.length, 1);
    assert.strictEqual(result[0], 5);
  });
});

test('"----"（4 ハイフン）だと、検出しない', async () => {
  await explains('frontmatter の余分な `---` を検出する、`findExtraSeparators` のテストです。ハイフンが 4 つの行（`----`）の場合に、区切りとみなさず検出しないことを確認します。');
  const code = givenStepSync('ハイフンが 4 つの行を含む frontmatter がある', () => `---
----
---
`);
  const result = whenStepSync('findExtraSeparators を呼ぶ', () => findExtraSeparators(code));
  thenStepSync('空配列を返す', () => {
    assert.deepStrictEqual(result, []);
  });
});

test('ルールオブジェクトを読むと、問題の種類・メッセージ・create 関数を持つ', async () => {
  await explains('ESLint ルール `no-triple-hyphen-in-frontmatter` の定義のテストです。`meta` に問題の種類（`problem`）とメッセージを持ち、`create` が関数であることを確認します。');
  const rule = givenStepSync('no-triple-hyphen-in-frontmatter ルールがある', () => noTripleHyphenInFrontmatter);
  const definition = whenStepSync('ルールの定義を読む', () => ({
    type: rule.meta?.type,
    messages: (rule.meta as { messages: Record<string, string> }).messages,
    create: rule.create,
  }));
  thenStepSync('問題の種類は problem で、tripleHyphenInFrontmatter のメッセージと create 関数を持つ', () => {
    assert.strictEqual(definition.type, 'problem');
    assert.ok(definition.messages.tripleHyphenInFrontmatter);
    assert.strictEqual(typeof definition.create, 'function');
  });
});
