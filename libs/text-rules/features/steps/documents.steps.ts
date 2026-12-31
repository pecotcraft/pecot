import { Given } from '@cucumber/cucumber'

import { DEARU, DOUBLED, DOUBLED_PHRASE } from './sentences.js'
import { literal } from './world.js'
import type { TextRulesWorld } from './world.js'

const FORTY_CHARACTERS = '設定画面の一覧から変更する項目の名前を選択したあとに新しい値の入力欄で内容の確認'.padEnd(40, 'x').slice(0, 40)
const DISABLE = '<!-- textlint-disable -->'
const ENABLE = '<!-- textlint-enable -->'

function badDocument(): string {
  return `# 見出し\n\n${DOUBLED}\n`
}

Given(literal('文書 `docs/bad.md` の 3 行目に、助詞「も」を 2 回含む文がある'), function (this: TextRulesWorld) {
  this.write('docs/bad.md', badDocument())
})

Given(/^文書 `docs\/guide\.md` の 1 行目に、`(.+)` がある$/, function (this: TextRulesWorld, sentence: string) {
  this.write('docs/guide.md', `${sentence}\n`)
})

Given(literal('BOM で始まり、改行が CRLF の `docs/bom.md` の 3 行目に、助詞「も」を 2 回含む文がある'), function (this: TextRulesWorld) {
  this.write('docs/bom.md', `\u{FEFF}${badDocument().replaceAll('\n', '\r\n')}`)
})

Given(literal(String.raw`${'`src/message.py`'} の文字列で、違反のある文の前に ${'`'}\n${'`'} と ${'`'}\u3042${'`'} がある`), function (this: TextRulesWorld) {
  this.write('src/message.py', String.raw`x = "a\n\u3042 ${DOUBLED}"` + '\n')
})

Given(literal('`docs/good.md` に、違反の無い文だけがある'), function (this: TextRulesWorld) {
  this.write('docs/good.md', '# 見出し\n\n短い文です。\n')
})

Given(/^スライドの(?:項目の文字列|本文)が `(.+)` になっている$/, function (this: TextRulesWorld, text: string) {
  this.slideText = text
})

Given(literal('助詞「も」を 2 回含む文が、バッククォートの中、コードブロックの中、HTML のタグの属性だけに記載されている'), function (this: TextRulesWorld) {
  this.content = `\`${DOUBLED_PHRASE}\`を確認します。\n\n\`\`\`text\n${DOUBLED}\n\`\`\`\n\n<span title="${DOUBLED_PHRASE}">値</span>を確認します。\n`
})

Given('文書に、文末が「である」の箇条書きの項目がある', function (this: TextRulesWorld) {
  this.content = `- 値は文字列${DEARU}。\n`
})

Given(/^次の項目のインラインコードに、(`.+`) がある$/, function (this: TextRulesWorld, code: string) {
  this.content += `- 入力例は ${code} ${DEARU}。\n`
})

Given(/^箇条書きの項目の中のコードブロックに、`(.+)` がある$/, function (this: TextRulesWorld, text: string) {
  this.content = `- 値を入力する\n\n  \`\`\`text\n  ${text}\n  \`\`\`\n`
})

Given(/^文書に、(`.+`) のインラインコードを含む文がある$/, function (this: TextRulesWorld, code: string) {
  this.content = `値に ${code} を入力します。\n`
})

Given(/^同じ文のインラインコードの外に、`(.+)` が 1 回だけある$/, function (this: TextRulesWorld, text: string) {
  this.content = `手順を${text}、${this.content}`
})

Given(/^箇条書きの項目の HTML のタグの属性に、`(.+)` がある$/, function (this: TextRulesWorld, text: string) {
  this.content = `- <span title="${text}">値</span> を入力する\n`
})

Given(literal('文の長さが、120 字の URL を含めると 100 字を超え、除くと 100 字以内になる'), function (this: TextRulesWorld) {
  this.content = `設定の値は ${'https://example.com/'.padEnd(120, 'a')} の一覧を参照します。\n`
})

Given(literal('箇条書きに、句点の無い 40 字の項目が 3 つある'), function (this: TextRulesWorld) {
  this.content = `- ${FORTY_CHARACTERS}\n`.repeat(3)
})

