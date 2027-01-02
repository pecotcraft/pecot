/**
@module-tag component
*/
import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import {
  stripHtmlTags,
  isFullWidth,
  fullWidthEquivalent,
  validateText,
  hasBoldEmphasis,
  hasDisallowedEmTag,
} from '@v-slidev/eslint-shared';
import { explains } from '../../../../../../../../tools/living-docs/src/vitest/explains.js';
import { testFeature } from '../../../../../../../../tools/living-docs/src/vitest/test-feature.js';
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../../../../../../../tools/living-docs/src/vitest/step.js';

testFeature('PV-MCP-SLIDE_LINT');

describe('stripHtmlTags', () => {
  it('<strong> タグを含む文字列を渡すと、タグを除いた文字列を返す', async () => {
    await explains('`stripHtmlTags` が `<strong>` タグを取り除くテストです。`<strong>` で囲んだ文字列を渡した場合に、タグを除いた文字列が返ることを確認します。');
    const input = givenStepSync('<strong> タグを含む文字列がある', () => '<strong>bold</strong>');
    const result = whenStepSync('HTML タグを除去する', () => stripHtmlTags(input));
    thenStepSync('タグを除いた文字列を返す', () => {
      assert.strictEqual(result, 'bold');
    });
  });

  it('<span> タグを含む文字列を渡すと、タグを除いた文字列を返す', async () => {
    await explains('`stripHtmlTags` が `<span>` タグを取り除くテストです。タグと地の文が混在する文字列を渡した場合に、タグだけが除かれて地の文が残ることを確認します。');
    const input = givenStepSync('<span> タグを含む文字列がある', () => 'text <span>plain</span> here');
    const result = whenStepSync('HTML タグを除去する', () => stripHtmlTags(input));
    thenStepSync('タグを除いた文字列を返す', () => {
      assert.strictEqual(result, 'text plain here');
    });
  });

  it('複数のタグを含む文字列を渡すと、すべてのタグを除いた文字列を返す', async () => {
    await explains('`stripHtmlTags` が複数のタグを取り除くテストです。`<strong>` と `<span>` が混在する文字列を渡した場合に、すべてのタグが除かれることを確認します。');
    const input = givenStepSync('複数のタグを含む文字列がある', () => '<strong>bold</strong> and <span>plain</span>');
    const result = whenStepSync('HTML タグを除去する', () => stripHtmlTags(input));
    thenStepSync('すべてのタグを除いた文字列を返す', () => {
      assert.strictEqual(result, 'bold and plain');
    });
  });

  it('タグが無い文字列を渡すと、そのまま返す', async () => {
    await explains('`stripHtmlTags` にタグを含まない文字列を渡すテストです。タグが存在しない文字列を渡した場合に、入力と同じ文字列が返ることを確認します。');
    const input = givenStepSync('タグの無い文字列がある', () => 'plain text');
    const result = whenStepSync('HTML タグを除去する', () => stripHtmlTags(input));
    thenStepSync('そのまま返す', () => {
      assert.strictEqual(result, 'plain text');
    });
  });
});

