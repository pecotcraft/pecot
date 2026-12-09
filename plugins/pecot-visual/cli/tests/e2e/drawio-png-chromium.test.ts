// CUJ: drawio_create が兄弟ファイルとして実描画の PNG を返す。screenshot.ts を実 chromium で通す（#1061 / PR #1066 F-13）。
// viewer.diagrams.net と fonts.googleapis.com へ実アクセスする。ネットワーク不通を skip 条件に足すと F-13 の処理が通知なしに評価されなくなるため、skip は「chromium 未取得」だけにする。

/* eslint-disable security/detect-non-literal-fs-filename -- 読み書きするのは mkdtemp で作った一時ディレクトリ配下のみ */
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { assertCliBuilt, formatOutputTails, isChromiumCached, spawnToolSync } from '../_helpers/pecotv-e2e-run.js'
import { attachFile } from '../_helpers/attach.js'
import { useTemporaryDirectory } from '../_helpers/temporary-directory.js'
import { durationCeilingMs } from '../_helpers/duration-ceiling.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

// PNG シグネチャ（8 byte）。以降に length(4) + "IHDR"(4) + width(4) + height(4) が続く。
const PNG_SIGNATURE_HEX = '89504e470d0a1a0a'
const IHDR_WIDTH_OFFSET = 16
const IHDR_HEIGHT_OFFSET = 20

// hang regression を spawnSync の SIGTERM kill より手前で落とす上限。性能目標ではない。
// 計測 2.2〜2.7s だが、viewer とフォント取得の遅延が読めないため、screenshot.ts の EXPORT_TIMEOUT_MS（60s）の外側に置く。
const DURATION_CEILING_MS = durationCeilingMs(90_000)
const SPAWN_TIMEOUT_MS = 120_000

/**
日本語 value の最小の図。全セルに fontFamily=sans-serif と whiteSpace=wrap を付け、警告 0 件（exit 0）にする。
*/
const JAPANESE_DIAGRAM = `<mxfile>
<diagram name="ja-minimal">
<mxGraphModel page="0" grid="0" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1">
<root>
  <mxCell id="0"/>
  <mxCell id="1" parent="0"/>
  <mxCell id="title" value="実描画の確認" style="text;html=1;whiteSpace=wrap;align=center;fontFamily=sans-serif;fontSize=24;fontColor=#4f46e5;" vertex="1" parent="1">
    <mxGeometry x="40" y="40" width="240" height="40" as="geometry"/>
  </mxCell>
  <mxCell id="box" value="日本語テキストを含む図形" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#ffffff;strokeColor=#4f46e5;fontFamily=sans-serif;" vertex="1" parent="1">
    <mxGeometry x="40" y="100" width="240" height="80" as="geometry"/>
  </mxCell>
</root>
</mxGraphModel>
</diagram>
</mxfile>
`

interface UrlDoneEvent {
  readonly event?: string
  readonly file?: string
  readonly png?: string | null
  readonly pngFailed?: boolean
  readonly warnings?: readonly string[]
}

const workDirectory = useTemporaryDirectory('pecotv-drawio-png-e2e-', { hook: 'all' })

// Chromium cache 不在環境では skip する（cold ダウンロードの所要が読めず ceiling を引けない）。
// 判定は e2e lane の他ファイルと同じ共有ヘルパに寄せる。
const isChromiumReady = isChromiumCached()

beforeAll(() => {
  assertCliBuilt()
})

afterAll(() => {
  if (workDirectory() !== '') rmSync(workDirectory(), { recursive: true, force: true })
})

/**
IHDR から width / height を読む。シグネチャと IHDR に届かない切り詰めは呼び出し前に弾く。
*/
function readPngSize(png: Readonly<Buffer>): { readonly width: number, readonly height: number } {
  return {
    width: png.readUInt32BE(IHDR_WIDTH_OFFSET),
    height: png.readUInt32BE(IHDR_HEIGHT_OFFSET),
  }
}

