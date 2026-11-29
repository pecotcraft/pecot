// evidence_create の integration test。
// 実 PNG / JPEG をテスト内で組み立て、executeEvidenceCreate を実 fs で回す。
// 生成 xlsx は yauzl + xmldom の XPath で観測する (contracts/evidence-cli.md §3)。
//
// XPath は prefix 必須。sheet1.xml / workbook.xml は既定名前空間つき文書なので
// prefix なしの `//c` はヒットしない (probe/xpath-check.mjs で確認済み)。

/* eslint-disable security/detect-non-literal-fs-filename -- 一時ディレクトリ配下のテスト生成物のみを触る */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  errorData,
  executeEvidenceCreate,
  type EvidenceCreateDependencies,
} from '../../../src/commands/evidence-xlsx/create.js'
import { writeEvidenceWorkbook } from '../../../src/infra/evidence-xlsx/workbook-writer.js'
import { defaultLintText } from '../../../src/infra/text-lint.js'
import type { XmlDocument } from '../../../src/domain/_shared/ports.js'
import { buildJpeg, buildPng, buildTruncatedPng } from '../../_helpers/image-fixture.js'
import {
  inlineStringTexts,
  mediaPartsByRelationship,
  OOXML_NS,
  parsePart,
} from '../../_helpers/ooxml-parts.js'
import { readZipEntries } from '../../_helpers/zip-entries.js'
import { useTemporaryDirectory } from '../../_helpers/temporary-directory.js'
import { verifies } from '../../_helpers/verifies.js'
import { attachAtTestEnd } from '../../_helpers/attach.js'
import { explains } from '../../_helpers/explains.js'
import { step, stepSync } from '../../_helpers/step.js'

interface CapturedStream {
  readonly chunks: string[]
  write: (data: string) => boolean
}

function makeStream(): CapturedStream {
  const chunks: string[] = []
  return {
    chunks,
    write(data: string): boolean {
      chunks.push(data)
      return true
    },
  }
}

// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- write を持つ stub
function asStream(captured: CapturedStream): NodeJS.WritableStream {
  // eslint-disable-next-line no-restricted-syntax -- test 内 stub を NodeJS.WritableStream に narrowing
  return captured as unknown as NodeJS.WritableStream
}

const workDirectory = useTemporaryDirectory('pecotv-evidence-create-')
const stdout = makeStream()
const stderr = makeStream()

beforeEach(() => {
  stdout.chunks.length = 0
  stderr.chunks.length = 0
  attachAtTestEnd('stdout', () => stdout.chunks.join(''))
  attachAtTestEnd('stderr', () => stderr.chunks.join(''))
})

afterEach(() => {
  rmSync(workDirectory(), { recursive: true, force: true })
})

/**
実 fs を使う本番相当の deps (writeWorkbook / readFile は差し替えない)。
*/
function realDependencies(): EvidenceCreateDependencies {
  return {
    stdout: asStream(stdout),
    stderr: asStream(stderr),
    readFile: (filePath: string) => Promise.resolve(readFileSync(filePath, 'utf8')),
    lintText: defaultLintText,
    writeWorkbook: writeEvidenceWorkbook,
  }
}

function place(name: string, bytes: Readonly<Buffer>): string {
  const filePath = workDirectory(name)
  writeFileSync(filePath, bytes)
  return filePath
}

function writeSpec(spec: unknown): string {
  const specPath = workDirectory('spec.json')
  writeFileSync(specPath, JSON.stringify(spec), 'utf8')
  return specPath
}

// 最後の実行結果。成功は結果の data、失敗は errorData をそのまま保持する。
const last: { event: Record<string, unknown> } = { event: {} }

async function runCreate(specPath: string, out: string): Promise<void> {
  try {
    last.event = { ...await executeEvidenceCreate({ input: specPath, out }, realDependencies()) }
  }
  catch (error: unknown) {
    last.event = { ...errorData(error) }
  }
}

