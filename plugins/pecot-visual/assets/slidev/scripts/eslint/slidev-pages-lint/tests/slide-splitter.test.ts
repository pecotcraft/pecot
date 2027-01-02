/**
@module-tag component
*/
import { test } from 'vitest';
import assert from 'node:assert';
import { parseSync } from '@slidev/parser';
import { readSources } from '../lib/utils/page-sources.ts';
import { splitSlides } from '../lib/utils/slide-splitter.ts';
import { explains } from '../../../../../../../../tools/living-docs/src/vitest/explains.js';
import { testFeature } from '../../../../../../../../tools/living-docs/src/vitest/test-feature.js';
import { givenStepSync, whenStepSync, thenStepSync } from '../../../../../../../../tools/living-docs/src/vitest/step.js';

testFeature('PV-MCP-SLIDE_LINT');

const doc = (...lines: string[]): string => `${lines.join('\n')}\n`;

const DOCUMENTS = [
  { name: '空のファイル', text: '' },
  { name: 'frontmatter の無いページ', text: doc('# 見出し') },
  { name: 'frontmatter だけのページ', text: doc('---', 'layout: plain', '---') },
  { name: '項目の無い frontmatter のページ', text: doc('---', '---', '本文') },
  { name: '閉じていない frontmatter のページ', text: doc('---', 'layout: plain') },
  { name: '本文に --- があるページ', text: doc('---', 'layout: plain', '---', '前半', '', '---', '', '後半') },
  { name: '本文に ---- があるページ', text: doc('---', 'layout: plain', '---', '前半', '', '----', '', '後半') },
  { name: '本文に --- と文字の行があるページ', text: doc('前半', '--- memo', '', '後半') },
  { name: '本文に空白で始まる --- があるページ', text: doc('前半', '', ' ---', '', '後半') },
  { name: '本文に *** があるページ', text: doc('前半', '', '***', '', '後半') },
  { name: '末尾に --- があるページ', text: doc('---', 'layout: plain', '---', '本文', '', '---') },
  { name: '末尾の改行が無い --- で終わるページ', text: '本文\n\n---' },
  { name: '--- が 2 行続くページ', text: doc('前半', '---', '---', '', '後半') },
  { name: '---- の次に --- があるページ', text: doc('前半', '----', '---', '', '後半') },
  { name: 'スライドが 3 枚ある slides.md', text: doc('---', 'theme: none', '---', '', '---', 'src: ./pages/a.md', '---', '', '---', 'src: ./pages/b.md', '---') },
  { name: '--- の次の行が空行のページ', text: doc('---', '', 'layout: plain', '---', '本文') },
  { name: 'バッククォート 3 つのコードブロックに --- があるページ', text: doc('```yaml', '---', 'src: ./pages/a.md', '---', '```') },
  { name: 'バッククォート 4 つのコードブロックに --- があるページ', text: doc('````md', '```', '---', '```', '---', '````', '', '---', '', '後半') },
  { name: '字下げしたコードブロックに --- があるページ', text: doc('- 項目', '  ```yaml', '---', '  ```', '', '---', '', '後半') },
  { name: '字下げしたコードブロックを、字下げの無い行で閉じるページ', text: doc('  ```yaml', '---', 'a: 1', '---', '```') },
  { name: '閉じていないコードブロックに --- があるページ', text: doc('```yaml', 'a: 1', '', '---', '', '後半') },
  { name: 'チルダのコードブロックに --- があるページ', text: doc('~~~yaml', 'a: 1', '', '---', '', 'b: 2', '~~~') },
  { name: '発表者ノートに --- があるページ', text: doc('本文', '', '<!--', '前半', '', '---', '', '後半', '-->') },
  { name: '1 行のコメントの後に --- があるページ', text: doc('<!-- メモ -->', '', '---', '', '後半') },
  { name: '閉じていないコメントに --- があるページ', text: doc('<!-- メモ', '', '---', '', '後半') },
  { name: 'コメントの終わりと同じ行で、次のコメントが始まるページ', text: doc('<!-- 前半', '--> body <!--', '---', '-->', '', '---', '', '後半') },
  { name: '先頭に yaml のコードブロックがあるページ', text: doc('```yaml', 'src: ./pages/a.md', '```', '', '本文') },
  { name: '2 枚目の先頭に yml のコードブロックがあるページ', text: doc('前半', '', '---', '', '```yml', 'layout: plain', 'src: ./pages/a.md', '```') },
  { name: 'frontmatter の値に --- があるページ', text: doc('---', 'title: 前半---後半', 'src: ./pages/a.md', '---') },
  { name: '改行が CRLF のページ', text: doc('---', 'src: ./pages/a.md', '---', '前半', '', '---', '', '後半').replaceAll('\n', '\r\n') },
  { name: '先頭に BOM があるページ', text: `\uFEFF${doc('---', 'src: ./pages/a.md', '---')}` },
  { name: 'src が引用符付きの slides.md', text: doc('---', 'src: "./pages/a.md"', '---') },
  { name: 'src の後にコメントがある slides.md', text: doc('---', 'src: ./pages/a.md # 売上', '---') },
  { name: 'src にスライドの番号がある slides.md', text: doc('---', 'src: ./pages/a.md#1,3', '---') },
  { name: 'src をコメントアウトした slides.md', text: doc('---', 'layout: plain', '# src: ./pages/a.md', '---') },
  { name: 'src が別の項目の中にある slides.md', text: doc('---', 'image:', '  src: ./pages/a.md', '---') },
  { name: 'src が複数行の文字列の slides.md', text: doc('---', 'src: >-', '  ./pages/a.md', '---') },
];

