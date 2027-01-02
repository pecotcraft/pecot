/**
@module-tag component
*/
import { test } from 'vitest';
import assert from 'node:assert';
import validFrontmatterRule from '../lib/rules/valid-frontmatter.ts';
import { explains } from '../../../../../../../../tools/living-docs/src/vitest/explains.js';
import { testFeature } from '../../../../../../../../tools/living-docs/src/vitest/test-feature.js';
import { givenStepSync, whenStepSync, thenStepSync } from '../../../../../../../../tools/living-docs/src/vitest/step.js';

testFeature('PV-MCP-SLIDE_LINT');

interface Report {
  messageId: string;
  loc: { line: number; column: number };
  data: { reason: string };
}

function runRule(text: string, filename = '/talk/pages/sales.md'): Report[] {
  const reports: Report[] = [];
  const context = {
    filename,
    sourceCode: { getText: () => text },
    report: (descriptor: Report) => reports.push(descriptor),
  };
  const visitors = validFrontmatterRule.create(context as never) as unknown as {
    root: (n: unknown) => void;
  };
  visitors.root({});
  return reports;
}

const INVALID = [
  { name: '値がコロンと空白を含む', text: '---\nlayout: plain\nheading: 売上: 前年比\n---\n', line: 3, reason: /mapping/ },
  { name: '最後の行の引用符が閉じていない', text: '---\nlayout: plain\nheading: "Sales\n---\n', line: 3, reason: /./ },
  { name: '同じ名前の項目が 2 つある', text: '---\nlayout: plain\nlayout: cover\n---\n', line: 3, reason: /duplicated/ },
  { name: '改行が CRLF で、値がコロンと空白を含む', text: '---\r\nheading: 売上: 前年比\r\n---\r\n', line: 2, reason: /mapping/ },
  { name: '閉じる --- がない', text: '---\nlayout: plain\n\n# 見出し\n', line: 1, reason: /no closing/ },
  { name: '値の一覧になっている', text: '---\n- plain\n---\n', line: 2, reason: /not a mapping/ },
  { name: '文字列だけになっている', text: '---\n売上の報告\n---\n', line: 2, reason: /not a mapping/ },
];

const VALID = [
  { name: '正しい frontmatter', text: '---\nlayout: plain\nheading: "売上: 前年比"\n---\n' },
  { name: '空の frontmatter', text: '---\n---\n' },
  { name: 'コメントだけの frontmatter', text: '---\n# メモ\n---\n' },
  { name: 'frontmatter のないページ', text: '# 見出し\n' },
  { name: '--- の次の行が空行のページ', text: '---\n\n売上: 前年: 比\n' },
  { name: '空のファイル', text: '' },
];

test.each(INVALID)('frontmatter の誤り（$name）を、誤りの行で 1 件だけ報告する', async ({ name, text, line, reason }) => {
  await explains(`frontmatter の YAML を検証する、\`valid-frontmatter\` のテストです。${name}場合に、誤りの行番号と理由を付けて 1 件だけ報告することを確認します。`);
  const page = givenStepSync('誤りのある frontmatter のページがある', () => text);
  const reports = whenStepSync('規則にかける', () => runRule(page));
  thenStepSync('誤りの行で、理由を付けて 1 件だけ報告する', () => {
    assert.strictEqual(reports.length, 1);
    assert.strictEqual(reports[0].messageId, 'invalidFrontmatter');
    assert.deepStrictEqual(reports[0].loc, { line, column: 0 });
    assert.match(reports[0].data.reason, reason);
  });
});

test.each(VALID)('$name を渡すと、報告しない', async ({ name, text }) => {
  await explains(`frontmatter の YAML を検証する、\`valid-frontmatter\` のテストです。${name}の場合に、何も報告しないことを確認します。`);
  const page = givenStepSync('誤りのないページがある', () => text);
  const reports = whenStepSync('規則にかける', () => runRule(page));
  thenStepSync('何も報告しない', () => {
    assert.deepStrictEqual(reports, []);
  });
});

test('_references/ 配下のファイルは、誤りがあっても報告しない', async () => {
  await explains('frontmatter の YAML を検証する、`valid-frontmatter` のテストです。`_references/` 配下のファイルの場合に、誤りがあっても何も報告しないことを確認します。');
  const filename = givenStepSync('_references 配下のファイルのパスがある', () => '/talk/pages/_references/sales.md');
  const reports = whenStepSync('誤りのある frontmatter を規則にかける', () => runRule(INVALID[0].text, filename));
  thenStepSync('何も報告しない', () => {
    assert.deepStrictEqual(reports, []);
  });
});
