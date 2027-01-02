import path from 'node:path'

import { Given, When } from '@cucumber/cucumber'
import type { World } from '@cucumber/cucumber'

import { checkFiles } from './check.js'
import { DEARU, DISABLE, DOUBLED, DOUBLED_PHRASE, ENABLE, FORTY_CHARACTERS, LONG } from './sentences.js'
import { CHECK_STEP, stateOf } from './state.js'

const BAD_DOCUMENT = `# 見出し\n\n${DOUBLED}\n`
const SPECIFICATIONS: readonly [string, string] = ['specs/a.md', 'specs/b.md']
const PROCEDURE = 'docs/a.md'

Given('文書の 3 行目に、助詞「も」を 2 回含む文がある', function (this: World) {
  const state = stateOf(this)
  const { file, byteOrderMark, newline } = state.documentFormat
  state.writeTarget(file, `${byteOrderMark}${BAD_DOCUMENT.replaceAll('\n', () => newline)}`)
})

Given('BOM で始まる、改行が CRLF の文書がある', function (this: World) {
  const state = stateOf(this)
  state.documentFormat = { file: 'docs/bom.md', byteOrderMark: '\u{FEFF}', newline: '\r\n' }
})

Given('文書に、違反の無い文だけがある', function (this: World) {
  const state = stateOf(this)
  state.writeTarget('docs/good.md', '# 見出し\n\n短い文です。\n')
})

Given(/^文書に、`([^`]+)` がある$/, function (this: World, sentence: string) {
  const state = stateOf(this)
  state.writeTarget('docs/guide.md', `${sentence}\n`)
})

Given('違反のある文書がある', function (this: World) {
  const state = stateOf(this)
  state.writeTarget('docs/bad.md', BAD_DOCUMENT)
})

Given('検査する 2 つ目の文書が存在しない', function (this: World) {
  const state = stateOf(this)
  state.targets.push('docs/none.md')
})

Given('文書のインラインコード・コードブロック・HTML のタグの属性だけに、助詞「も」を 2 回含む文がある', function (this: World) {
  const state = stateOf(this)
  state.writeTarget('docs/code.md', `\`${DOUBLED_PHRASE}\`を確認します。\n\n\`\`\`text\n${DOUBLED}\n\`\`\`\n\n<span title="${DOUBLED_PHRASE}">値</span>を確認します。\n`)
})

Given('文書に、文末が「である」の箇条書きの項目がある', function (this: World) {
  const state = stateOf(this)
  state.writeTarget('docs/sample.md', `- 値は文字列${DEARU}。\n`)
})

Given(/^次の項目のインラインコードに、(`.+`) がある$/, function (this: World, code: string) {
  const state = stateOf(this)
  state.editTarget(text => `${text}- 入力例は ${code} ${DEARU}。\n`)
})

Given(/^箇条書きの項目の中のコードブロックに、`(.+)` がある$/, function (this: World, text: string) {
  const state = stateOf(this)
  state.writeTarget('docs/sample.md', `- 値を入力する\n\n  \`\`\`text\n  ${text}\n  \`\`\`\n`)
})

Given(/^文書に、(`.+`) のインラインコードを含む文がある$/, function (this: World, code: string) {
  const state = stateOf(this)
  state.writeTarget('docs/sample.md', `値に ${code} を入力します。\n`)
})

Given(/^同じ文のインラインコードの外に、`(.+)` が 1 回だけある$/, function (this: World, phrase: string) {
  const state = stateOf(this)
  state.editTarget(text => `手順を${phrase}、${text}`)
})

Given(/^箇条書きの項目の HTML のタグの属性に、`(.+)` がある$/, function (this: World, text: string) {
  const state = stateOf(this)
  state.writeTarget('docs/sample.md', `- <span title="${text}">値</span> を入力する\n`)
})

Given(/^次の項目の HTML のコメントに、`(.+)` がある$/, function (this: World, comment: string) {
  const state = stateOf(this)
  state.editTarget(text => `${text}- 名前は文字列${DEARU}。<!-- ${comment} -->\n`)
})

Given(/^箇条書きの項目の HTML のコメントに、`(.+)` がある$/, function (this: World, comment: string) {
  const state = stateOf(this)
  state.writeTarget('docs/sample.md', `- <!-- ${comment} --> 値を入力する\n`)
})

Given(/^段落の HTML のコメントに、`(.+)` がある$/, function (this: World, comment: string) {
  const state = stateOf(this)
  state.writeTarget('docs/sample.md', `値を入力します。<!-- ${comment} -->\n`)
})

