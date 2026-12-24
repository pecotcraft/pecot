// #1062: 書体の自動埋め込みが実ライブラリまで届き、結合後も全スライド分が残ることの検証。結合はスライド 1 を base に採るため、書体の少ない end を 1 枚目に置く（和集合を作らない退行を捉えるため）。
// transition の順序は #1070 で section の p:timing が無くなったため slidev-to-pptx-animation-policy.test.ts が引き継ぐ。#1147: 既定と `--no-single-pass` の両方で通す。

/* eslint-disable security/detect-non-literal-fs-filename */
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { attachFile } from '../_helpers/attach.js'
import { isBrowserReady } from '../_helpers/browser-ready.js'
import { assertCliBuilt, createPecotvRunner, lastEvent, createFixtureThemeSpec } from '../_helpers/pecotv-e2e-run.js'
import { parsePart } from '../_helpers/ooxml-parts.js'
import { expectConvertRouteFromEnvironment } from '../_helpers/single-pass-route.js'
import { readZipEntries } from '../_helpers/zip-entries.js'
import { useTemporaryDirectory } from '../_helpers/temporary-directory.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'

/**
presentationml / content-types 側の prefix。ooxml-parts の OOXML_NS は xlsx 用で p: を持たない。
*/
const PPTX_NS: Readonly<Record<string, string>> = {
  p: 'http://schemas.openxmlformats.org/presentationml/2006/main',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  ct: 'http://schemas.openxmlformats.org/package/2006/content-types',
}

/**
`p:embeddedFont` が持ちうる字形要素。1 字形 = `ppt/fonts/*.fntdata` 1 件に対応する。
*/
const FONT_STYLES: readonly string[] = ['regular', 'bold', 'italic', 'boldItalic']

const BODY_TYPEFACE = 'Inter'
const HEADING_TYPEFACE = 'Noto Sans JP'

const temporaryRoot = useTemporaryDirectory('pecotv-embedded-fonts-', { hook: 'all' })

const runPecotv = createPecotvRunner({
  logPrefix: 'embedded-fonts',
  // 本ファイルは全ステップが exit 0 を期待するため、0 以外はすべて一次情報を残す。
  isUnexpectedExit: status => status !== 0,
})

/**
`slide create` が置いた slides.md を、書体の少ないページが 1 枚目に来る順序へ組み直す（headmatter は残す）。
*/
function reorderedDeck(original: string): string {
  const lines = original.split('\n')
  const closingIndex = lines.indexOf('---', 1)
  if (closingIndex === -1 || lines[0] !== '---') {
    throw new Error(`slides.md の headmatter を特定できません:\n${original.slice(0, 200)}`)
  }
  const headmatter = lines
    .slice(0, closingIndex + 1)
    .map(line => (line.startsWith('src:') ? 'src: ./pages/end.md' : line))
  return [
    ...headmatter,
    '',
    '---',
    'src: ./pages/cover.md',
    '---',
    '',
    '---',
    'src: ./pages/section.md',
    '---',
    '',
  ].join('\n')
}

beforeAll(() => {
  assertCliBuilt()
})

afterAll(() => {
  if (temporaryRoot() !== '') rmSync(temporaryRoot(), { recursive: true, force: true })
})

// Chromium cache 不在環境では skip する（cold ダウンロードの所要が読めない。
// golden-path-create-convert.test.ts と同じ方針）。
const isChromiumReady = await isBrowserReady()

