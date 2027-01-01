/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { createProject, registerPages } from './deck-lint.js'
import { inWork } from './in-process-server.js'
import { targetOf } from './slide-operation.js'
import { invokeTool, isRecord } from './tool-call.js'

// 違反の文を 1 つの文字列で書くと、このファイルが文章の規則に違反する
const HYPE = ['ゲーム', 'チェンジャー', 'となる基盤です。'].join('')
const HEADING_26 = 'これはとても長い見出しで二十文字を超えてしまう例です'
const DIAGRAM_MARGIN = 60
// draw.io は、線の太さの 1px を図の大きさに加える
const STROKE = 1

// シナリオに記載した検査の対象と、規則の名前
const RULES: ReadonlyMap<string, readonly string[]> = new Map([
  ['ページの登録', ['slidev-pages-lint/no-missing-page', 'slidev-pages-lint/require-slides-entry']],
  ['ページの分割', ['slidev-pages-lint/no-triple-hyphen-in-frontmatter', 'slidev-pages-lint/no-content-before-frontmatter', 'slidev-pages-lint/one-slide-per-file']],
  ['レイアウトに無い項目', ['slidev-pages-lint/no-unknown-props']],
  ['クリックの回数', ['slidev-pages-lint/validate-clicks']],
  ['印の対象の図形', ['slidev-pages-lint/no-missing-marker-cell']],
  ['項目の文字数と件数', ['text-constraints/max-chars']],
  ['項目の件数の一致', ['slidev-pages-lint/require-matching-length']],
  ['図の大きさ', ['slidev-pages-lint/no-scaled-drawio']],
])

function readText(world: AssertWorld, file: string): string {
  return readFileSync(inWork(world, file), 'utf8')
}

function readDeclaration(theme: string): Readonly<Record<string, unknown>> {
  const declaration: unknown = JSON.parse(readFileSync(path.join(theme, 'pecot-theme.json'), 'utf8'))
  if (!isRecord(declaration)) throw new Error('pecot-theme.json がオブジェクトではありません')
  return declaration
}

function drawioOf(world: AssertWorld): Readonly<Record<string, unknown>> {
  const { drawio } = readDeclaration(inWork(world, '/work/theme'))
  if (!isRecord(drawio)) throw new Error('pecot-theme.json に drawio がありません')
  return drawio
}

function enableOnly(...rules: readonly string[]): (theme: string) => void {
  return (theme) => {
    const lint = { rules: Object.fromEntries(rules.map(rule => [rule, 'error'])) }
    writeFileSync(path.join(theme, 'pecot-theme.json'), JSON.stringify({ ...readDeclaration(theme), lint }, undefined, 2))
  }
}

function rewriteLinkReference(world: AssertWorld, from: string, to: string): void {
  const file = inWork(world, '/work/theme/references/link.yaml')
  const text = readFileSync(file, 'utf8')
  assert.ok(text.includes(from), `link.yaml に ${from} がありません`)
  writeFileSync(file, text.replace(from, () => to))
}

function writeProjectPage(world: AssertWorld, name: string, lines: readonly string[]): void {
  const file = inWork(world, `/work/talk/pages/${name}`)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, `${lines.join('\n')}\n`)
}

function appendToSlides(world: AssertWorld, lines: readonly string[]): void {
  appendFileSync(inWork(world, '/work/talk/slides.md'), `\n${lines.join('\n')}\n`)
}

export function salesPage(...body: readonly string[]): readonly string[] {
  return ['---', 'layout: plain', 'heading: 売上の内訳', '---', '', ...body]
}

function placePage(world: AssertWorld, name: string, lines: readonly string[]): void {
  writeProjectPage(world, name, lines)
  registerPages(world, [name])
}

