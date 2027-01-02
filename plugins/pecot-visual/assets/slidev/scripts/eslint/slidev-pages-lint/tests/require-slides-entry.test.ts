/**
@module-tag component
*/
import { onTestFinished, test } from 'vitest';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findSlidesFile, getSlidesEntries, clearSlidesCache } from '../lib/utils/slides-loader.ts';
import requireSlidesEntryRule from '../lib/rules/require-slides-entry.ts';
import { explains } from '../../../../../../../../tools/living-docs/src/vitest/explains.js';
import { testFeature } from '../../../../../../../../tools/living-docs/src/vitest/test-feature.js';
import { givenStepSync, whenStepSync, thenStepSync } from '../../../../../../../../tools/living-docs/src/vitest/step.js';

testFeature('PV-MCP-SLIDE_LINT');

const templatesDir = path.resolve(import.meta.dirname, '../../_shared/tests/fixtures/deck');
const pagesDir = path.join(templatesDir, 'pages');
const slidesFile = path.join(templatesDir, 'slides.md');

const EXPECTED_PAGES = [
  'cover.md',
  'agenda.md',
  'annotated-diagram.md',
  'media-right-diagram.md',
  'stat-readout.md',
  'end.md',
];

function runOnFile(filePath: string): Array<{ messageId?: string }> {
  const reports: Array<{ messageId?: string }> = [];
  const mockContext = {
    filename: filePath,
    sourceCode: { getText: () => '' },
    report: (descriptor: { messageId?: string }) => reports.push(descriptor),
  };
  const visitors = requireSlidesEntryRule.create(mockContext as never) as unknown as {
    root: (n: unknown) => void;
  };
  visitors.root({});
  return reports;
}

test('pages/ 配下のファイルを渡すと、slides.md を発見する', async () => {
  await explains('`slides.md` を探す `findSlidesFile` のテストです。`pages/` 配下のファイルを渡した場合に、対応する `slides.md` が見つかることを確認します。');
  const filePath = givenStepSync('pages 配下のページのファイルがある', () => path.join(pagesDir, 'cover.md'));
  const result = whenStepSync('findSlidesFile を呼ぶ', () => findSlidesFile(filePath));
  thenStepSync('対応する slides.md のパスを返す', () => {
    assert.strictEqual(result, slidesFile);
  });
});

test('pages/ 外のファイルを渡すと、null を返す', async () => {
  await explains('`pages/` の外のファイルを渡した場合に、`null` が返ることを確認します。');
  const filePath = givenStepSync('pages の外にあるファイルがある', () => path.join(templatesDir, 'README.md'));
  const result = whenStepSync('findSlidesFile を呼ぶ', () => findSlidesFile(filePath));
  thenStepSync('null を返す', () => {
    assert.strictEqual(result, null);
  });
});

test('slides.md が存在しないディレクトリを渡すと、null を返す', async () => {
  await explains('`slides.md` が存在しないディレクトリを渡した場合に、`null` が返ることを確認します。');
  const filePath = givenStepSync('slides.md が存在しないディレクトリのファイルがある', () => '/nonexistent/pages/test.md');
  const result = whenStepSync('findSlidesFile を呼ぶ', () => findSlidesFile(filePath));
  thenStepSync('null を返す', () => {
    assert.strictEqual(result, null);
  });
});

test('fixture deck の slides.md を読むと、全エントリを取得する', async () => {
  await explains('`slides.md` のエントリを取得する `getSlidesEntries` のテストです。fixture deck の `slides.md` を読んだ場合に、すべてのページが取得されることを確認します。');
  const file = givenStepSync('fixture deck の slides.md がある', () => slidesFile);
  const entries = whenStepSync('getSlidesEntries を呼ぶ', () => {
    clearSlidesCache();
    return getSlidesEntries(file);
  });
  thenStepSync('すべてのページのパスを含むエントリを返す', () => {
    assert.strictEqual(entries.size, EXPECTED_PAGES.length);
    for (const page of EXPECTED_PAGES) {
      assert.ok(entries.has(path.join(pagesDir, page)), `missing: ${page}`);
    }
  });
});