describe.skipIf(!isChromiumReady)('CUJ: drawio url が実 chromium で PNG を描画する', () => {
  it('日本語入りの図から exit 0 で PNG を書き出し、寸法を持つ PNG になる', async () => {
    await explains('`drawio url` の実際の Chromium での PNG の書き出しのテストです。日本語を含む図の場合に、終了コード 0 で、幅と高さを持つ PNG を書き出し、PNG に図の元データが埋め込まれることを確認します。')
    const inputPath = workDirectory('ja-minimal.drawio')
    const outputPath = workDirectory('ja-minimal.drawio.html')
    const expectedPngPath = workDirectory('ja-minimal.drawio.png')
    givenStepSync('日本語入りの図が書き出されている', () => {
      writeFileSync(inputPath, JAPANESE_DIAGRAM, 'utf8')
    })

    const startedAt = performance.now()
    const result = whenStepSync('drawio url を動かす', () =>
      spawnToolSync(['drawio', 'url', inputPath, '-o', outputPath, '--json'], {
        encoding: 'utf8',
        timeout: SPAWN_TIMEOUT_MS,
        maxBuffer: 64 * 1024 * 1024,
      }))
    const elapsedMs = performance.now() - startedAt
    const stdout = typeof result.stdout === 'string' ? result.stdout : ''
    const stderr = typeof result.stderr === 'string' ? result.stderr : ''
    console.info(`[drawio-png] url: exit=${String(result.status)} ${(elapsedMs / 1000).toFixed(1)}s`)
    await attachFile('書き出した PNG', expectedPngPath)
    // PNG 生成失敗は warn として stderr に出るだけで、exit と stdout のどちらにも理由が載らない。
    // これは commands/drawio/url.ts の pngFailed の分岐。失敗時の一次情報を残す。
    if (result.status !== 0) {
      console.error(
        `[drawio-png] 失敗 exit=${String(result.status)}\n`
        + formatOutputTails(stdout, stderr),
      )
    }

    thenStepSync('drawio url が終了コード 0 で終わる', () => {
      expect(result.status, `stderr tail: ${stderr.slice(-2000)}`).toBe(0)
    })

    thenStepSync('done の結果が PNG の失敗なしと PNG のパスを返す', () => {
      // eslint-disable-next-line no-restricted-syntax -- JSON.parse 戻りを UrlDoneEvent に narrowing
      const done = JSON.parse(stdout.trim()) as UrlDoneEvent
      expect(done.event).toBe('drawio.url.done')
      // pngFailed を先に見る。false でなければ以降の assert より前にここで理由が分かる。
      expect(done.pngFailed, `stderr tail: ${stderr.slice(-2000)}`).toBe(false)
      expect(done.png).toBe(expectedPngPath)
      expect(done.warnings).toBeUndefined()
    })

    const png = thenStepSync('書き出した PNG を読む', () => {
      expect(existsSync(expectedPngPath)).toBe(true)
      return readFileSync(expectedPngPath)
    })
    thenStepSync('PNG のシグネチャ・寸法・大きさ・埋め込みが仕様どおりに読み取れる', () => {
      expect(png.subarray(0, 8).toString('hex')).toBe(PNG_SIGNATURE_HEX)

      // 寸法が 0 の PNG は「ヘッダだけ正しい空画像」で、viewer が図を描かずに撮った状態を素通しする。
      const { width, height } = readPngSize(png)
      expect(width).toBeGreaterThan(0)
      expect(height).toBeGreaterThan(0)

      // 描画内容が載っていることの proxy。単色の空キャンバスは圧縮後 1 KB に満たない。
      // ピクセル解凍まではしない（判定したいのは処理の生存であって描画の見た目ではない）。
      expect(png.byteLength).toBeGreaterThan(2000)

      // capturePng は撮った PNG に XML を tEXt チャンク keyword `mxfile` で埋め込む。その有無で、
      // 素の png ではなく draw.io の XML 埋め込み PNG になっていることまで固定する。
      expect(png.includes(Buffer.from('tEXtmxfile\0'))).toBe(true)
    })

    thenStepSync('所要時間が上限に収まる', () => {
      expect(elapsedMs).toBeLessThan(DURATION_CEILING_MS)
    })
  }, DURATION_CEILING_MS + 30_000)
})
/* eslint-enable security/detect-non-literal-fs-filename */