export function linkPage(cards: number, labels: readonly string[] = []): readonly string[] {
  return [
    '---', 'layout: link', 'heading: 資料の一覧',
    ...labels.length > 0 ? ['labels:', ...labels.map(label => `  - ${label}`)] : [],
    'cards:', ...Array.from({ length: cards }, (_, index) => `  - title: 資料の${String(index + 1)}番\n    url: https://example.com/${String(index + 1)}`),
    '---',
  ]
}

export function hypePage(): readonly string[] {
  return ['---', 'layout: plain', 'heading: 基盤の紹介', 'body: 基盤の説明', '---', '', HYPE, '', '<!--', HYPE, '-->']
}

function placeDiagram(world: AssertWorld, name: string, width: number, height: number): void {
  const file = inWork(world, `/work/talk/public/diagrams/${name}`)
  mkdirSync(path.dirname(file), { recursive: true })
  const box = `<mxCell id="box" value="A" style="rounded=0;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="${String(width)}" height="${String(height)}" as="geometry"/></mxCell>`
  writeFileSync(file, `<mxfile><diagram name="p"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${box}</root></mxGraphModel></diagram></mxfile>`)
}

// ---- テーマ ----

Given('Slidev のプロジェクトのテーマは、検査の規則を既定のままにしている', async function (this: AssertWorld) {
  await createProject(this)
  rmSync(inWork(this, '/work/theme/pecot-theme.json'))
})

Given(/^Slidev のプロジェクトのテーマは、(.+)を検査する規則を有効にしている$/, async function (this: AssertWorld, target: string) {
  const rules = RULES.get(target)
  assert.ok(rules !== undefined, `${target}を検査する規則を、このファイルの RULES に記載してください`)
  await createProject(this, 'in-process', enableOnly(...rules))
})

Given('テーマのレイアウト `plain` には、`heading` と `body` の項目だけがある', function (this: AssertWorld) {
  const properties = readText(this, '/work/theme/references/plain.yaml').split('\nprops:\n', 2)[1]?.split('\n\n', 1)[0] ?? ''
  assert.deepEqual(properties.split('\n').filter(line => /^ {2}\w+:$/.test(line)), ['  heading:', '  body:'])
})

Given('テーマのレイアウト `plain` は、`heading` の上限を 20 文字と定めている', function (this: AssertWorld) {
  assert.match(readText(this, '/work/theme/references/plain.yaml'), /'heading':\n {4}min_chars: 2\n {4}max_chars: 20\n/)
})

Given('テーマのレイアウト `link` は、カードを 3 件ずつ表示すると定めている', function (this: AssertWorld) {
  rewriteLinkReference(this, 'clicks:\n  supported: false', 'clicks:\n  supported: true\n  validation:\n    type: pagination\n    source_prop: cards\n    per_page: 3')
})

Given('テーマのレイアウト `link` は、`cards` の上限を 6 件と定めている', function (this: AssertWorld) {
  rewriteLinkReference(this, 'text_constraints:\n', 'text_constraints:\n  \'cards\':\n    max_items: 6\n')
})

Given('テーマのレイアウト `link` は、`labels` の件数を `cards` の件数と同じにすると定めている', function (this: AssertWorld) {
  rewriteLinkReference(this, '  cards:\n    type: \'Array\'', '  labels:\n    type: \'Array\'\n    default: \'[]\'\n    description: \'分類\'\n    same_length_as: cards\n  cards:\n    type: \'Array\'')
})

Given('テーマのレイアウト `marked` は、draw.io の図の図形に印を表示するレイアウトとして定められている', function (this: AssertWorld) {
  assert.deepEqual(drawioOf(this)['markerLayouts'], ['marked'])
})

Given('テーマのレイアウト `panel` は、図の枠を 400×300px と定めている', function (this: AssertWorld) {
  assert.deepEqual(drawioOf(this)['panels'], { panel: { width: 400, height: 300 } })
})

Given('枠の中に 60px の余白が必要なので、縮小せずに表示できる図の上限は 340×240px になっている', function (this: AssertWorld) {
  assert.deepEqual(drawioOf(this)['panels'], { panel: { width: 340 + DIAGRAM_MARGIN, height: 240 + DIAGRAM_MARGIN } })
})