describe('isFullWidth', () => {
  it('漢字を渡すと、全角と判定する', async () => {
    await explains('`isFullWidth` が漢字を全角と判定するテストです。漢字の文字コードを渡した場合に、`true` が返ることを確認します。');
    const input = givenStepSync('漢字の文字コードがある', () => '漢'.codePointAt(0) as number);
    const result = whenStepSync('全角かどうかを判定する', () => isFullWidth(input));
    thenStepSync('全角と判定する', () => {
      assert.strictEqual(result, true);
    });
  });

  it('ひらがなを渡すと、全角と判定する', async () => {
    await explains('`isFullWidth` によるひらがなの全角判定のテストです。ひらがなの文字コードを渡した場合に、`true` が返ることを確認します。');
    const input = givenStepSync('ひらがなの文字コードがある', () => 'あ'.codePointAt(0) as number);
    const result = whenStepSync('全角かどうかを判定する', () => isFullWidth(input));
    thenStepSync('全角と判定する', () => {
      assert.strictEqual(result, true);
    });
  });

  it('カタカナを渡すと、全角と判定する', async () => {
    await explains('`isFullWidth` がカタカナを全角と判定するテストです。カタカナの文字コードを渡した場合に、`true` が返ることを確認します。');
    const input = givenStepSync('カタカナの文字コードがある', () => 'ア'.codePointAt(0) as number);
    const result = whenStepSync('全角かどうかを判定する', () => isFullWidth(input));
    thenStepSync('全角と判定する', () => {
      assert.strictEqual(result, true);
    });
  });

  it('全角の記号を渡すと、全角と判定する', async () => {
    await explains('`isFullWidth` が全角の記号を全角と判定するテストです。句点（`。`）の文字コードを渡した場合に、`true` が返ることを確認します。');
    const input = givenStepSync('全角の記号の文字コードがある', () => '。'.codePointAt(0) as number);
    const result = whenStepSync('全角かどうかを判定する', () => isFullWidth(input));
    thenStepSync('全角と判定する', () => {
      assert.strictEqual(result, true);
    });
  });

  it('ASCII の文字を渡すと、半角と判定する', async () => {
    await explains('`isFullWidth` が ASCII の文字を半角と判定するテストです。英字の文字コードを渡した場合に、`false` が返ることを確認します。');
    const input = givenStepSync('ASCII の英字の文字コードがある', () => 'A'.codePointAt(0) as number);
    const result = whenStepSync('全角かどうかを判定する', () => isFullWidth(input));
    thenStepSync('半角と判定する', () => {
      assert.strictEqual(result, false);
    });
  });

  it('数字を渡すと、半角と判定する', async () => {
    await explains('`isFullWidth` が数字を半角と判定するテストです。数字の文字コードを渡した場合に、`false` が返ることを確認します。');
    const input = givenStepSync('数字の文字コードがある', () => '1'.codePointAt(0) as number);
    const result = whenStepSync('全角かどうかを判定する', () => isFullWidth(input));
    thenStepSync('半角と判定する', () => {
      assert.strictEqual(result, false);
    });
  });
});

describe('fullWidthEquivalent', () => {
  it('全角だけの文字列を渡すと、文字数をそのまま返す', async () => {
    await explains('`fullWidthEquivalent` が全角だけの文字列を換算するテストです。全角だけの文字列を渡した場合に、文字数と同じ値が返ることを確認します。');
    const input = givenStepSync('全角だけの文字列がある', () => '表紙');
    const result = whenStepSync('全角換算の文字数を求める', () => fullWidthEquivalent(input));
    thenStepSync('文字数をそのまま返す', () => {
      assert.strictEqual(result, 2);
    });
  });

  it('半角だけの文字列を渡すと、文字数に 0.7 を掛けて切り上げた値を返す', async () => {
    await explains('`fullWidthEquivalent` が半角だけの文字列を換算するテストです。半角だけの文字列を渡した場合に、文字数に 0.7 を掛けて切り上げた値が返ることを確認します。');
    const input = givenStepSync('半角だけの文字列がある', () => 'PRESENTATION TITLE');
    const result = whenStepSync('全角換算の文字数を求める', () => fullWidthEquivalent(input));
    thenStepSync('文字数に 0.7 を掛けて切り上げた値を返す', () => {
      assert.strictEqual(result, 13);
    });
  });

  it('全角と半角を含む文字列を渡すと、全角は 1、半角は 0.7 と数えて切り上げた値を返す', async () => {
    await explains('`fullWidthEquivalent` が全角と半角の混在する文字列を換算するテストです。混在する文字列を渡した場合に、全角を 1、半角を 0.7 と数えて切り上げた値が返ることを確認します。');
    const input = givenStepSync('全角と半角を含む文字列がある', () => 'タイトルABC');
    const result = whenStepSync('全角換算の文字数を求める', () => fullWidthEquivalent(input));
    thenStepSync('全角は 1、半角は 0.7 と数えて切り上げた値を返す', () => {
      assert.strictEqual(result, 7);
    });
  });

  it('空文字列を渡すと、0 を返す', async () => {
    await explains('`fullWidthEquivalent` に空文字列を渡すテストです。空文字列を渡した場合に、0 が返ることを確認します。');
    const input = givenStepSync('空文字列がある', () => '');
    const result = whenStepSync('全角換算の文字数を求める', () => fullWidthEquivalent(input));
    thenStepSync('0 を返す', () => {
      assert.strictEqual(result, 0);
    });
  });

  it('null を渡すと、0 を返す', async () => {
    await explains('`fullWidthEquivalent` に `null` を渡すテストです。`null` を渡した場合に、例外を発生させず 0 が返ることを確認します。');
    const input = givenStepSync('null がある', () => null as unknown as string);
    const result = whenStepSync('全角換算の文字数を求める', () => fullWidthEquivalent(input));
    thenStepSync('0 を返す', () => {
      assert.strictEqual(result, 0);
    });
  });

  it('半角の文字数を 0.7 倍して端数が出ると、切り上げた値を返す', async () => {
    await explains('`fullWidthEquivalent` が半角の換算で端数を切り上げるテストです。半角 3 文字を渡した場合に、2.1 ではなく切り上げた 3 が返ることを確認します。');
    const input = givenStepSync('半角 3 文字の文字列がある', () => 'ABC');
    const result = whenStepSync('全角換算の文字数を求める', () => fullWidthEquivalent(input));
    thenStepSync('切り上げた値を返す', () => {
      assert.strictEqual(result, 3);
    });
  });
});