test('src の書き方がどれでも、登録したページのパスを取得する', async () => {
  await explains('`slides.md` のエントリを取得する `getSlidesEntries` のテストです。引用符・コメント・スライドの番号・先頭の `/` のある `src` を読んだ場合に、登録したページのパスだけを取得することを確認します。');
  const file = givenStepSync('src の書き方が異なる slides.md がある', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'slidev-pages-lint-entries-'));
    onTestFinished(() => {
      fs.rmSync(directory, { recursive: true, force: true });
    });
    const sources = ['"./pages/quoted.md"', './pages/commented.md # 売上', './pages/numbered.md#1', '/pages/rooted.md'];
    const slidesPath = path.join(directory, 'slides.md');
    fs.writeFileSync(slidesPath, [...sources.map((source) => `---\nsrc: ${source}\n---\n`), '<!--\n---\nsrc: ./pages/draft.md\n---\n-->\n'].join('\n'));
    return slidesPath;
  });
  const entries = whenStepSync('getSlidesEntries を呼ぶ', () => {
    clearSlidesCache();
    return getSlidesEntries(file);
  });
  thenStepSync('登録した 4 ページのパスだけを返す', () => {
    const pages = path.join(path.dirname(file), 'pages');
    assert.deepStrictEqual([...entries], ['quoted.md', 'commented.md', 'numbered.md', 'rooted.md'].map((name) => path.join(pages, name)));
  });
});

test('slides.md を 2 回読むと、キャッシュを再利用する', async () => {
  await explains('`slides.md` を 2 回読んだ場合に、同じインスタンスが返り、キャッシュが再利用されることを確認します。');
  const file = givenStepSync('fixture deck の slides.md がある', () => slidesFile);
  const { entries1, entries2 } = whenStepSync('getSlidesEntries を 2 回呼ぶ', () => {
    clearSlidesCache();
    const entries1 = getSlidesEntries(file);
    const entries2 = getSlidesEntries(file);
    return { entries1, entries2 };
  });
  thenStepSync('2 回とも同じインスタンスを返す', () => {
    assert.strictEqual(entries1, entries2, 'same reference (cached)');
  });
});

test('存在しないファイルを読むと、空の Set を返す', async () => {
  await explains('存在しない `slides.md` を読んだ場合に、空の `Set` が返ることを確認します。');
  const file = givenStepSync('存在しない slides.md のパスがある', () => '/nonexistent/slides.md');
  const entries = whenStepSync('getSlidesEntries を呼ぶ', () => {
    clearSlidesCache();
    return getSlidesEntries(file);
  });
  thenStepSync('空の Set を返す', () => {
    assert.strictEqual(entries.size, 0);
  });
});

test('キャッシュをクリアすると、次の読み込みで別のインスタンスを返す', async () => {
  await explains('キャッシュをクリアした場合に、次の読み込みで別のインスタンスが返り、内容は同じであることを確認します。');
  const file = givenStepSync('fixture deck の slides.md がある', () => slidesFile);
  const { entries1, entries2 } = whenStepSync('キャッシュをクリアしながら getSlidesEntries を 2 回呼ぶ', () => {
    clearSlidesCache();
    const entries1 = getSlidesEntries(file);
    clearSlidesCache();
    const entries2 = getSlidesEntries(file);
    return { entries1, entries2 };
  });
  thenStepSync('別のインスタンスで内容は同じエントリを返す', () => {
    assert.notStrictEqual(entries1, entries2, 'different reference after clear');
    assert.deepStrictEqual(entries1, entries2, 'same content');
  });
});

test('meta.type を読むと、problem を返す', async () => {
  await explains('ページが `slides.md` に登録されていることを検証する、`require-slides-entry` 規則のテストです。規則の `meta.type` が `problem` であることを確認します。');
  const rule = givenStepSync('require-slides-entry ルールがある', () => requireSlidesEntryRule);
  const type = whenStepSync('ルールの meta.type を読む', () => rule.meta?.type);
  thenStepSync('problem を返す', () => {
    assert.strictEqual(type, 'problem');
  });
});