// ---- ページと図 ----

Given('`slides.md` に、`pages\\/draft.md` の登録が無い', function (this: AssertWorld) {
  assert.ok(!readText(this, '/work/talk/slides.md').includes('draft.md'))
})

Given('Slidev のプロジェクトに、`pages\\/draft.md` がある', function (this: AssertWorld) {
  writeProjectPage(this, 'draft.md', ['---', 'layout: plain', 'heading: 下書きのページ', '---'])
})

Given('`slides.md` で、`pages\\/draft.md` の `src:` が HTML のコメントの中に記述されている', function (this: AssertWorld) {
  appendToSlides(this, ['<!--', '---', 'src: ./pages/draft.md', '---', '-->'])
})

Given(/^Slidev のプロジェクトに、`(pages\/[^`]+)` が無い$/, function (this: AssertWorld, page: string) {
  assert.equal(existsSync(inWork(this, `/work/talk/${page}`)), false)
})

Given(/^ページ `pages\/([^`]+)` の登録が、`slides\.md` に `(src: [^`]+)` と記述されている$/, function (this: AssertWorld, name: string, source: string) {
  writeProjectPage(this, name, ['---', 'layout: plain', 'heading: 売上の内訳', '---'])
  appendToSlides(this, ['---', source, '---'])
})

Given(/^ページ `pages\/sales\.md` の 8 行目の本文は `(-+)` になっている$/, function (this: AssertWorld, separator: string) {
  placePage(this, 'sales.md', salesPage('前半の文です。', '', separator, '', '後半の文です。'))
})

Given('ページ `pages\\/sales.md` のコードブロックの中に、`---` の行が 2 行ある', function (this: AssertWorld) {
  placePage(this, 'sales.md', salesPage('```yaml', '---', 'name: sales', '---', '```'))
})

Given('レイアウトが `link` のページ `pages\\/links.md` に、{int} 件のカードがある', function (this: AssertWorld, cards: number) {
  placePage(this, 'links.md', linkPage(cards))
})

Given('`pages\\/links.md` に `clicks` が無い', function (this: AssertWorld) {
  assert.ok(!readText(this, '/work/talk/pages/links.md').includes('clicks'))
})

Given('Slidev のプロジェクトの draw.io の図に、図形 `none` が無い', function (this: AssertWorld) {
  placeDiagram(this, 'flow.drawio', 100, 100)
})

Given('レイアウトが `marked` のページ `pages\\/flow.md` は、印の位置として、その図の図形 `none` を指定している', function (this: AssertWorld) {
  placePage(this, 'flow.md', ['---', 'layout: marked', 'heading: 処理の流れ', 'diagramContent:', '  xmlSrc: /diagrams/flow.drawio', 'steps:', '  - marker:', '      cell: none', '---'])
})

Given('レイアウトが `plain` のページ `pages\\/long.md` の `heading` は、26 文字になっている', function (this: AssertWorld) {
  assert.equal(HEADING_26.length, 26)
  placePage(this, 'long.md', ['---', 'layout: plain', `heading: ${HEADING_26}`, '---'])
})

Given(/^Slidev のプロジェクトの draw\.io の図の大きさは、(\d+)×(\d+)px になっている$/, function (this: AssertWorld, width: string, height: string) {
  placeDiagram(this, 'wide.drawio', Number(width) - STROKE, Number(height) - STROKE)
})

Given('ページ `pages\\/sales.md` の項目 `body` に、誇張表現がある', function (this: AssertWorld) {
  placePage(this, 'sales.md', ['---', 'layout: plain', 'heading: 基盤の紹介', `body: ${HYPE}`, '---'])
})

// ---- 検査 ----

When('エージェントが、Slidev のプロジェクトを検査する', async function (this: AssertWorld) {
  await invokeTool(this, 'slide_lint', { dir: targetOf(this).project })
})
