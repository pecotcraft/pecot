/**
@module-tag component
*/
import { test } from 'vitest';
import assert from 'node:assert';
import noContentBeforeFrontmatter, {
  hasContentBeforeFrontmatter,
} from '../lib/rules/no-content-before-frontmatter.ts';
import { explains } from '../../../../../../../../tools/living-docs/src/vitest/explains.js';
import { testFeature } from '../../../../../../../../tools/living-docs/src/vitest/test-feature.js';
import { givenStepSync, whenStepSync, thenStepSync } from '../../../../../../../../tools/living-docs/src/vitest/step.js';

testFeature('PV-MCP-SLIDE_LINT');

test('frontmatter が先頭にあると、先頭に内容なしと判定する', async () => {
  await explains('`hasContentBeforeFrontmatter` が、frontmatter より前の内容を判定するテストです。frontmatter が先頭にある場合は、内容なしとして `false` を返すことを確認します。');
  const { code } = givenStepSync('frontmatter が先頭にあるファイルがある', () => {
    const code = `---
layout: default
title: "Slide"
---

# Content
`;
    return { code };
  });
  const result = whenStepSync('ファイルの先頭の内容を判定する', () => hasContentBeforeFrontmatter(code));
  thenStepSync('先頭に内容なしと判定する', () => {
    assert.strictEqual(result, false);
  });
});

test('frontmatter だけのファイルを渡すと、先頭に内容なしと判定する', async () => {
  await explains('`hasContentBeforeFrontmatter` が、frontmatter だけのファイルを判定するテストです。本文を持たないファイルの場合に、内容なしとして `false` を返すことを確認します。');
  const { code } = givenStepSync('frontmatter だけのファイルがある', () => {
    const code = `---
layout: default
---
`;
    return { code };
  });
  const result = whenStepSync('ファイルの先頭の内容を判定する', () => hasContentBeforeFrontmatter(code));
  thenStepSync('先頭に内容なしと判定する', () => {
    assert.strictEqual(result, false);
  });
});

test('frontmatter が無いファイルを渡すと、対象外として先頭に内容なしと判定する', async () => {
  await explains('`hasContentBeforeFrontmatter` が、frontmatter を持たないファイルを判定するテストです。frontmatter が存在しない場合は対象外として、`false` を返すことを確認します。');
  const { code } = givenStepSync('frontmatter の無いファイルがある', () => {
    const code = `# No frontmatter
Just content.
`;
    return { code };
  });
  const result = whenStepSync('ファイルの先頭の内容を判定する', () => hasContentBeforeFrontmatter(code));
  thenStepSync('対象外として先頭に内容なしと判定する', () => {
    assert.strictEqual(result, false);
  });
});

test('空ファイルを渡すと、先頭に内容なしと判定する', async () => {
  await explains('`hasContentBeforeFrontmatter` に空の文字列を渡すテストです。空のファイルの場合に、内容なしとして `false` を返すことを確認します。');
  const input = givenStepSync('空ファイルがある', () => '');
  const result = whenStepSync('ファイルの先頭の内容を判定する', () => hasContentBeforeFrontmatter(input));
  thenStepSync('先頭に内容なしと判定する', () => {
    assert.strictEqual(result, false);
  });
});

test('null と undefined を渡すと、先頭に内容なしと判定する', async () => {
  await explains('`hasContentBeforeFrontmatter` に文字列以外を渡すテストです。`null` や `undefined` を渡した場合に、例外を発生させず `false` を返すことを確認します。');
  const { nullInput, undefinedInput } = givenStepSync('文字列でない null と undefined がある', () => ({
    nullInput: null as unknown as string,
    undefinedInput: undefined as unknown as string,
  }));
  const fromNull = whenStepSync('null の先頭の内容を判定する', () => hasContentBeforeFrontmatter(nullInput));
  const fromUndefined = whenStepSync('undefined の先頭の内容を判定する', () => hasContentBeforeFrontmatter(undefinedInput));
  thenStepSync('どちらも例外を発生させず、内容なしと判定する', () => {
    assert.strictEqual(fromNull, false);
    assert.strictEqual(fromUndefined, false);
  });
});

test('HTML コメントの後に frontmatter があると、先頭に内容ありと判定する', async () => {
  await explains('`hasContentBeforeFrontmatter` が、frontmatter より前の HTML コメントを判定するテストです。コメントの後に frontmatter が続く場合に、内容ありとして `true` を返すことを確認します。');
  const { code } = givenStepSync('HTML コメントの後に frontmatter を置いたファイルがある', () => {
    const code = `<!-- comment -->
---
layout: default
---
`;
    return { code };
  });
  const result = whenStepSync('ファイルの先頭の内容を判定する', () => hasContentBeforeFrontmatter(code));
  thenStepSync('先頭に内容ありと判定する', () => {
    assert.strictEqual(result, true);
  });
});