function readJsonEvent(): Record<string, unknown> {
  return last.event
}
describe('evidence_create — 正常系 (contracts §3 の観測点)', () => {
  it('画像 3 枚を渡すと、シート 1 枚・No.1 から No.3 の連番・画像 3 件・表示 px × 9525 の EMU・元画像と同じ media の xlsx を出す', async () => {
    await explains('`evidence create` コマンドが、画像から作成する xlsx のテストです。画像 3 枚を `--json` 付きで渡した場合に、シート 1 枚・`No.1` から `No.3` の連番・画像 3 件が出力され、埋め込まれた画像が元の内容と一致することを確認します。')
    const shots = [
      { bytes: buildPng(1920, 1080, [200, 40, 40]), name: '01-login.png', caption: 'ログイン画面を表示' },
      { bytes: buildPng(800, 600, [40, 80, 200]), name: '02-home.png', caption: 'ホーム画面へ遷移' },
      // caption 省略 → ファイル名 (拡張子除く) から補完される (FR-004)。
      { bytes: buildPng(400, 300, [40, 160, 80]), name: '03-logout.png', caption: undefined },
    ]
    const specPath = stepSync('ログイン・ホーム・ログアウトの画像 3 枚と spec を置く', () => {
      const items = shots.map(shot => (shot.caption === undefined
        ? { imagePath: place(shot.name, shot.bytes) }
        : { imagePath: place(shot.name, shot.bytes), caption: shot.caption }))
      return writeSpec({
        title: 'ログイン機能 動作確認エビデンス',
        createdDate: '2026-08-17',
        extraHeaders: [{ label: '作成者', value: 'K. Hayakawa' }],
        items,
      })
    })
    const out = workDirectory('evidence.xlsx')

    await step('画像 3 枚の spec からエビデンスの xlsx を作る', async () => {
      await runCreate(specPath, out)
    })

    stepSync('結果の event・出力先・画像数・注記数・除外を比べる', () => {
      const event = readJsonEvent()
      expect(event['event']).toBe('result')
      expect(event['outPath']).toBe(out)
      expect(path.isAbsolute(String(event['outPath']))).toBe(true)
      expect(event['items']).toBe(3)
      expect(event['annotations']).toBe(0)
      expect(event['skipped']).toStrictEqual([])
    })

    const entries = await step('作った xlsx の zip を読む', async () => await readZipEntries(out))

    stepSync('シートが Evidence の 1 枚だけか比べる', () => {
      const workbook = parsePart(entries, 'xl/workbook.xml')
      const sheets = workbook.selectNodes('//s:sheets/s:sheet', OOXML_NS)
      expect(sheets).toHaveLength(1)
      expect(sheets[0]?.getAttr('name')).toBe('Evidence')
    })

    stepSync('ヘッダーの文言と No. の連番を比べる', () => {
      // ヘッダー文言と No.<n> が inline string として現れる (欠番なし)
      const sheet = parsePart(entries, 'xl/worksheets/sheet1.xml')
      const texts = inlineStringTexts(sheet)
      expect(texts).toStrictEqual([
        'ログイン機能 動作確認エビデンス',
        '作成日',
        '2026-08-17',
        '作成者',
        'K. Hayakawa',
        'No.1 ログイン画面を表示',
        'No.2 ホーム画面へ遷移',
        'No.3 03-logout',
      ])
      // prefix なし XPath が名前空間付きの要素にヒットしないことも pin する。
      expect(sheet.selectNodes('//c')).toHaveLength(0)
    })

    stepSync('画像の数・注記図形の数・表示サイズの EMU を比べる', () => {
      // 画像 3 枚・注記図形 0・EMU は「表示 px × 9525」
      const drawing = parsePart(entries, 'xl/drawings/drawing1.xml')
      expect(drawing.selectNodes('//xdr:oneCellAnchor//xdr:pic', OOXML_NS)).toHaveLength(3)
      expect(drawing.selectNodes('//xdr:sp', OOXML_NS)).toHaveLength(0)
      const extents = drawing.selectNodes('//xdr:oneCellAnchor/xdr:ext', OOXML_NS)
        .map(node => [node.getAttr('cx'), node.getAttr('cy')])
      expect(extents).toStrictEqual([
        // 1920x1080 → 960x540
        ['9144000', '5143500'],
        ['7620000', '5715000'],
        ['3810000', '2857500'],
      ])
    })

    stepSync('埋め込まれた media が入力の画像と一致するか比べる', () => {
      // media は rels から解決した格納名で、入力と byte 一致する (FR-005: 無加工)
      const drawing = parsePart(entries, 'xl/drawings/drawing1.xml')
      const mediaParts = mediaPartsByRelationship(entries)
      const embeds = drawing.selectNodes('//a:blip', OOXML_NS).map(node => node.getAttr('r:embed') ?? '')
      expect(embeds).toStrictEqual(['rId1', 'rId2', 'rId3'])
      const embedded = embeds.map(embed => entries.get(mediaParts.get(embed) ?? ''))
      expect(embedded).toStrictEqual(shots.map(shot => shot.bytes))
    })
  })

  it('拡張子が png の JPEG ファイルを渡すと、image1.jpeg として格納し、関係定義もそのファイルを指す', async () => {
    await explains('拡張子と実際の形式が異なる画像を渡した場合の、`evidence create` のテストです。拡張子が `.png` の JPEG を渡した場合に、xlsx の中へ `xl/media/image1.jpeg` として格納され、中身が元の画像と一致することを確認します。')
    const jpeg = buildJpeg(640, 480)
    const specPath = stepSync('拡張子が png の JPEG を置いて spec を書く', () => writeSpec({
      title: 'T',
      createdDate: '2026-08-17',
      items: [{ imagePath: place('fake.png', jpeg) }],
    }))
    const out = workDirectory('evidence.xlsx')

    await step('拡張子が png の JPEG からエビデンスの xlsx を作る', async () => {
      await runCreate(specPath, out)
    })

    const entries = await step('作った xlsx の zip を読む', async () => await readZipEntries(out))
    stepSync('media の格納名と中身が JPEG のままか比べる', () => {
      const mediaParts = mediaPartsByRelationship(entries)
      expect(mediaParts.values().toArray()).toStrictEqual(['xl/media/image1.jpeg'])
      expect(entries.get('xl/media/image1.jpeg')?.equals(jpeg)).toBe(true)
    })
  })
})