describe('validateText', () => {
  it('max_chars の範囲に収まる文字列だと、エラーを返さない', async () => {
    await explains('`validateText` が `max_chars` の範囲内の文字列を受け入れるテストです。上限に収まる文字列を渡した場合に、エラーが返らないことを確認します。');
    const args = givenStepSync<Parameters<typeof validateText>>('max_chars の範囲に収まる文字列と max_chars の制約がある', () => ['Hello', { max_chars: 9 }]);
    const errors = await whenStep('文字数の制約で文字列を検証する', () => validateText(...args));
    thenStepSync('エラーを返さない', () => {
      assert.deepStrictEqual(errors, []);
    });
  });

  it('max_chars を超える文字列だと、maxChars のエラーを 1 件返す', async () => {
    await explains('`validateText` が `max_chars` を超える文字列を検出するテストです。上限を超える文字列を渡した場合に、種別が `maxChars` のエラーが 1 件返ることを確認します。');
    const args = givenStepSync<Parameters<typeof validateText>>('max_chars を超える文字列と max_chars の制約がある', () => ['これは非常に長いタイトルテキストです', {
      max_chars: 9,
    }]);
    const errors = await whenStep('文字数の制約で文字列を検証する', () => validateText(...args));
    thenStepSync('maxChars のエラーを 1 件返す', () => {
      assert.strictEqual(errors.length, 1);
      assert.strictEqual(errors[0].type, 'maxChars');
    });
  });

  it('max_chars を定義していないと、上限を確かめない', async () => {
    await explains('`validateText` が `max_chars` を定義していない場合のテストです。上限を定義せずに長い文字列を渡した場合に、上限の検証せずエラーが返らないことを確認します。');
    const args = givenStepSync<Parameters<typeof validateText>>('max_chars を定義していない制約と文字列がある', () => ['どんなに長いテキストでもエラーにならない', {
      min_chars: 2,
    }]);
    const errors = await whenStep('文字数の制約で文字列を検証する', () => validateText(...args));
    thenStepSync('上限を確かめない', () => {
      assert.deepStrictEqual(errors, []);
    });
  });

  it('min_chars の範囲に収まる文字列だと、エラーを返さない', async () => {
    await explains('`validateText` が `min_chars` の範囲内の文字列を受け入れるテストです。下限と上限の両方に収まる文字列を渡した場合に、エラーが返らないことを確認します。');
    const args = givenStepSync<Parameters<typeof validateText>>('min_chars の範囲に収まる文字列と min_chars の制約がある', () => ['十分な長さのテキスト', {
      min_chars: 3,
      max_chars: 20,
    }]);
    const errors = await whenStep('文字数の制約で文字列を検証する', () => validateText(...args));
    thenStepSync('エラーを返さない', () => {
      assert.deepStrictEqual(errors, []);
    });
  });

  it('min_chars に満たない文字列だと、minChars のエラーを 1 件返す', async () => {
    await explains('`validateText` が `min_chars` に満たない文字列を検出するテストです。下限に満たない文字列を渡した場合に、種別が `minChars` のエラーが 1 件返ることを確認します。');
    const args = givenStepSync<Parameters<typeof validateText>>('min_chars に満たない文字列と min_chars の制約がある', () => ['AB', { min_chars: 3, max_chars: 20 }]);
    const errors = await whenStep('文字数の制約で文字列を検証する', () => validateText(...args));
    thenStepSync('minChars のエラーを 1 件返す', () => {
      assert.strictEqual(errors.length, 1);
      assert.strictEqual(errors[0].type, 'minChars');
    });
  });

  it('min_chars を定義していないと、下限を確かめない', async () => {
    await explains('`validateText` が `min_chars` を定義していない場合のテストです。下限を定義せずに短い文字列を渡した場合に、下限の検証せずエラーが返らないことを確認します。');
    const args = givenStepSync<Parameters<typeof validateText>>('min_chars を定義していない制約と文字列がある', () => ['A', { max_chars: 20 }]);
    const errors = await whenStep('文字数の制約で文字列を検証する', () => validateText(...args));
    thenStepSync('下限を確かめない', () => {
      assert.deepStrictEqual(errors, []);
    });
  });

  it('文字列に HTML タグが含まれると、タグを文字数に数えない', async () => {
    await explains('`validateText` が HTML タグを文字数に含めないテストです。タグを含む文字列を渡した場合に、タグを除いた文字数で検証され、エラーが返らないことを確認します。');
    const args = givenStepSync<Parameters<typeof validateText>>('HTML タグを含む文字列と max_chars の制約がある', () => ['<strong>Hello</strong>', { max_chars: 9 }]);
    const errors = await whenStep('文字数の制約で文字列を検証する', () => validateText(...args));
    thenStepSync('タグを文字数に数えない', () => {
      assert.deepStrictEqual(errors, []);
    });
  });

  it('文字列でない値を渡すと、エラーを返さない', async () => {
    await explains('`validateText` に文字列でない値を渡すテストです。数値を渡した場合に、例外を発生させずエラーが返らないことを確認します。');
    const args = givenStepSync<Parameters<typeof validateText>>('文字列でない値と制約がある', () => [123 as unknown as string, { max_chars: 9 }]);
    const errors = await whenStep('文字数の制約で文字列を検証する', () => validateText(...args));
    thenStepSync('エラーを返さない', () => {
      assert.deepStrictEqual(errors, []);
    });
  });
});