test('テキストの後に frontmatter があると、先頭に内容ありと判定する', async () => {
  await explains('`hasContentBeforeFrontmatter` が、frontmatter より前の文字列を判定するテストです。テキストの後に frontmatter が続く場合に、内容ありとして `true` を返すことを確認します。');
  const { code } = givenStepSync('テキストの後に frontmatter を置いたファイルがある', () => {
    const code = `some text
---
layout: default
---
`;
    return { code };
  });
  const result = whenStepSync('ファイルの先頭の内容を判定する', () => hasContentBeforeFrontmatter(code));
  thenStepSync('先頭に内容ありと判定する', () => {
    assert.strictEqual(result, true);
  });
});

test('空行の後に frontmatter があると、先頭に内容ありと判定する', async () => {
  await explains('`hasContentBeforeFrontmatter` が、frontmatter より前の空行を判定するテストです。空行の後に frontmatter が続く場合に、内容ありとして `true` を返すことを確認します。');
  const { code } = givenStepSync('空行の後に frontmatter を置いたファイルがある', () => {
    const code = `
---
layout: default
---
`;
    return { code };
  });
  const result = whenStepSync('ファイルの先頭の内容を判定する', () => hasContentBeforeFrontmatter(code));
  thenStepSync('先頭に内容ありと判定する', () => {
    assert.strictEqual(result, true);
  });
});

test('複数行のコメントの後に frontmatter があると、先頭に内容ありと判定する', async () => {
  await explains('`hasContentBeforeFrontmatter` が、複数行にわたる HTML コメントを判定するテストです。複数行のコメントの後に frontmatter が続く場合に、内容ありとして `true` を返すことを確認します。');
  const { code } = givenStepSync('複数行のコメントの後に frontmatter を置いたファイルがある', () => {
    const code = `<!--
  multi-line comment
-->
---
layout: default
---
`;
    return { code };
  });
  const result = whenStepSync('ファイルの先頭の内容を判定する', () => hasContentBeforeFrontmatter(code));
  thenStepSync('先頭に内容ありと判定する', () => {
    assert.strictEqual(result, true);
  });
});

test('複数の空行の後に frontmatter があると、先頭に内容ありと判定する', async () => {
  await explains('`hasContentBeforeFrontmatter` が、連続する空行を判定するテストです。複数の空行の後に frontmatter が続く場合に、内容ありとして `true` を返すことを確認します。');
  const { code } = givenStepSync('複数の空行の後に frontmatter を置いたファイルがある', () => {
    const code = `


---
layout: default
---
`;
    return { code };
  });
  const result = whenStepSync('ファイルの先頭の内容を判定する', () => hasContentBeforeFrontmatter(code));
  thenStepSync('先頭に内容ありと判定する', () => {
    assert.strictEqual(result, true);
  });
});

const WITHOUT_CONTENT = [
  { name: 'コードブロックの中に --- があり、frontmatter の無いページ', text: '```yaml\n---\na: 1\n---\n```\n' },
  { name: '発表者ノートの中に --- があり、frontmatter の無いページ', text: '本文\n\n<!--\n前半\n\n---\n\n後半\n-->\n' },
  { name: '本文に --- があり、frontmatter の無いページ', text: '前半\n\n---\n\n後半\n' },
  { name: '先頭の yaml のコードブロックが frontmatter になるページ', text: '```yaml\nlayout: plain\n```\n\n---\nlayout: plain\n---\n' },
];

test.each(WITHOUT_CONTENT)('$name を渡すと、先頭に内容なしと判定する', async ({ name, text }) => {
  await explains(`\`hasContentBeforeFrontmatter\` が、frontmatter より前の内容を判定するテストです。${name}の場合に、\`false\` を返すことを確認します。`);
  const code = givenStepSync('--- の行を含むページがある', () => text);
  const result = whenStepSync('ファイルの先頭の内容を判定する', () => hasContentBeforeFrontmatter(code));
  thenStepSync('先頭に内容なしと判定する', () => {
    assert.strictEqual(result, false);
  });
});

test('ルールオブジェクトを読むと、問題の種類・メッセージ・create 関数を持つ', async () => {
  await explains('`no-content-before-frontmatter` ルールの定義のテストです。ルールオブジェクトが、問題の種類 `problem`、メッセージ `contentBeforeFrontmatter`、`create` 関数を持つことを確認します。');
  const rule = givenStepSync('no-content-before-frontmatter 規則がある', () => noContentBeforeFrontmatter);
  const { meta, create } = whenStepSync('規則の定義を読む', () => ({ meta: rule.meta, create: rule.create }));
  thenStepSync('問題の種類・メッセージ・create 関数を持つ', () => {
    assert.strictEqual(meta?.type, 'problem');
    assert.ok((meta as { messages: Record<string, string> }).messages.contentBeforeFrontmatter);
    assert.strictEqual(typeof create, 'function');
  });
});