test.each(DOCUMENTS)('$name を分割すると、範囲・frontmatter・src が @slidev/parser の結果と一致する', async ({ name, text }) => {
  await explains(`スライドに分割する \`splitSlides\` と、\`src\` を読む \`readSources\` のテストです。${name}の場合に、結果が \`@slidev/parser\` の \`parseSync\` と一致することを確認します。`);
  const markdown = givenStepSync('Markdown の文書がある', () => text);
  const { slides, sources, expected } = whenStepSync('2 つの関数と @slidev/parser で分割する', () => ({
    slides: splitSlides(markdown),
    sources: readSources(markdown),
    expected: parseSync(markdown, '/talk/slides.md').slides,
  }));
  thenStepSync('スライドの範囲・frontmatter の文字列・src の値が一致する', () => {
    assert.deepStrictEqual(
      slides.map(({ start, end, frontmatter }) => ({ start, end, frontmatter: frontmatter?.text })),
      expected.map(({ start, end, frontmatterRaw }) => ({ start, end, frontmatter: frontmatterRaw })),
    );
    assert.deepStrictEqual(
      sources.map(({ value }) => value),
      expected.map(({ frontmatter }) => frontmatter.src).filter((src) => src !== undefined),
    );
  });
});

const SOURCE_LINES = [
  { name: '2 枚目のスライドの frontmatter', text: doc('---', 'theme: none', '---', '', '---', 'layout: plain', 'src: ./pages/a.md', '---'), line: 7 },
  { name: 'yaml のコードブロック', text: doc('', '```yaml', 'layout: plain', 'src: ./pages/a.md', '```'), line: 4 },
  { name: 'CRLF の frontmatter', text: doc('---', 'layout: plain', 'src: ./pages/a.md', '---').replaceAll('\n', '\r\n'), line: 3 },
];

test.each(SOURCE_LINES)('$name に src があると、src の行番号を返す', async ({ name, text, line }) => {
  await explains(`\`src\` を読む \`readSources\` のテストです。${name}に \`src\` がある場合に、文書の先頭から数えた行番号を返すことを確認します。`);
  const markdown = givenStepSync('src を記述した文書がある', () => text);
  const sources = whenStepSync('readSources を呼ぶ', () => readSources(markdown));
  thenStepSync('src の値と行番号を返す', () => {
    assert.deepStrictEqual(sources, [{ value: './pages/a.md', line }]);
  });
});

const IGNORED_SOURCES = [
  { name: '空の src', text: doc('---', 'src:', '---') },
  { name: '空の文字列の src', text: doc('---', "src: ''", '---') },
  { name: '数値の src', text: doc('---', 'src: 1', '---') },
  { name: '一覧だけの frontmatter', text: doc('---', '- src', '---') },
];

test.each(IGNORED_SOURCES)('$name を読むと、登録として返さない', async ({ name, text }) => {
  await explains(`\`src\` を読む \`readSources\` のテストです。${name}の場合に、空配列を返すことを確認します。`);
  const markdown = givenStepSync('ページのパスの無い文書がある', () => text);
  const sources = whenStepSync('readSources を呼ぶ', () => readSources(markdown));
  thenStepSync('空配列を返す', () => {
    assert.deepStrictEqual(sources, []);
  });
});

test('同じ frontmatter に YAML のエイリアスと解釈される値があっても、src を返す', async () => {
  await explains('`src` を読む `readSources` のテストです。`title: **売上**` のように、値への変換が例外になる項目がある場合に、`src` の値を返すことを確認します。');
  const markdown = givenStepSync('title の値が ** で始まる文書がある', () => doc('---', 'title: **売上**', 'src: ./pages/a.md', '---'));
  const sources = whenStepSync('readSources を呼ぶ', () => readSources(markdown));
  thenStepSync('src の値と行番号を返す', () => {
    assert.deepStrictEqual(sources, [{ value: './pages/a.md', line: 3 }]);
  });
});