test('メッセージを読むと、missingEntry が定義されている', async () => {
  await explains('規則のメッセージとして `missingEntry` が定義されていることを確認します。');
  const rule = givenStepSync('require-slides-entry ルールがある', () => requireSlidesEntryRule);
  const meta = whenStepSync('ルールの meta を読む', () => rule.meta as { messages: Record<string, string> });
  thenStepSync('missingEntry のメッセージが定義されている', () => {
    assert.ok(meta.messages.missingEntry);
  });
});

test('create を呼ぶと、root と Program のビジターを返す', async () => {
  await explains('`create` を呼んだ場合に、`root` と `Program` のビジターが関数として返ることを確認します。');
  const mockContext = givenStepSync('ソースが空のコンテキストがある', () => ({
    sourceCode: { getText: () => '' },
    filename: '/test.md',
  }));
  const visitors = whenStepSync('create でビジターを作る', () => requireSlidesEntryRule.create(mockContext as never) as unknown as Record<string, unknown>);
  thenStepSync('root と Program のビジターを関数として返す', () => {
    assert.strictEqual(typeof visitors.root, 'function');
    assert.strictEqual(typeof visitors.Program, 'function');
  });
});

test('既存のページファイルを渡すと、報告しない', async () => {
  await explains('`slides.md` に登録済みのページファイルを渡した場合に、報告されないことを確認します。');
  const pages = givenStepSync('slides.md に登録済みのページファイルの一覧がある', () => EXPECTED_PAGES);
  const reportsByPage = whenStepSync('各ページを規則にかける', () => {
    clearSlidesCache();
    return pages.map((page) => ({ page, reports: runOnFile(path.join(pagesDir, page)) }));
  });
  thenStepSync('どのページにも何も報告しない', () => {
    for (const { page, reports } of reportsByPage) {
      assert.strictEqual(reports.length, 0, `unexpected error for ${page}`);
    }
  });
});

test('_references/ 配下のファイルだと、スキップする', async () => {
  await explains('`_references/` 配下のファイルを渡した場合に、検証が行われず、報告されないことを確認します。');
  const filePath = givenStepSync('_references 配下のファイルがある', () => path.join(pagesDir, '_references', 'test.md'));
  const reports = whenStepSync('規則にかける', () => {
    clearSlidesCache();
    return runOnFile(filePath);
  });
  thenStepSync('何も報告しない', () => {
    assert.strictEqual(reports.length, 0, '_references/ should be skipped');
  });
});

test('slides.md に含まれないファイルを渡すと、missingEntry を報告する', async () => {
  await explains('`slides.md` に登録されていないファイルを渡した場合に、`missingEntry` が 1 件報告されることを確認します。');
  const filePath = givenStepSync('slides.md に登録されていないページのファイルがある', () => path.join(pagesDir, 'new-unreferenced-page.md'));
  const reports = whenStepSync('規則にかける', () => {
    clearSlidesCache();
    return runOnFile(filePath);
  });
  thenStepSync('missingEntry を 1 件報告する', () => {
    assert.strictEqual(reports.length, 1);
    assert.strictEqual(reports[0].messageId, 'missingEntry');
  });
});

test('pages/ 外のファイルだと、slides.md が見つからないのでスキップする', async () => {
  await explains('`pages/` の外のファイルを渡した場合に、`slides.md` を見つけられず、検証が行われないため、報告されないことを確認します。');
  const filePath = givenStepSync('pages の外にあるファイルがある', () => '/some/other/dir/file.md');
  const reports = whenStepSync('規則にかける', () => {
    clearSlidesCache();
    return runOnFile(filePath);
  });
  thenStepSync('何も報告しない', () => {
    assert.strictEqual(reports.length, 0, 'non-pages file should be skipped');
  });
});