/**
deck を作って変換し、出力の埋め込み書体を確かめる（`routeArguments` と `expectRoute` は変換方式の引数と done payload の確認）。
*/
async function convertAndAssertEmbeddedFonts(
  name: string,
  routeArguments: readonly string[],
  expectRoute: (done: ReturnType<typeof lastEvent>) => void,
): Promise<void> {
  const projectDirectory = temporaryRoot(`${name}-deck`)
  const pptxOut = temporaryRoot(`${name}.pptx`)
  // 追跡下の fixture を書き換えないよう、mkdtemp 配下へ `slide create` する。
  // create が plugin-root の node_modules への symlink を張るので、tmp でも build が通る。
  const themeSpec = createFixtureThemeSpec(temporaryRoot(`${name}-theme`))
  const slidesMdPath = path.join(projectDirectory, 'slides.md')
  const created = givenStepSync('書体の少ない end を 1 枚目にしたデッキがある', () => {
    const result = runPecotv(`create-${name}`, ['slide', 'create', projectDirectory, '--theme', themeSpec])
    writeFileSync(slidesMdPath, reorderedDeck(readFileSync(slidesMdPath, 'utf8')))
    return result
  })

  const converted = await whenStep('並べ替えたデッキを変換する', async () => {
    const convert = runPecotv(`convert-${name}`, ['slide', 'convert', projectDirectory, '--out', pptxOut, '--json', ...routeArguments])
    return { convert, entries: await readZipEntries(pptxOut) }
  })
  await attachFile('変換した PPTX', pptxOut)

  thenStepSync('デッキが作られ、変換が完了イベントつきで成功し、変換方式が期待の方式を示す', () => {
    expect(created.status).toBe(0)
    expect(converted.convert.status).toBe(0)
    // SIGTERM kill との区別。done event が出ていれば pipeline は最後まで実行されている。
    const convertDone = lastEvent(converted.convert.stdout, 'slide.convert.done')
    expect(convertDone).toBeDefined()
    expectRoute(convertDone)
  })

  const { entries } = converted
  thenStepSync('本文と見出しの書体が 1 つずつ載り、字形の宣言数と fntdata の件数が一致する', () => {
    const presentation = parsePart(entries, 'ppt/presentation.xml')
    // (a) 和集合: スライド 1 に無い見出し書体も embeddedFontLst に残る。
    const typefaces = presentation
      .selectNodes('/p:presentation/p:embeddedFontLst/p:embeddedFont/p:font', PPTX_NS)
      .map(node => node.getAttr('typeface') ?? '')
    expect(typefaces).toContain(BODY_TYPEFACE)
    expect(typefaces).toContain(HEADING_TYPEFACE)
    // 1 typeface = 1 p:embeddedFont（字形は子要素側）。重複した宣言が無いこと。
    expect(new Set(typefaces).size).toBe(typefaces.length)

    // (b) 字形の宣言数と font part の実数が一致する（採番のずれ・取りこぼしを弾く）。
    const glyphCount = FONT_STYLES
      .map(style => presentation
        .selectNodes(`/p:presentation/p:embeddedFontLst/p:embeddedFont/p:${style}`, PPTX_NS).length)
      .reduce((total, count) => total + count, 0)
    const fontParts = entries.keys().filter(part => part.startsWith('ppt/fonts/')).toArray()
    expect(glyphCount).toBeGreaterThan(0)
    expect(fontParts).toHaveLength(glyphCount)
    console.info(`[embedded-fonts:${name}] typeface=${typefaces.join(' / ')} glyph=${String(glyphCount)} fontParts=${String(fontParts.length)}`)
  })
  thenStepSync('fntdata の Default 宣言が 1 件で、スライドが 3 枚以上ある', () => {
    // fntdata の Default 宣言は 1 件（base に既存があるときの二重追加を弾く）。
    const fontDataDefaults = parsePart(entries, '[Content_Types].xml')
      .selectNodes('//ct:Default', PPTX_NS)
      .filter(node => node.getAttr('Extension') === 'fntdata')
    expect(fontDataDefaults).toHaveLength(1)
    const slideParts = entries.keys()
      .filter(part => /^ppt\/slides\/slide\d+\.xml$/.test(part)).toArray()
    expect(slideParts.length).toBeGreaterThanOrEqual(3)
  })
  thenStepSync('embedTrueTypeFonts が true になる', () => {
    // 埋め込みを実際に使わせる宣言が p:presentation に載る（ECMA-376 の既定は false）。
    const presentationRoot = parsePart(entries, 'ppt/presentation.xml').selectNodes('/p:presentation', PPTX_NS)[0]
    expect(presentationRoot?.getAttr('embedTrueTypeFonts')).toBe('true')
  })
}

describe.skipIf(!isChromiumReady)('CUJ: 書体の少ないページを 1 枚目にした deck で埋め込み書体が残る', () => {
  it('`embeddedFontLst` に本文と見出しの両方の書体が載り、`fntdata` の件数が宣言と一致する', async () => {
    await explains('実際の Chromium で変換した PPTX の埋め込み書体のテストです。本文の書体だけの 1 枚目から始まる deck を変換した場合に、`embeddedFontLst` に Inter と Noto Sans JP が載ることを確認します。')
    expect.hasAssertions()
    // 変換方式の assert（#1147）: 既定は 1 パス方式、PECOTV_SINGLE_PASS=0 なら現行の方式で変換している
    await convertAndAssertEmbeddedFonts('embedded-fonts', [], expectConvertRouteFromEnvironment)
  }, 660_000)

  it('`--no-single-pass` で変換しても、`embeddedFontLst` に両方の書体が載り、`fntdata` の件数が宣言と一致する', async () => {
    await explains('埋め込み書体のテストです。`--no-single-pass` でステップごとの方式に切り替えた場合も、同じ判定になり、完了の結果の `timings` に `singlePass` が含まれないことを確認します。')
    expect.hasAssertions()
    await convertAndAssertEmbeddedFonts('embedded-fonts-per-step', ['--no-single-pass'], (done) => {
      expect(done?.timings).not.toHaveProperty('singlePass')
    })
  }, 660_000)
})