describe('evidence_create — 混在入力 (FR-006)', () => {
  it('skipped 3 語彙 + 有効 item の再採番で成功する', async () => {
    await explains('`evidence create` コマンドの読み込めない画像のテストです。存在しない画像・画像ではないファイル・途中で切れた画像を含む場合に、`skipped` へ理由を出力し、有効な画像だけを番号を振り直して xlsx に出力することを確認します。')
    const directoryPath = workDirectory('shots')
    const missing = workDirectory('missing.png')
    const fixture = stepSync('不在・偽・途中で切れた・有効の 4 件の画像を並べた spec を置く', () => {
      mkdirSync(directoryPath)
      const fake = place('note.png', Buffer.from('これは画像ではありません', 'utf8'))
      const truncated = place('cut.png', buildTruncatedPng())
      const valid = place('valid.png', buildPng(1000, 333))
      const specPath = writeSpec({
        title: '混在入力',
        createdDate: '2026-08-17',
        items: [
          { imagePath: missing, caption: '不在' },
          { imagePath: valid, caption: '有効な 1 枚' },
          { imagePath: fake, caption: '偽 png' },
          { imagePath: truncated, caption: '切り詰め png' },
        ],
      })
      return { specPath, fake, truncated }
    })
    const out = workDirectory('evidence.xlsx')

    await step('混在した画像の spec からエビデンスの xlsx を作る', async () => {
      await runCreate(fixture.specPath, out)
    })

    stepSync('有効な画像の数と skipped の理由を比べる', () => {
      const event = readJsonEvent()
      expect(event['items']).toBe(1)
      expect(event['skipped']).toStrictEqual([
        { path: missing, reason: 'not-found' },
        { path: fixture.fake, reason: 'unsupported-format' },
        { path: fixture.truncated, reason: 'unreadable' },
      ])
    })

    const entries = await step('作った xlsx の zip を読む', async () => await readZipEntries(out))
    stepSync('有効な 1 枚だけが No.1 の見出しと画像で残るか比べる', () => {
      const sheet = parsePart(entries, 'xl/worksheets/sheet1.xml')
      const texts = inlineStringTexts(sheet)
      expect(texts).toContain('No.1 有効な 1 枚')
      expect(texts.filter(text => text.startsWith('No.'))).toHaveLength(1)
      expect(parsePart(entries, 'xl/drawings/drawing1.xml')
        .selectNodes('//xdr:oneCellAnchor//xdr:pic', OOXML_NS)).toHaveLength(1)
    })
  })
})