Given(literal('文書 `docs/join.md` に、句点の無い 40 字の行が、空行を挟まずに 3 行続く'), function (this: TextRulesWorld) {
  this.write('docs/join.md', `${FORTY_CHARACTERS}\n`.repeat(3))
})

Given(literal('`docs/bad.md` に違反のある文があり、`docs/none.md` は存在しない'), function (this: TextRulesWorld) {
  this.write('docs/bad.md', badDocument())
})

Given(literal('Feature の行が無く、Scenario の行から始まる `sample.feature` がある'), function (this: TextRulesWorld) {
  this.write('sample.feature', 'Scenario: 短い名前\n  Given 前提がある\n')
})

Given(literal('利用者のリポジトリの `.textlintrc.json` が、`no-doubled-joshi` を無効にしている'), function (this: TextRulesWorld) {
  this.write('.textlintrc.json', JSON.stringify({ rules: { 'no-doubled-joshi': false, 'preset-ja-technical-writing': { 'no-doubled-joshi': false } } }))
})

Given(literal('同じリポジトリの `docs/bad.md` に、助詞「も」を 2 回含む文がある'), function (this: TextRulesWorld) {
  this.write('docs/bad.md', badDocument())
})

Given(literal('`src/sample.ts` のコメント、文字列、変数の名前に、助詞「も」を 2 回含む語句が 1 つずつある'), function (this: TextRulesWorld) {
  this.write('src/sample.ts', `// ${DOUBLED}\nexport const ${DOUBLED_PHRASE} = 1\nexport const text = '${DOUBLED}'\n`)
})

Given(literal('`data/sample.json` と `data/sample.yaml` のキーと値に、助詞「も」を 2 回含む文が 1 つずつある'), function (this: TextRulesWorld) {
  this.write('data/sample.json', `{\n  "${DOUBLED}": 1,\n  "value": "${DOUBLED}"\n}\n`)
  this.write('data/sample.yaml', `${DOUBLED}: 1\nvalue: ${DOUBLED}\n`)
})

Given(literal('`.textlintignore` に `specs/**` の行がある'), function (this: TextRulesWorld) {
  this.write('.textlintignore', 'specs/**\n')
})

Given(literal('`specs/a.md`・`specs/b.md`・`docs/a.md` のそれぞれに、違反のある文がある'), function (this: TextRulesWorld) {
  for (const file of ['specs/a.md', 'specs/b.md', 'docs/a.md']) this.write(file, `${DOUBLED}\n`)
})

Given(literal('`docs/quote.md` に、`textlint-disable` のコメント、違反のある文、`textlint-enable` のコメント、違反のある文が、この順にある'), function (this: TextRulesWorld) {
  this.write('docs/quote.md', `${DISABLE}\n\n${DOUBLED}\n\n${ENABLE}\n\n${DOUBLED}\n`)
})

Given(literal('`src/sample.ts`・`src/sample.vue`・`features/sample.feature` のそれぞれに、同じ順のコメントと違反のある文がある'), function (this: TextRulesWorld) {
  this.write('src/sample.ts', `// ${DISABLE}\nexport const a = '${DOUBLED}'\n// ${ENABLE}\nexport const b = '${DOUBLED}'\n`)
  this.write('src/sample.vue', `<template>\n  ${DISABLE}\n  <p>${DOUBLED}</p>\n  ${ENABLE}\n  <p>${DOUBLED}</p>\n</template>\n`)
  this.write('features/sample.feature', `Feature: 名前\n\n  # ${DISABLE}\n  Scenario: ${DOUBLED}\n    Given 前提がある\n\n  # ${ENABLE}\n  Scenario: ${DOUBLED}\n    Given 前提がある\n`)
})

Given(/^`docs\/rule\.md` に、`(<!-- textlint-disable .+ -->)` のコメントがある$/, function (this: TextRulesWorld, comment: string) {
  this.content = `${comment}\n\n`
})

Given(literal('コメントの後の文に、`no-doubled-joshi` と `sentence-length` の両方の違反がある'), function (this: TextRulesWorld) {
  this.write('docs/rule.md', `${this.content}${DOUBLED_PHRASE}${'x'.repeat(101)}。\n`)
})
