// #1070: 「明示指定のアニメーションだけ通し、装飾は p:timing ごと落とす」方針の検証。スライド 2 は装飾のみ（除去）、3 は明示指定 3 要素 + 装飾 1 要素（粒度はスライド単位なので効果が残る）。2 回目の変換でキャッシュ経由でも判定が復元されることを見る。
// #1147: 既定（1 パス方式）と `--no-single-pass` の両方で通す。envHash は方式ごとに分かれるため、2 回目も同じ方式の引数で実行する。

/* eslint-disable security/detect-non-literal-fs-filename */
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import path from 'node:path'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { XmlDocument } from '../../src/domain/_shared/ports.js'
import { attachFile } from '../_helpers/attach.js'
import { isBrowserReady } from '../_helpers/browser-ready.js'
import { assertCliBuilt, createPecotvRunner, lastEvent, createFixtureThemeSpec } from '../_helpers/pecotv-e2e-run.js'
import { parsePart } from '../_helpers/ooxml-parts.js'
import { expectConvertRouteFromEnvironment } from '../_helpers/single-pass-route.js'
import { readZipEntries } from '../_helpers/zip-entries.js'
import { useTemporaryDirectory } from '../_helpers/temporary-directory.js'
import { durationCeilingMs } from '../_helpers/duration-ceiling.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'

// hang regression を spawnSync の SIGTERM kill（600s）より手前で落とす上限。性能目標ではない。
// 並列測定の最悪 11.8s にマージン 4.4 倍を取り 55s へ切り上げ。2 回目が全 miss になると 1 回目と同じ所要時間になるため、(e) の cache payload assert を所要時間の側からも支える。
const TWO_CONVERT_CEILING_MS = durationCeilingMs(55_000)

/**
presentationml 側の prefix。ooxml-parts の OOXML_NS は xlsx 用で p: を持たない。
*/
const PPTX_NS: Readonly<Record<string, string>> = {
  p: 'http://schemas.openxmlformats.org/presentationml/2006/main',
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
}

const SECTION_SLIDE_PART = 'ppt/slides/slide2.xml'
const MIXED_SLIDE_PART = 'ppt/slides/slide3.xml'

/**
単一スライド pptx（staging）のスライドパーツ。merge 前は必ず 1 枚目だけを持つ。
*/
const SINGLE_SLIDE_PART = 'ppt/slides/slide1.xml'

/**
除去前の section スライドを読む staging 出力。
ファイル名は `<slidePrefix><stepIndex>.pptx` で、v-click 無しの stepIndex は slideNumber * 100（section は 200）。
*/
const SECTION_STAGING_PPTX = path.join('pptx', 'slides', 'slide-200.pptx')

/**
デッキのステップ数（cover / section / 混在 / end の 4 枚、v-click 無し）。
*/
const STEP_COUNT = 4

/**
section.md に書く文言。除去後もテキスト図形が残ることの実データ。
*/
const SECTION_TITLE = 'はじめに'
const SECTION_DESCRIPTION = '背景と目的を共有します'
const SECTION_PAGE = `---\nlayout: section\nheading: ${SECTION_TITLE}\ndescription: ${SECTION_DESCRIPTION}\n---\n`

/**
混在ページの本文。装飾側は fill-mode を指定しない素の CSS animation にし、最終状態を保持しない形にする。
*/
const MIXED_PAGE_BODY = `
<div data-pptx-animation="zoom-in" data-pptx-animation-duration="600">明示クリック</div>

<div data-pptx-animation="zoom-in" data-pptx-animation-duration="600" class="animate-trigger-with">明示同時</div>

<div data-pptx-animation="fly-in" data-pptx-animation-duration="600" class="animate-trigger-after">明示連続</div>

<div class="decoration-only">装飾</div>

<style>
.decoration-only {
  animation: decoration-fade 0.6s ease;
}
@keyframes decoration-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}
</style>
`

const temporaryRoot = useTemporaryDirectory('pecotv-animation-policy-', { hook: 'all' })

const runPecotv = createPecotvRunner({
  logPrefix: 'animation-policy',
  // 本ファイルは全ステップが exit 0 を期待するため、0 以外はすべて一次情報を残す。
  isUnexpectedExit: status => status !== 0,
})