/**
oneCellAnchor 1 件を「どのセルに何を載せたか」に絞った観測用の形。
kind は直下の子 (pic 単体か、注記を束ねた grpSp か)。
*/
interface AnchorSummary {
  readonly kind: string
  readonly cell: string
  readonly colOff: string
  readonly rowOff: string
  readonly extent: readonly [string, string]
}

function anchorSummaries(drawing: Readonly<XmlDocument>): readonly AnchorSummary[] {
  return drawing.selectNodes('//xdr:oneCellAnchor', OOXML_NS).map((anchor) => {
    const from = anchor.selectNodes('./xdr:from', OOXML_NS)[0]
    const extent = anchor.selectNodes('./xdr:ext', OOXML_NS)[0]
    const group = anchor.selectNodes('./xdr:grpSp', OOXML_NS)[0]
    return {
      kind: group === undefined ? 'pic' : 'grpSp',
      cell: [
        from?.selectNodes('./xdr:col', OOXML_NS)[0]?.text() ?? '',
        from?.selectNodes('./xdr:row', OOXML_NS)[0]?.text() ?? '',
      ].join(','),
      colOff: from?.selectNodes('./xdr:colOff', OOXML_NS)[0]?.text() ?? '',
      rowOff: from?.selectNodes('./xdr:rowOff', OOXML_NS)[0]?.text() ?? '',
      extent: [extent?.getAttr('cx') ?? '', extent?.getAttr('cy') ?? ''],
    }
  })
}