describe('hasBoldEmphasis', () => {
  it('<strong> で囲んだ部分と地の文があると、true を返す', async () => {
    await explains('`hasBoldEmphasis` が太字の強調を判定するテストです。`<strong>` で囲んだ部分と地の文がある場合に、`true` が返ることを確認します。');
    const input = givenStepSync('<strong> で囲んだ部分と地の文を含む文字列がある', () => '要点は<strong>ここ</strong>です');
    const result = whenStepSync('<strong> による強調の有無を判定する', () => hasBoldEmphasis(input));
    thenStepSync('true を返す', () => {
      assert.strictEqual(result, true);
    });
  });

  it('<strong> に属性が付いていても、true を返す', async () => {
    await explains('`hasBoldEmphasis` が属性付きの `<strong>` を判定するテストです。`<strong>` に `class` 属性が付いている場合でも、`true` が返ることを確認します。');
    const input = givenStepSync('属性の付いた <strong> を含む文字列がある', () => '要点は<strong class="hl">ここ</strong>です');
    const result = whenStepSync('<strong> による強調の有無を判定する', () => hasBoldEmphasis(input));
    thenStepSync('true を返す', () => {
      assert.strictEqual(result, true);
    });
  });

  it('<STRONG> のように大文字でも、true を返す', async () => {
    await explains('`hasBoldEmphasis` が大文字のタグを判定するテストです。`<STRONG>` のように大文字で書いた場合でも、`true` が返ることを確認します。');
    const input = givenStepSync('大文字の <STRONG> を含む文字列がある', () => '要点は<STRONG>ここ</STRONG>です');
    const result = whenStepSync('<strong> による強調の有無を判定する', () => hasBoldEmphasis(input));
    thenStepSync('true を返す', () => {
      assert.strictEqual(result, true);
    });
  });

  it('<strong> の中身が入れ子のタグでも、周囲に地の文があると、true を返す', async () => {
    await explains('`hasBoldEmphasis` が入れ子のタグを判定するテストです。`<strong>` の中身が `<span>` の場合でも、周囲に地の文があれば `true` が返ることを確認します。');
    const input = givenStepSync('入れ子のタグを <strong> の中に持ち、周囲を地の文で囲まれた文字列がある', () => '要点は<strong><span>ここ</span></strong>です');
    const result = whenStepSync('<strong> による強調の有無を判定する', () => hasBoldEmphasis(input));
    thenStepSync('周囲に地の文があると、true を返す', () => {
      assert.strictEqual(result, true);
    });
  });

  it('全文を <strong> で囲むと、強調の対比が無いので false を返す', async () => {
    await explains('`hasBoldEmphasis` が全文を囲んだ強調を判定するテストです。全文を `<strong>` で囲んだ場合に、強調の対比を持たないため `false` が返ることを確認します。');
    const input = givenStepSync('全文を <strong> で囲んだ文字列がある', () => '<strong>全文まるごと太字</strong>');
    const result = whenStepSync('<strong> による強調の有無を判定する', () => hasBoldEmphasis(input));
    thenStepSync('強調の対比が無いので false を返す', () => {
      assert.strictEqual(result, false);
    });
  });

  it('複数の <strong> で全文を覆っても、false を返す', async () => {
    await explains('`hasBoldEmphasis` が複数の `<strong>` で全文を覆う場合のテストです。複数の `<strong>` が全文を覆う場合に、`false` が返ることを確認します。');
    const input = givenStepSync('複数の <strong> で全文を覆った文字列がある', () => '<strong>前半</strong><strong>後半</strong>');
    const result = whenStepSync('<strong> による強調の有無を判定する', () => hasBoldEmphasis(input));
    thenStepSync('false を返す', () => {
      assert.strictEqual(result, false);
    });
  });

  it('複数の <strong> の間が空白だけだと、全文とみなして false を返す', async () => {
    await explains('`hasBoldEmphasis` が `<strong>` の間の空白を判定するテストです。`<strong>` の間が空白だけの場合に、全文とみなして `false` が返ることを確認します。');
    const input = givenStepSync('複数の <strong> の間が空白だけの文字列がある', () => '<strong>前半</strong>  <strong>後半</strong>');
    const result = whenStepSync('<strong> による強調の有無を判定する', () => hasBoldEmphasis(input));
    thenStepSync('全文とみなして false を返す', () => {
      assert.strictEqual(result, false);
    });
  });

  it('<strong> の外に地の文が 1 文字でもあると、true を返す', async () => {
    await explains('`hasBoldEmphasis` が `<strong>` の外の地の文を判定するテストです。外に地の文が 1 文字でもある場合に、`true` が返ることを確認します。');
    const input = givenStepSync('<strong> の外に地の文を 1 文字持つ文字列がある', () => '<strong>ほぼ全文太字</strong>。');
    const result = whenStepSync('<strong> による強調の有無を判定する', () => hasBoldEmphasis(input));
    thenStepSync('true を返す', () => {
      assert.strictEqual(result, true);
    });
  });

  it('<strong> の外が <span> の地の文でも、true を返す', async () => {
    await explains('`hasBoldEmphasis` が `<span>` の地の文を判定するテストです。`<strong>` の外が `<span>` の地の文である場合に、`true` が返ることを確認します。');
    const input = givenStepSync('<strong> の外が <span> の地の文である文字列がある', () => '<strong>要点</strong><span>補足</span>');
    const result = whenStepSync('<strong> による強調の有無を判定する', () => hasBoldEmphasis(input));
    thenStepSync('true を返す', () => {
      assert.strictEqual(result, true);
    });
  });

  it('<b> だけだと、false を返す', async () => {
    await explains('`hasBoldEmphasis` が `<b>` を強調として扱わないテストです。`<b>` だけで強調した場合に、`false` が返ることを確認します。');
    const input = givenStepSync('<b> だけを含む文字列がある', () => '要点は<b>ここ</b>です');
    const result = whenStepSync('<strong> による強調の有無を判定する', () => hasBoldEmphasis(input));
    thenStepSync('false を返す', () => {
      assert.strictEqual(result, false);
    });
  });

  it('<strong></strong> の中身が空だと、false を返す', async () => {
    await explains('`hasBoldEmphasis` が中身の空の `<strong>` を判定するテストです。`<strong></strong>` の中身が空の場合に、`false` が返ることを確認します。');
    const input = givenStepSync('中身が空の <strong></strong> を含む文字列がある', () => '<strong></strong>本文');
    const result = whenStepSync('<strong> による強調の有無を判定する', () => hasBoldEmphasis(input));
    thenStepSync('false を返す', () => {
      assert.strictEqual(result, false);
    });
  });

  it('<strong> の中身が空白だけだと、false を返す', async () => {
    await explains('`hasBoldEmphasis` が空白だけの `<strong>` を判定するテストです。`<strong>` の中身が空白だけの場合に、`false` が返ることを確認します。');
    const input = givenStepSync('中身が空白だけの <strong> を含む文字列がある', () => '<strong>   </strong>本文');
    const result = whenStepSync('<strong> による強調の有無を判定する', () => hasBoldEmphasis(input));
    thenStepSync('false を返す', () => {
      assert.strictEqual(result, false);
    });
  });

  it('&lt;strong&gt; のようにエンティティになっていると、false を返す', async () => {
    await explains('`hasBoldEmphasis` がエンティティ化されたタグを判定するテストです。`&lt;strong&gt;` のようにエンティティになっている場合に、タグとして扱わず `false` が返ることを確認します。');
    const input = givenStepSync('&lt;strong&gt; のエンティティを含む文字列がある', () => '&lt;strong&gt;ここ&lt;/strong&gt;');
    const result = whenStepSync('<strong> による強調の有無を判定する', () => hasBoldEmphasis(input));
    thenStepSync('false を返す', () => {
      assert.strictEqual(result, false);
    });
  });

  it('<strong> に閉じタグが無いと、false を返す', async () => {
    await explains('`hasBoldEmphasis` が閉じタグのない `<strong>` を判定するテストです。閉じタグが存在しない場合に、`false` が返ることを確認します。');
    const input = givenStepSync('閉じタグの無い <strong> を含む文字列がある', () => '<strong>閉じ忘れ');
    const result = whenStepSync('<strong> による強調の有無を判定する', () => hasBoldEmphasis(input));
    thenStepSync('false を返す', () => {
      assert.strictEqual(result, false);
    });
  });

  it('タグが無いと、false を返す', async () => {
    await explains('`hasBoldEmphasis` がタグを含まない文字列を判定するテストです。太字のタグが存在しない場合に、`false` が返ることを確認します。');
    const input = givenStepSync('タグを含まない文字列がある', () => '太字のない本文');
    const result = whenStepSync('<strong> による強調の有無を判定する', () => hasBoldEmphasis(input));
    thenStepSync('false を返す', () => {
      assert.strictEqual(result, false);
    });
  });

  it('文字列でない値を渡すと、false を返す', async () => {
    await explains('`hasBoldEmphasis` に文字列でない値を渡すテストです。数値を渡した場合に、例外を発生させず `false` が返ることを確認します。');
    const input = givenStepSync('文字列でない値がある', () => 123 as unknown as string);
    const result = whenStepSync('<strong> による強調の有無を判定する', () => hasBoldEmphasis(input));
    thenStepSync('false を返す', () => {
      assert.strictEqual(result, false);
    });
  });
});