/**
`slide create` が置いた slides.md を、headmatter を残して 4 枚構成へ組み直す。
*/
function animationPolicyDeck(original: string): string {
  const lines = original.split('\n')
  const closingIndex = lines.indexOf('---', 1)
  if (closingIndex === -1 || lines[0] !== '---') {
    throw new Error(`slides.md の headmatter を特定できません:\n${original.slice(0, 200)}`)
  }
  const headmatter = lines
    .slice(0, closingIndex + 1)
    .map(line => (line.startsWith('src:') ? 'src: ./pages/cover.md' : line))
  return [
    ...headmatter,
    '',
    '---',
    'src: ./pages/section.md',
    '---',
    '',
    '---',
    'title: 明示と装飾の混在',
    '---',
    MIXED_PAGE_BODY,
    '---',
    'src: ./pages/end.md',
    '---',
    '',
  ].join('\n')
}

/**
`p:timing` の出現エフェクトを出現順に平坦化する（click group > 同時発火グループ > `p:cTn[@presetID]`）。`with` は同時発火グループを共有し `after` は新しいグループになるため、違いは index にしか出ない。
*/
interface EffectRow {
  readonly presetID: string
  readonly presetSubtype: string
  readonly nodeType: string
  /**
  何回目のクリックで動くか（mainSeq 直下の par の 0 始まり index）
  */
  readonly clickGroupIndex: number
  /**
  同時発火グループの通し番号（同じ値なら同時に動く）
  */
  readonly triggerGroupIndex: number
  /**
  click group の発火条件 `p:cond/@delay`
  */
  readonly clickDelay: string
  /**
  同時発火グループの `p:cond/@delay`（afterEffect では前段の尺が入る）
  */
  readonly triggerDelay: string
}

function effectRowsOf(slide: Readonly<XmlDocument>): readonly EffectRow[] {
  const clickGroups = slide.selectNodes(
    '/p:sld/p:timing//p:seq/p:cTn[@nodeType=\'mainSeq\']/p:childTnLst/p:par',
    PPTX_NS,
  )
  const rows: EffectRow[] = []
  let triggerGroupIndex = -1
  for (const [clickGroupIndex, clickGroup] of clickGroups.entries()) {
    const clickDelay = clickGroup
      .selectNodes('./p:cTn/p:stCondLst/p:cond', PPTX_NS)[0]?.getAttr('delay') ?? ''
    for (const triggerGroup of clickGroup.selectNodes('./p:cTn/p:childTnLst/p:par', PPTX_NS)) {
      triggerGroupIndex += 1
      const triggerDelay = triggerGroup
        .selectNodes('./p:cTn/p:stCondLst/p:cond', PPTX_NS)[0]?.getAttr('delay') ?? ''
      for (const effect of triggerGroup.selectNodes('./p:cTn/p:childTnLst/p:par/p:cTn', PPTX_NS)) {
        rows.push({
          presetID: effect.getAttr('presetID') ?? '',
          presetSubtype: effect.getAttr('presetSubtype') ?? '',
          nodeType: effect.getAttr('nodeType') ?? '',
          clickGroupIndex,
          triggerGroupIndex,
          clickDelay,
          triggerDelay,
        })
      }
    }
  }
  return rows
}

/**
混在ページで固定する 4 効果。
`presetID` / `presetSubtype` は dom-to-pptx 2.1.1 の実測値で、この 2 値だけが落ちたら上流 `PRESETS` の変更を疑う。
pecotv の退行なら、件数・順序・nodeType・delay も崩れる。
*/
const EXPECTED_MIXED_EFFECTS: readonly EffectRow[] = [
  {
    presetID: '23',
    presetSubtype: '16',
    nodeType: 'clickEffect',
    clickGroupIndex: 0,
    triggerGroupIndex: 0,
    clickDelay: 'indefinite',
    triggerDelay: '0',
  },
  {
    presetID: '23',
    presetSubtype: '16',
    nodeType: 'withEffect',
    clickGroupIndex: 0,
    // clickEffect と同じ同時発火グループ = 同一 inner par。
    triggerGroupIndex: 0,
    clickDelay: 'indefinite',
    triggerDelay: '0',
  },
  {
    presetID: '2',
    presetSubtype: '4',
    nodeType: 'afterEffect',
    clickGroupIndex: 0,
    // 新しい同時発火グループ。前段の duration ぶん遅れて動く。
    triggerGroupIndex: 1,
    clickDelay: 'indefinite',
    triggerDelay: '600',
  },
  {
    presetID: '10',
    presetSubtype: '0',
    nodeType: 'clickEffect',
    // 装飾は別 click group。混在スライドなので落とさずに残す。
    clickGroupIndex: 1,
    triggerGroupIndex: 2,
    clickDelay: 'indefinite',
    triggerDelay: '0',
  },
]