describe('evidence_create — 注記の描画 (FR-010 / SC-006)', () => {
  it('注記ありの画像・注記なしの画像・除外された画像が混在すると、注記図形を注記ありの画像のアンカーにだけ付ける', async () => {
    await explains('画像に付ける注記図形のテストです。注記ありの画像・注記なしの画像・除外された画像が混在した場合に、注記図形が注記ありの画像のアンカーにだけ付き、図形の位置・大きさ・矢印の向き・文言が仕様どおりに出力されることを確認します。')
    const missing = workDirectory('missing.png')
    const specPath = stepSync('注記あり・注記なし・不在の画像を並べた spec を置く', () => {
      const annotated = place('01-login.png', buildPng(1920, 1080, [200, 40, 40]))
      const plain = place('02-home.png', buildPng(800, 600, [40, 80, 200]))
      return writeSpec({
        title: '注記付きエビデンス',
        createdDate: '2026-08-17',
        items: [
          {
            imagePath: annotated,
            caption: 'ログイン画面を表示',
            annotations: [
              {
                type: 'callout',
                text: `A&B <tag> "q"`,
                box: { x: 0.5, y: 0.6, w: 0.3, h: 0.1 },
                anchor: { x: 0.25, y: 0.5 },
              },
              { type: 'highlight', box: { x: 0.1, y: 0.2, w: 0.2, h: 0.15 } },
              { type: 'arrow', from: { x: 0.4, y: 0.6 }, to: { x: 0.25, y: 0.5 } },
            ],
          },
          // 受入シナリオ 3: 同じ spec に注記なしの画像が含まれても sp は増えない。
          { imagePath: plain, caption: 'ホーム画面へ遷移' },
          // FR-006 交差: 除外された画像の注記は、注記数と sp の両方から外れる。
          {
            imagePath: missing,
            caption: '不在',
            annotations: [{ type: 'highlight', box: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 } }],
          },
        ],
      })
    })
    const out = workDirectory('evidence.xlsx')

    await step('注記付きの spec からエビデンスの xlsx を作る', async () => {
      await runCreate(specPath, out)
    })

    stepSync('画像数・注記数・除外された画像を比べる', () => {
      const event = readJsonEvent()
      expect(event['items']).toBe(2)
      expect(event['annotations']).toBe(3)
      expect(event['skipped']).toStrictEqual([{ path: missing, reason: 'not-found' }])
    })

    const entries = await step('作った xlsx の zip を読む', async () => await readZipEntries(out))
    const drawing = stepSync('drawing の XML を読む', () => parsePart(entries, 'xl/drawings/drawing1.xml'))

    stepSync('注記図形の数が結果の注記数と一致するか比べる', () => {
      // 出力された sp の実数が --json の annotations と一致する。
      expect(drawing.selectNodes('//xdr:sp', OOXML_NS)).toHaveLength(3)
    })

    stepSync('注記付きの画像だけがグループのアンカーに載るか比べる', () => {
      // 注記付きの画像は、画像と注記を grpSp にまとめて 1 つのアンカーに置く。
      // アンカーのオフセットは 0。注記の位置は、グループ内の a:off (画像左上が原点) で表す。
      // 1920x1080 → 960x540 なので相対座標には 0.5 倍が伝播する。
      expect(anchorSummaries(drawing)).toStrictEqual([
        { kind: 'grpSp', cell: '1,6', colOff: '0', rowOff: '0', extent: ['9144000', '5143500'] },
        // 注記なしの画像は pic だけを置く。
        { kind: 'pic', cell: '1,37', colOff: '0', rowOff: '0', extent: ['7620000', '5715000'] },
      ])
    })

    stepSync('吹き出し・枠・矢印の種類と位置と大きさを比べる', () => {
      const shapes = drawing.selectNodes('//xdr:grpSp/xdr:sp', OOXML_NS).map((shape) => {
        const xfrm = shape.selectNodes('./xdr:spPr/a:xfrm', OOXML_NS)[0]
        const off = xfrm?.selectNodes('./a:off', OOXML_NS)[0]
        const extension = xfrm?.selectNodes('./a:ext', OOXML_NS)[0]
        return {
          kind: shape.selectNodes('./xdr:spPr/a:prstGeom', OOXML_NS)[0]?.getAttr('prst'),
          off: [off?.getAttr('x'), off?.getAttr('y')],
          ext: [extension?.getAttr('cx'), extension?.getAttr('cy')],
        }
      })
      expect(shapes).toStrictEqual([
        { kind: 'wedgeRectCallout', off: ['4572000', '3086100'], ext: ['2743200', '514350'] },
        { kind: 'rect', off: ['914400', '1028700'], ext: ['1828800', '771525'] },
        { kind: 'line', off: ['2286000', '2571750'], ext: ['1371600', '514350'] },
      ])
    })

    stepSync('矢印の向きを示す flip を比べる', () => {
      // 矢印の向きは flip で表す (左上向きなので両方立つ)。
      const arrow = drawing.selectNodes('//xdr:sp[.//a:prstGeom/@prst="line"]//a:xfrm', OOXML_NS)[0]
      expect([arrow?.getAttr('flipH'), arrow?.getAttr('flipV')]).toStrictEqual(['1', '1'])
    })

    stepSync('吹き出しの文言がエスケープ前の文字列で読めるか比べる', () => {
      // callout の文言は 5 文字エスケープを通っても元の文字列として読み出せる (SC-006)。
      expect(drawing.selectNodes('//xdr:sp//a:t', OOXML_NS).map(node => node.text()))
        .toStrictEqual([`A&B <tag> "q"`])
    })

    stepSync('図形の id が重ならないか比べる', () => {
      // shape id はグループ・画像・注記を通して一意。
      const ids = drawing.selectNodes('//xdr:cNvPr', OOXML_NS).map(node => node.getAttr('id') ?? '')
      expect(ids).toHaveLength(6)
      expect(new Set(ids).size).toBe(6)
    })
  })
})