Given('文書に、120 字の URL を含めると 100 字を超え、除くと 100 字以内になる文がある', function (this: World) {
  const state = stateOf(this)
  state.writeTarget('docs/url.md', `設定の値は ${'https://example.com/'.padEnd(120, 'a')} の一覧を参照します。\n`)
})

Given('文書の箇条書きに、句点の無い 40 字の項目が 3 つある', function (this: World) {
  const state = stateOf(this)
  state.writeTarget('docs/list.md', `- ${FORTY_CHARACTERS}\n`.repeat(3))
})

Given('文書に、句点の無い 40 字の行が、空行を挟まずに 3 行ある', function (this: World) {
  const state = stateOf(this)
  state.writeTarget('docs/join.md', `${FORTY_CHARACTERS}\n`.repeat(3))
})

Given('文書の 1 行目に、見出しがある', function (this: World) {
  const state = stateOf(this)
  state.writeTarget('docs/length.md', '# 手順\n')
})

Given('文書の 3 行目の段落の先頭に、101 字の文がある', function (this: World) {
  const state = stateOf(this)
  state.editTarget(text => `${text}\n${LONG}\n`)
})

Given('文書の 3 行目の箇条書きの項目の先頭に、101 字の文がある', function (this: World) {
  const state = stateOf(this)
  state.editTarget(text => `${text}\n- ${LONG}\n`)
})

Given('文書の 1 行目と 2 行目に、箇条書きの項目の 120 字の文がある', function (this: World) {
  const state = stateOf(this)
  state.writeTarget('docs/list.md', `- ${'あ'.repeat(60)}\n  ${'あ'.repeat(59)}。\n`)
})

Given('文の 2 行目が、インラインコードで始まっている', function (this: World) {
  const state = stateOf(this)
  state.editTarget(text => text.replace('\n  あ', () => '\n  `あ`'))
})

Given('文書に、違反のある文が 2 つある', function (this: World) {
  const state = stateOf(this)
  state.writeTarget('docs/quote.md', `${DOUBLED}\n\n${DOUBLED}\n`)
})

Given('1 つ目の文が、textlint-disable のコメントと textlint-enable のコメントの間にある', function (this: World) {
  const state = stateOf(this)
  state.editTarget(text => text.replace(DOUBLED, () => `${DISABLE}\n\n${DOUBLED}\n\n${ENABLE}`))
})

Given('文書に、助詞「も」を 2 回含む、100 字を超える文がある', function (this: World) {
  const state = stateOf(this)
  state.writeTarget('docs/rule.md', `${DOUBLED_PHRASE}${'x'.repeat(101)}。\n`)
})

Given('文の前に、助詞の重複の規則の名前を記載した textlint-disable のコメントがある', function (this: World) {
  const state = stateOf(this)
  state.editTarget(text => `<!-- textlint-disable no-doubled-joshi -- 引用の文 -->\n\n${text}`)
})

Given('.textlintignore に、仕様書のディレクトリが記載されている', function (this: World) {
  const state = stateOf(this)
  state.write('.textlintignore', 'specs/**\n')
})

Given('仕様書のディレクトリに、違反のある仕様書が 2 つある', function (this: World) {
  const state = stateOf(this)
  for (const file of SPECIFICATIONS) state.write(file, `${DOUBLED}\n`)
})

Given('ほかのディレクトリに、違反のある手順書がある', function (this: World) {
  const state = stateOf(this)
  state.write(PROCEDURE, `${DOUBLED}\n`)
})

When('開発者が、仕様書を相対パスと絶対パスで 1 つずつ指定し、手順書と一緒に text-rules で検査する', CHECK_STEP, async function (this: World) {
  const state = stateOf(this)
  const [relative, absolute] = SPECIFICATIONS
  await checkFiles(state, [relative, path.join(state.directory, absolute), PROCEDURE])
})

Given('利用者のリポジトリの textlint の設定で、助詞の重複の規則が無効になっている', function (this: World) {
  const state = stateOf(this)
  state.write('.textlintrc.json', JSON.stringify({ rules: { 'no-doubled-joshi': false, 'preset-ja-technical-writing': { 'no-doubled-joshi': false } } }))
})

Given('同じリポジトリの文書に、助詞「も」を 2 回含む文がある', function (this: World) {
  const state = stateOf(this)
  state.writeTarget('docs/bad.md', BAD_DOCUMENT)
})