function timingCountOf(slide: Readonly<XmlDocument>): number {
  return slide.selectNodes('/p:sld/p:timing', PPTX_NS).length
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
アニメーションの検証用デッキを作る。`name` は作業ディレクトリと出力の名前。
*/
function createAnimationPolicyDeck(name: string): { readonly created: ReturnType<typeof runPecotv>, readonly projectDirectory: string } {
  const projectDirectory = temporaryRoot(`${name}-deck`)
  // 追跡下の fixture を書き換えないよう、mkdtemp 配下へ `slide create` する。
  // create が plugin-root の node_modules への symlink を張るので、tmp でも build が通る。
  const themeSpec = createFixtureThemeSpec(temporaryRoot(`${name}-theme`))
  const slidesMdPath = path.join(projectDirectory, 'slides.md')
  const created = runPecotv(`create-${name}`, ['slide', 'create', projectDirectory, '--theme', themeSpec])
  // 文言に依存する assertion のために、section.md を本ファイルの文言で書き直す。
  writeFileSync(path.join(projectDirectory, 'pages', 'section.md'), SECTION_PAGE)
  writeFileSync(slidesMdPath, animationPolicyDeck(readFileSync(slidesMdPath, 'utf8')))
  return { created, projectDirectory }
}

function convertAnimationPolicyDeck(name: string, projectDirectory: string, out: string, extraArguments: readonly string[]): ReturnType<typeof runPecotv> {
  return runPecotv(`convert-${name}`, ['slide', 'convert', projectDirectory, '--out', out, '--json', ...extraArguments])
}

/**
deck を作ってキャッシュなしで変換し、アニメーションの方針を確かめる（`routeArguments` と `expectRoute` は変換方式の引数と done payload の確認）。
*/
async function runAnimationPolicyCuj(
  name: string,
  routeArguments: readonly string[],
  expectRoute: (done: ReturnType<typeof lastEvent>) => void,
): Promise<void> {
  const itT0 = performance.now()
  const pptxOut = temporaryRoot(`${name}.pptx`)
  const { created, projectDirectory } = givenStepSync('4 枚構成のアニメーションの検証用デッキがある', () => createAnimationPolicyDeck(name))
  const sectionStagingPath = path.join(projectDirectory, SECTION_STAGING_PPTX)

  const converted = await whenStep('キャッシュなしで変換する', async () => {
    const convert = convertAnimationPolicyDeck(name, projectDirectory, pptxOut, ['--no-cache', ...routeArguments])
    return {
      convert,
      entries: await readZipEntries(pptxOut),
      stagingEntries: existsSync(sectionStagingPath) ? await readZipEntries(sectionStagingPath) : undefined,
    }
  })
  await attachFile('変換した PPTX', pptxOut)
  await attachFile('セクションの staging の PPTX', sectionStagingPath)

  thenStepSync('デッキが作られ、変換が完了イベントつきで成功し、変換方式が期待の方式を示す', () => {
    expect(created.status).toBe(0)
    expect(converted.convert.status).toBe(0)
    // SIGTERM kill との区別。done event が出ていれば pipeline は最後まで実行されている。
    const convertDone = lastEvent(converted.convert.stdout, 'slide.convert.done')
    expect(convertDone).toBeDefined()
    expectRoute(convertDone)
  })
  thenStepSync('除去前の section スライドは p:timing を持ち、変換後は p:timing もアニメーションの状態も無い', () => {
    // 陽性対照: 除去前（staging の単一スライド pptx）では同じスライドが p:timing を持つ。
    expect(converted.stagingEntries, `${sectionStagingPath} が無い`).toBeDefined()
    if (converted.stagingEntries === undefined) return
    expect(timingCountOf(parsePart(converted.stagingEntries, SINGLE_SLIDE_PART))).toBeGreaterThan(0)

    const section = parsePart(converted.entries, SECTION_SLIDE_PART)
    expect(timingCountOf(section)).toBe(0)
    // アニメーション状態はすべて timing の内側にあるので、外側にも残らない。
    for (const xpath of ['//p:bldLst', '//p:animEffect', '//p:set', '//p:seq', '//*[@grpId]']) {
      expect(section.selectNodes(xpath, PPTX_NS), `${xpath} が timing の外に残っている`).toHaveLength(0)
    }
  })
  thenStepSync('section スライドの図形の大きさが正で、タイトルと説明文が残る', () => {
    // 除去は図形に触らない。描画の一致は slide_convert.feature のシナリオが確かめる。
    const section = parsePart(converted.entries, SECTION_SLIDE_PART)
    const sectionPictureExtents = section
      .selectNodes('//p:pic//a:ext[@cx]', PPTX_NS)
      .map(node => ({
        cx: Math.trunc(Number(node.getAttr('cx') ?? '0')),
        cy: Math.trunc(Number(node.getAttr('cy') ?? '0')),
      }))
    expect(sectionPictureExtents.length).toBeGreaterThan(0)
    for (const extent of sectionPictureExtents) {
      expect(extent.cx).toBeGreaterThan(0)
      expect(extent.cy).toBeGreaterThan(0)
    }
    const sectionText = section.selectNodes('//a:t', PPTX_NS).map(node => node.text()).join('\n')
    expect(sectionText).toContain(SECTION_TITLE)
    expect(sectionText).toContain(SECTION_DESCRIPTION)
  })
  thenStepSync('混在スライドは p:timing を 1 件だけ持ち、4 つの効果が順序どおり載り、transition が timing より前に出る', () => {
    // 混在スライドは明示 3 効果 + 装飾 1 効果がこの順で載る。
    const mixed = parsePart(converted.entries, MIXED_SLIDE_PART)
    const mixedRows = effectRowsOf(mixed)
    expect(timingCountOf(mixed)).toBe(1)
    console.info(`[animation-policy:${name}] effects=${JSON.stringify(mixedRows)}`)
    expect(mixedRows).toStrictEqual(EXPECTED_MIXED_EFFECTS)
    // transition の mc:AlternateContent は timing より前に出る。
    const childNames = mixed.selectNodes('/p:sld/*', PPTX_NS).map(node => node.localName())
    const alternateContentIndex = childNames.indexOf('AlternateContent')
    const timingIndex = childNames.indexOf('timing')
    expect(alternateContentIndex).toBeGreaterThanOrEqual(0)
    expect(timingIndex).toBeGreaterThan(alternateContentIndex)
  })
  thenStepSync('変換の所要時間が上限に収まる', () => {
    const totalMs = performance.now() - itT0
    console.info(`[animation-policy:${name}] CUJ 合計 ${(totalMs / 1000).toFixed(1)}s (ceiling ${String(TWO_CONVERT_CEILING_MS / 1000)}s)`)
    expect(totalMs).toBeLessThan(TWO_CONVERT_CEILING_MS)
  })
}

/**
deck をキャッシュなしで変換してキャッシュを作り、もう一度変換して、キャッシュ経由でも判定が復元されることを確かめる。
2 回目は phase 1 が全ヒットで Chromium を起動せず、明示指定の有無は manifest から読み戻される。
*/
async function runAnimationPolicyCachedCuj(name: string, routeArguments: readonly string[]): Promise<void> {
  const itT0 = performance.now()
  const pptxOutCached = temporaryRoot(`${name}-cached.pptx`)
  const { projectDirectory } = givenStepSync('4 枚構成のデッキを、キャッシュなしで 1 回変換してキャッシュを作った', () => {
    const deck = createAnimationPolicyDeck(name)
    convertAnimationPolicyDeck(name, deck.projectDirectory, temporaryRoot(`${name}.pptx`), ['--no-cache', ...routeArguments])
    return deck
  })

  const converted = await whenStep('キャッシュを使って変換し直す', async () => {
    const cachedConvert = convertAnimationPolicyDeck(`${name}-cached`, projectDirectory, pptxOutCached, routeArguments)
    return { cachedConvert, cachedEntries: await readZipEntries(pptxOutCached) }
  })
  await attachFile('キャッシュの run の PPTX', pptxOutCached)

  thenStepSync('キャッシュを使った変換は全ヒットで成功する', () => {
    expect(converted.cachedConvert.status).toBe(0)
    const cachedDone = lastEvent(converted.cachedConvert.stdout, 'slide.convert.done')
    expect(cachedDone).toBeDefined()
    // envHash 等の変更でキャッシュが何の警告もなく全 miss になると、manifest 往復を検証しないまま pass する。
    expect(cachedDone?.cache).toMatchObject({ enabled: true, hits: STEP_COUNT, misses: 0 })
  })
  thenStepSync('混在スライドの 4 つの効果と、section の p:timing の無さが、キャッシュ経由でも同じになる', () => {
    const cachedMixed = parsePart(converted.cachedEntries, MIXED_SLIDE_PART)
    expect(timingCountOf(cachedMixed)).toBe(1)
    expect(effectRowsOf(cachedMixed)).toStrictEqual(EXPECTED_MIXED_EFFECTS)
    expect(timingCountOf(parsePart(converted.cachedEntries, SECTION_SLIDE_PART))).toBe(0)
  })
  thenStepSync('2 回の変換の合計時間が上限に収まる', () => {
    const totalMs = performance.now() - itT0
    console.info(`[animation-policy:${name}] CUJ 合計 ${(totalMs / 1000).toFixed(1)}s (ceiling ${String(TWO_CONVERT_CEILING_MS / 1000)}s)`)
    expect(totalMs).toBeLessThan(TWO_CONVERT_CEILING_MS)
  })
}

describe.skipIf(!isChromiumReady)('CUJ: 明示指定のアニメーションだけが pptx に残る', () => {
  it('装飾だけのスライドから `p:timing` が消え、混在するスライドには 4 つの効果が順序どおり残る', async () => {
    await explains('実際の Chromium で変換した PPTX のアニメーションの方針のテストです。装飾だけのスライドは `p:timing` が消え、明示指定を含むスライドには 4 つの効果が順序どおり残ることを確認します。')
    expect.hasAssertions()
    // 変換方式の assert（#1147）: 既定は 1 パス方式、PECOTV_SINGLE_PASS=0 なら現行の方式で変換している
    await runAnimationPolicyCuj('animation-policy', [], expectConvertRouteFromEnvironment)
  }, 660_000)

  it('キャッシュを使った 2 回目の変換でも、装飾だけのスライドの `p:timing` は無く、混在するスライドの 4 つの効果は同じ順序で残る', async () => {
    await explains('アニメーションの方針のテストです。キャッシュを作った後の 2 回目の変換が全ヒットになることを確認します。キャッシュ経由でも、混在スライドの 4 つの効果は同じで、装飾だけのスライドに `p:timing` が無いことも変わらないことを確認します。')
    expect.hasAssertions()
    await runAnimationPolicyCachedCuj('animation-policy-cached', [])
  }, 660_000)

  it('`--no-single-pass` で変換しても、装飾だけのスライドから `p:timing` が消え、混在するスライドには 4 つの効果が順序どおり残る', async () => {
    await explains('アニメーションの方針のテストです。`--no-single-pass` でステップごとの方式に切り替えた場合も、同じ判定になり、完了の結果の `timings` に `singlePass` が含まれないことを確認します。')
    expect.hasAssertions()
    await runAnimationPolicyCuj('animation-policy-per-step', ['--no-single-pass'], (done) => {
      expect(done?.timings).not.toHaveProperty('singlePass')
    })
  }, 660_000)

  it('`--no-single-pass` のキャッシュを使った 2 回目の変換でも、装飾だけのスライドの `p:timing` は無く、混在するスライドの 4 つの効果は同じ順序で残る', async () => {
    await explains('アニメーションの方針のテストです。`--no-single-pass` でキャッシュを作った後の 2 回目の変換が全ヒットになることを確認します。キャッシュ経由でも、混在スライドの 4 つの効果は同じで、装飾だけのスライドに `p:timing` が無いことも変わらないことを確認します。')
    expect.hasAssertions()
    await runAnimationPolicyCachedCuj('animation-policy-per-step-cached', ['--no-single-pass'])
  }, 660_000)
})