describe('evidence_create — US3 ヘッダー・キャプション・並び順の指定', () => {
  it('items の指定順が通し番号になり、caption の明示と省略が混在しても崩れない', async (context) => {
    await verifies(context, 'PV-EVIDENCE-CREATE-01')
    // 受入シナリオ 1–3 / SC-002: ファイル名の自然順 (01 → 02 → 03) ではなく spec の
    // 宣言順 (03 → 01 → 02) が No. と縦並び順になる。extraHeaders は 2 件を宣言順で出す。
    //
    // caption は 2 件目だけファイル名の stem と異なる文言を明示する。全件省略にすると
    // 「明示された caption を無視して常に stem を使う」実装も通ってしまい、明示と補完
    // (FR-004) の判別ができない。
    await explains('画像の並び順と見出しのテストです。`items` を宣言した順に `No.` の通し番号と画像が並び、`caption` を省略した画像にはファイル名が、明示した画像にはその文言が使われることを確認します。')
    const shots = [
      { name: '03-logout.png', bytes: buildPng(1920, 1080, [200, 40, 40]), caption: undefined },
      { name: '01-login.png', bytes: buildPng(800, 600, [40, 80, 200]), caption: 'ログイン画面を表示' },
      { name: '02-submit.png', bytes: buildPng(400, 300, [40, 160, 80]), caption: undefined },
    ]
    const specPath = stepSync('03・01・02 の順に画像を宣言した spec を置く', () => writeSpec({
      title: 'ログイン機能 動作確認エビデンス',
      createdDate: '2026-08-17',
      extraHeaders: [
        { label: '作成者', value: 'K. Hayakawa' },
        { label: '環境', value: 'staging' },
      ],
      items: shots.map(shot => (shot.caption === undefined
        ? { imagePath: place(shot.name, shot.bytes) }
        : { imagePath: place(shot.name, shot.bytes), caption: shot.caption })),
    }))
    const out = workDirectory('evidence.xlsx')

    await step('宣言順の spec からエビデンスの xlsx を作る', async () => {
      await runCreate(specPath, out)
    })

    stepSync('画像数が 3 件か比べる', () => {
      expect(readJsonEvent()['items']).toBe(3)
    })

    const entries = await step('作った xlsx の zip を読む', async () => await readZipEntries(out))

    stepSync('見出しと No. が宣言順に並ぶか比べる', () => {
      const sheet = parsePart(entries, 'xl/worksheets/sheet1.xml')
      expect(inlineStringTexts(sheet)).toStrictEqual([
        'ログイン機能 動作確認エビデンス',
        '作成日',
        '2026-08-17',
        '作成者',
        'K. Hayakawa',
        '環境',
        'staging',
        // 1 件目・3 件目は省略したのでファイル名の stem、2 件目は明示した文言。
        'No.1 03-logout',
        'No.2 ログイン画面を表示',
        'No.3 02-submit',
      ])
    })

    stepSync('画像が宣言順に埋め込まれているか比べる', () => {
      // 画像も同じ順で並ぶ (rId 順 = 宣言順 = No. 順) ことを media の byte で確かめる。
      // 3 枚は寸法違いで byte が異なるため、取り違えれば一致しない。
      const drawing = parsePart(entries, 'xl/drawings/drawing1.xml')
      expect(drawing.selectNodes('//xdr:oneCellAnchor//xdr:pic', OOXML_NS)).toHaveLength(3)
      const mediaParts = mediaPartsByRelationship(entries)
      const embeds = drawing.selectNodes('//a:blip', OOXML_NS).map(node => node.getAttr('r:embed') ?? '')
      expect(embeds).toStrictEqual(['rId1', 'rId2', 'rId3'])
      expect(embeds.map(embed => entries.get(mediaParts.get(embed) ?? '')))
        .toStrictEqual(shots.map(shot => shot.bytes))
    })
  })

  it('extraHeaders 未指定ではヘッダーがタイトルと作成日だけになる', async () => {
    await explains('ヘッダーの出力のテストです。`extraHeaders` を指定しなかった場合に、ヘッダーがタイトルと作成日だけになり、追加の行が 1 行も出力されないことを確認します。')
    const specPath = stepSync('extraHeaders を持たない spec を置く', () => writeSpec({
      title: 'ヘッダー既定のエビデンス',
      createdDate: '2026-08-17',
      items: [{ imagePath: place('01-login.png', buildPng(400, 300)), caption: 'ログイン画面を表示' }],
    }))
    const out = workDirectory('evidence.xlsx')

    await step('extraHeaders の無い spec からエビデンスの xlsx を作る', async () => {
      await runCreate(specPath, out)
    })

    const entries = await step('作った xlsx の zip を読む', async () => await readZipEntries(out))
    stepSync('ヘッダーがタイトルと作成日だけか比べる', () => {
      const sheet = parsePart(entries, 'xl/worksheets/sheet1.xml')
      // 追加ヘッダー行が 1 行も無いことを全文一致で見る (部分一致だと余分な行を見逃す)。
      expect(inlineStringTexts(sheet)).toStrictEqual([
        'ヘッダー既定のエビデンス',
        '作成日',
        '2026-08-17',
        'No.1 ログイン画面を表示',
      ])
    })
  })
})

