// 2 つの PPTX を XPath 抽出値レベルで相互比較するヘルパ。
//
// 「全変換の出力」と「差分変換の出力」が同じかを、正解源（golden）を持たずに判定するための
// 共有ロジック。統合テスト（fake 変換）・e2e（実 Chromium）・実機検証（外部 pptx モード）の
// 3 箇所から同じ観点で使う。
// pptx 全体のバイト一致は課さない。
// ただし `ppt/media/` は差分キャッシュの主成果物なので、標準では内容ハッシュまで見る。
//
// 比較観点を次に示す。
//   - `p:sldIdLst/p:sldId` の件数。
//     merge の rebuildSldIdLst が id / r:id を件数から決定論的に再構築する。
//     そのため、この比較は「枚数が同じ」以上の意味を持たない。
//     **順序は part 索引（ppt/slides/slideN.xml）ごとの内容比較で担保する**。
//   - 形状座標 `//a:xfrm/a:off` の x / y、`//a:xfrm/a:ext` の cx / cy。
//   - テキスト `//a:t`。
//   - フォント `//a:rPr/a:latin` / `//a:rPr/a:ea` の typeface。
//   - 文字詰め `//a:rPr` の spc。
//   - ハイパーリンク `//a:rPr/a:hlinkClick` の r:id。
//   - `ppt/slides/_rels/slideN.xml.rels` の Relationship（Id / Type / Target）。
//   - スライドごとの `//a:blip` 件数と、`ppt/media/` の part 名 → 内容ハッシュ / PNG 寸法。

import { expect } from 'vitest'

import { snapshotPptx, valuesOf, type MediaValues, type PptxSnapshot, type SlideValues } from './pptx-snapshot.js'

/**
退化検知の強さ。実デッキには画像のみのスライドがあり得るため、外部比較では緩める。
*/
export type DegeneracyGate = 'per-slide' | 'deck'

/**
media の比較の強さ。実変換の非決定性が測定された環境では 'dimensions' に落とす。
*/
export type MediaComparison = 'sha256' | 'dimensions'

export interface ComparisonOptions {
  /**
  デッキ枚数の絶対値。外部 pptx モードのように事前に確定しない場合は省略する
  */
  readonly expectedSlideCount?: number
  /**
  既定 'per-slide'（合成デッキは全スライドがテキストと座標を持つ前提で書ける）
  */
  readonly degeneracyGate?: DegeneracyGate
  /**
  既定 'sha256'
  */
  readonly mediaComparison?: MediaComparison
}

/**
どちらの出力も空 / 破損している場合に比較が恒真になる、silent-green を防ぐ絶対値の下限検証。
比較の前に各出力単体へ当てる。

`degeneracyGate: 'deck'` は実デッキ向け。
テキストと xfrm を持たない画像のみのスライドは、正常な実デッキにも含まれる。
そのため per-slide で要求すると、正しい出力で落ちる。
*/
function assertPptxNotDegenerate(
  snapshot: Readonly<PptxSnapshot>,
  options: Readonly<ComparisonOptions>,
): void {
  const label = snapshot.path
  const entries = Object.entries(snapshot.slides)
  expect(entries.length, `${label}: slide part が 0 件`).toBeGreaterThan(0)
  expect(snapshot.sldIdCount, `${label}: sldIdLst 件数が slide part 件数と不一致`).toBe(entries.length)
  if (options.expectedSlideCount !== undefined) {
    expect(entries.length, `${label}: slide part 件数がデッキ枚数と不一致`).toBe(options.expectedSlideCount)
  }
  expect(Object.keys(snapshot.media).length, `${label}: ppt/media/ が 0 件`).toBeGreaterThan(0)

  const hasText = (values: Readonly<SlideValues>): boolean => valuesOf(values, 'text').length > 0
  const hasOffset = (values: Readonly<SlideValues>): boolean => valuesOf(values, 'offX').length > 0
  if ((options.degeneracyGate ?? 'per-slide') === 'deck') {
    expect(entries.some(([, values]) => hasText(values)), `${label}: デッキ全体で //a:t が 0 件`).toBe(true)
    expect(entries.some(([, values]) => hasOffset(values)), `${label}: デッキ全体で //a:xfrm/a:off が 0 件`).toBe(true)
    return
  }
  for (const [part, values] of entries) {
    expect(hasText(values), `${label}: ${part} の //a:t が 0 件`).toBe(true)
    expect(hasOffset(values), `${label}: ${part} の //a:xfrm/a:off が 0 件`).toBe(true)
  }
}

/**
media を比較の強さに応じて正規化する（'dimensions' は part 名と PNG 寸法だけ残す）。
*/
function normalizeMedia(
  media: Readonly<Record<string, MediaValues>>,
  comparison: MediaComparison,
): Readonly<Record<string, unknown>> {
  return comparison === 'sha256' ? media : Object.fromEntries(Object.entries(media).map(([part, values]) => [part, { png: values.png }]))
}

/**
2 つの PPTX パスを受け取り、絶対値の下限検証を通したうえで抽出値の一致を assert する。
`slides` / `slideRels` / `media` を `toStrictEqual` で比べる。
これにより不一致時は、vitest の diff が「どの part のどの観点がどう違うか」を出す。

@returns 取得済みの snapshot。呼び出し側が追加の assert をするとき、開き直さず使える。
*/
export async function expectPptxOutputsEquivalent(
  pathA: string,
  pathB: string,
  options: Readonly<ComparisonOptions> = {},
): Promise<{ readonly a: PptxSnapshot, readonly b: PptxSnapshot }> {
  const snapshotA = await snapshotPptx(pathA)
  const snapshotB = await snapshotPptx(pathB)
  assertPptxNotDegenerate(snapshotA, options)
  assertPptxNotDegenerate(snapshotB, options)
  expect(snapshotB.sldIdCount).toBe(snapshotA.sldIdCount)
  expect(snapshotB.slides).toStrictEqual(snapshotA.slides)
  expect(snapshotB.slideRels).toStrictEqual(snapshotA.slideRels)
  const mediaComparison = options.mediaComparison ?? 'sha256'
  expect(normalizeMedia(snapshotB.media, mediaComparison))
    .toStrictEqual(normalizeMedia(snapshotA.media, mediaComparison))
  return { a: snapshotA, b: snapshotB }
}