describe('hasDisallowedEmTag', () => {
  it('<em> を含むと、true を返す', async () => {
    await explains('`hasDisallowedEmTag` が `<em>` を検出するテストです。`<em>` を含む文字列を渡した場合に、`true` が返ることを確認します。');
    const input = givenStepSync('<em> を含む文字列がある', () => '本文は<em>ここ</em>です');
    const result = whenStepSync('<em> の有無を判定する', () => hasDisallowedEmTag(input));
    thenStepSync('true を返す', () => {
      assert.strictEqual(result, true);
    });
  });

  it('<em> に属性が付いていても、true を返す', async () => {
    await explains('`hasDisallowedEmTag` が属性付きの `<em>` を検出するテストです。`<em>` に `class` 属性が付いている場合でも、`true` が返ることを確認します。');
    const input = givenStepSync('属性の付いた <em> を含む文字列がある', () => '本文は<em class="hl">ここ</em>です');
    const result = whenStepSync('<em> の有無を判定する', () => hasDisallowedEmTag(input));
    thenStepSync('true を返す', () => {
      assert.strictEqual(result, true);
    });
  });

  it('<EM> のように大文字でも、true を返す', async () => {
    await explains('`hasDisallowedEmTag` が大文字のタグを検出するテストです。`<EM>` のように大文字で書いた場合でも、`true` が返ることを確認します。');
    const input = givenStepSync('大文字の <EM> を含む文字列がある', () => '本文は<EM>ここ</EM>です');
    const result = whenStepSync('<em> の有無を判定する', () => hasDisallowedEmTag(input));
    thenStepSync('true を返す', () => {
      assert.strictEqual(result, true);
    });
  });

  it('<em> に閉じタグが無くても、true を返す', async () => {
    await explains('`hasDisallowedEmTag` が閉じタグのない `<em>` を検出するテストです。閉じタグが存在しない場合でも、`true` が返ることを確認します。');
    const input = givenStepSync('閉じタグの無い <em> を含む文字列がある', () => '本文は<em>閉じ忘れ');
    const result = whenStepSync('<em> の有無を判定する', () => hasDisallowedEmTag(input));
    thenStepSync('true を返す', () => {
      assert.strictEqual(result, true);
    });
  });

  it('<strong> だけだと、false を返す', async () => {
    await explains('`hasDisallowedEmTag` が `<strong>` を禁止対象にしないテストです。`<strong>` だけを含む文字列を渡した場合に、`false` が返ることを確認します。');
    const input = givenStepSync('<strong> だけを含む文字列がある', () => '要点は<strong>ここ</strong>です');
    const result = whenStepSync('<em> の有無を判定する', () => hasDisallowedEmTag(input));
    thenStepSync('false を返す', () => {
      assert.strictEqual(result, false);
    });
  });

  it('タグが無いと、false を返す', async () => {
    await explains('`hasDisallowedEmTag` がタグを含まない文字列を判定するテストです。タグが存在しない場合に、`false` が返ることを確認します。');
    const input = givenStepSync('タグを含まない文字列がある', () => 'タグのない本文');
    const result = whenStepSync('<em> の有無を判定する', () => hasDisallowedEmTag(input));
    thenStepSync('false を返す', () => {
      assert.strictEqual(result, false);
    });
  });

  it('文字列でない値を渡すと、false を返す', async () => {
    await explains('`hasDisallowedEmTag` に文字列でない値を渡すテストです。数値を渡した場合に、例外を発生させず `false` が返ることを確認します。');
    const input = givenStepSync('文字列でない値がある', () => 123 as unknown as string);
    const result = whenStepSync('<em> の有無を判定する', () => hasDisallowedEmTag(input));
    thenStepSync('false を返す', () => {
      assert.strictEqual(result, false);
    });
  });
});