describe('evidence_create — 失敗系', () => {
  it('全滅入力は既存 --out を壊さない', async () => {
    await explains('`evidence create` コマンドの有効な画像がない場合のテストです。すべての画像が存在しない場合に、理由が `no-valid-images` のエラーのイベントを出力し、既存の出力先のファイルを変更しないことを確認します。')
    const out = workDirectory('evidence.xlsx')
    const existing = Buffer.from('前回の生成物', 'utf8')
    const specPath = stepSync('前回の出力ファイルと、画像がすべて不在の spec を置く', () => {
      writeFileSync(out, existing)
      return writeSpec({
        title: '全滅',
        createdDate: '2026-08-17',
        items: [
          { imagePath: workDirectory('missing1.png') },
          { imagePath: workDirectory('missing2.png') },
        ],
      })
    })

    await step('画像がすべて不在の spec で xlsx の作成を試す', async () => {
      await runCreate(specPath, out)
    })

    stepSync('no-valid-images のエラーのイベントを比べる', () => {
      const event = readJsonEvent()
      expect(event['event']).toBe('evidence.create.error')
      expect(event['reason']).toBe('no-valid-images')
    })
    stepSync('前回の出力ファイルが変わっていないか比べる', () => {
      expect(readFileSync(out).equals(existing)).toBe(true)
    })
  })

  it('検証エラーは detail に全件を列挙し xlsx を作らない', async () => {
    await explains('`evidence create` コマンドの入力の検証のテストです。注釈の位置や向きが不正な場合に、エラーのイベントの `detail` へ違反をすべて含め、xlsx を作成しないことを確認します。')
    const specPath = stepSync('はみ出す吹き出しと同じ点の矢印を持つ spec を置く', () => writeSpec({
      title: '検証エラー',
      createdDate: '2026-08-17',
      items: [{
        imagePath: place('01.png', buildPng(100, 100)),
        annotations: [
          { type: 'callout', text: 'はみ出し', box: { x: 0.9, y: 0.1, w: 0.3, h: 0.1 }, anchor: { x: 0.5, y: 0.5 } },
          { type: 'arrow', from: { x: 0.2, y: 0.2 }, to: { x: 0.2, y: 0.2 } },
        ],
      }],
    }))
    const out = workDirectory('evidence.xlsx')

    await step('不正な注釈の spec で xlsx の作成を試す', async () => {
      await runCreate(specPath, out)
    })

    stepSync('detail に 2 件の違反が並び、xlsx が無いか比べる', () => {
      const written = String(readJsonEvent()['detail'])
      expect(written).toContain('items[0].annotations[0].box.w: x + w exceeds 1')
      expect(written).toContain('items[0].annotations[1]: arrow from and to must not be the same point')
      expect(existsSync(out)).toBe(false)
    })
  })
})
