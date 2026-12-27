// 有効画像 (原寸判明済み) の列とヘッダー情報から、シート上の配置を決める純関数。
// 統一フォーマットは単一の既定のみで、利用者からは設定できない。
//
// 入力は「skip 判定を通した有効 item だけ」。除外された item を含めないので、
// 通し番号 (No.<n>) は配列順そのままで欠番が出ない。
//
// シートに出るセル・行高・行順はすべてここで確定させ、ooxml 側は rows をそのまま
// 書き下すだけにする。ooxml 側で行をまとめ直すと、セルの取りこぼしと行順のずれが
// 2 か所に分かれて入り込む。
//
// 座標の基数は 2 系統が混在するため、型コメントで固定する。
//   - SheetCell.row / column は 1-based (sheet1.xml の `row/@r` と A1 参照に直結)。
//   - ImageAnchor.row / column は 0-based (drawing1.xml の `xdr:from/xdr:row` に直結)。
// キャプションを 1-based の n 行に書くと、その直下の行は 0-based で n になる。
// この関係が oneCellAnchor の位置を決めるので、両者をずらして持つ。

import type {
  Annotation,
  CalloutAnnotation,
  HeaderField,
  HighlightAnnotation,
  NormalizedEvidenceItem,
  Point,
  Rect,
} from './spec-schema.js'

/**
本文のシート名。
*/
export const SHEET_NAME = 'Evidence'
/**
SQL や操作のコマンドを載せるシート名。
*/
export const COMMAND_SHEET_NAME = '実行コマンド'
/**
画像の最大表示幅 (px)。超える画像は縦横比維持で縮小し、以下は原寸。
*/
export const DISPLAY_WIDTH_PX = 960
/**
左余白列数。テキスト・画像はこの列数を空けた次の列 (B 列) を起点にする。
*/
export const MARGIN_LEFT_COL = 1
/**
標準行高 (px)。画像が占有する行数の算出に使う。
*/
export const ROW_HEIGHT_PX = 20
/**
既定行高 (pt)。ROW_HEIGHT_PX=20 (96 DPI) が 15 pt に対応する。占有行数の計算と
実際の表示を一致させるため、この 2 値は必ず一緒に変える。
*/
export const DEFAULT_ROW_HEIGHT_POINTS = 15
/**
タイトル帯の行高 (pt)。16 pt の文字が上下に詰まらない高さ。
*/
const TITLE_ROW_HEIGHT_POINTS = 24
/**
ヘッダー表・キャプション帯の行高 (pt)。11 pt の日本語が既定行高に収まらないため上げる。
*/
const BAND_ROW_HEIGHT_POINTS = 18
/**
エビデンス項目間の空行数。ヘッダーと最初の項目の間にも同数入れる。
*/
export const ITEM_GAP_ROWS = 2
/**
キャプション行と画像の間に挟む空行数。11pt 太字の日本語キャプションは既定行高
(ROW_HEIGHT_PX) に収まらず行の下へはみ出して描画されるため、直下に画像を置くと
文字の下半分が覆われる (LibreOffice 計測)。行高を上げてもセル下端揃えのため
重なりが残るので、空行で確実に離す。
*/
export const CAPTION_GAP_ROWS = 1
/**
1 px あたりの EMU。96 DPI 前提 (914400 EMU/inch ÷ 96)。
*/
export const EMU_PER_PIXEL = 9525
/**
注記図形の最小辺 (px)。純水平・純垂直の矢印と極小の強調枠は、丸めると幅か高さが 0 になり描画されない。
*/
const MIN_SHAPE_SIZE_PX = 1
/**
画像の右端から吹き出しの枠の左端までの間隔 (px)。矢印を引く余白になる。
*/
export const CALLOUT_GAP_PX = 40
/**
吹き出しの枠の幅 (px)。文言はこの幅で折り返す。
*/
export const CALLOUT_WIDTH_PX = 240
/**
縦に並ぶ吹き出しの枠どうしの間隔 (px)。
*/
export const CALLOUT_SPACING_PX = 8
/**
枠の左右と上下の内側の余白 (px)。ooxml 側の bodyPr の lIns・rIns・tIns・bIns と同じ値にする。
*/
export const CALLOUT_INSET_X_PX = 10
export const CALLOUT_INSET_Y_PX = 5
/**
11pt の文言の 1 行の高さ (px)。行送りを文字の高さ 14.7px の 1.2 倍として切り上げる。
*/
export const CALLOUT_LINE_HEIGHT_PX = 18
/**
11pt / 96dpi の 1 文字の幅 (px)。全角と半角で分ける。
*/
const FULL_WIDTH_CHAR_PX = 14.7
const HALF_WIDTH_CHAR_PX = 7.3
/**
空白を除く半角の ASCII の並び (1 語) か、ほかの 1 文字。
*/
// eslint-disable-next-line security/detect-unsafe-regex -- 2 つの選択肢は重ならず、backtracking しない
const HALF_WIDTH_WORD_OR_CHARACTER = /[\u{21}-\u{7E}]+|[\s\S]/gu

/**
ラベル・タイトル・キャプション・画像を置く列 (1-based)。MARGIN_LEFT_COL の次の列 = B。
*/
export const LABEL_COLUMN = MARGIN_LEFT_COL + 1
/**
ヘッダーの値を置く列 (1-based) = C。
*/
export const VALUE_COLUMN = LABEL_COLUMN + 1
/**
ラベル列の表示幅 (px)。ヘッダー表のラベルが折り返さずに収まる幅。
*/
export const LABEL_COLUMN_WIDTH_PX = 140
/**
値列の表示幅 (px)。2 列の和を DISPLAY_WIDTH_PX に合わせ、帯の右端を画像の最大右端に
揃える (画像は帯の左端 = ラベル列の左端からアンカーされる)。

ただし列幅は px ではなく文字数単位でしか宣言できない。
px への換算はアプリが「標準スタイルのフォントの数字 1 文字ぶんの幅」で行う (ooxml.ts の FONT_DIGIT_WIDTH_PX)。
この幅が 7px でない環境では、帯の実幅が画像とずれる。
Yu Gothic の無い LibreOffice では代替フォントが当たる。その場合の帯幅は、画像幅の 1.33 倍で出る (150dpi ラスタでの計測)。
列幅の指定手段が文字数単位しかない以上、この依存はレンダラ間で消せない。
Excel 実機 + 実 Yu Gothic での比率は、目視でしか確かめられない。
*/
export const VALUE_COLUMN_WIDTH_PX = DISPLAY_WIDTH_PX - LABEL_COLUMN_WIDTH_PX
/**
「実行コマンド」シートの、項目へ戻るリンクの列 (A) と、見出しと SQL の列 (B)。どちらも 1-based。
*/
export const COMMAND_LINK_COLUMN = 1
export const COMMAND_LINK_COLUMN_WIDTH_PX = 100
export const COMMAND_TEXT_COLUMN = 2
const COMMAND_LINK_TEXT = COMMAND_SHEET_NAME
export const BACK_LINK_TEXT = '項目へ戻る'
const LOG_LINK_PREFIX = 'ログ: '
/**
「実行コマンド」シートで、項目と項目の間に挟む空白行の数。
*/
const COMMAND_GAP_ROWS = 1
const LINE_BREAK = /\r\n|\r|\n/
// スレッドから写した SQL の末尾の改行で、項目の間の空白行が増えないようにする。
const TRAILING_LINE_BREAKS = /[\r\n]+$/

/**
作成日ヘッダーのラベル文言。ヘッダー必須項目なので spec からは受け取らない。
*/
const CREATED_DATE_LABEL = '作成日'

/**
帯 1 本を作る左右セルの書式。
*/
interface BandStyles {
  readonly left: CellStyle
  readonly right: CellStyle
}

const TITLE_BAND: BandStyles = { left: 'titleBandLeft', right: 'titleBandRight' }
const CAPTION_BAND: BandStyles = { left: 'captionBandLeft', right: 'captionBandRight' }

/**
セルに与える書式。ooxml 側で styles.xml の cellXfs index に写す。
並び順は cellXfs 上の契約なので、消費側の ooxml.ts が CELL_STYLE_ORDER として持つ。

帯 (タイトル・キャプション) は 2 セルで 1 本に見せるため、帯の内側に面する辺の
罫線を落とした左右 2 種を持つ。左右を 1 種にまとめると帯の中央に縦罫線が残る。
*/
export type CellStyle
  = 'titleBandLeft'
    | 'titleBandRight'
    | 'label'
    | 'value'
    | 'captionBandLeft'
    | 'captionBandRight'
    | 'link'
    | 'commandLink'
    | 'commandHeading'
    | 'command'
    | 'logHeading'
    | 'logLineNumber'
    | 'logValue'

/**
シート上のセル 1 件。row / column はいずれも 1-based。
*/
export interface SheetCell {
  readonly row: number
  readonly column: number
  /**
  セルの値。undefined は値を持たないセルで、ooxml 側が値なしの空要素として書く
  (帯を値列まで伸ばす装飾専用セルと、値が空のヘッダー行の値セルがこれになる)。
  空文字の値を持たせると「隣が空でない」扱いになり、ラベル列の長い文言が列幅で
  切られて右へはみ出さなくなる。
  */
  readonly text: string | undefined
  readonly style: CellStyle
}

/**
シート上の 1 行。cells は列の昇順、rows 自体は行の昇順で並ぶ。
*/
export interface SheetRow {
  readonly row: number
  /**
  行高 (pt)。全行で明示し、フォントによる既定行高の自動拡張を止める。
  */
  readonly heightPoints: number
  readonly cells: readonly SheetCell[]
}

/**
oneCellAnchor 1 件ぶんの開始位置と実寸。
*/
export interface ImageAnchor {
  /**
  `xdr:from/xdr:col` にそのまま入れる 0-based 列番号。
  */
  readonly column: number
  /**
  `xdr:from/xdr:row` にそのまま入れる 0-based 行番号。
  */
  readonly row: number
  /**
  縮小適用後の表示幅 (px、整数)。
  */
  readonly displayWidthPx: number
  /**
  縮小適用後の表示高 (px、整数)。
  */
  readonly displayHeightPx: number
  /**
  `xdr:ext/@cx`。表示 px を整数化した後に EMU 換算した値 (追加丸めなし)。
  */
  readonly widthEmu: number
  /**
  `xdr:ext/@cy`。
  */
  readonly heightEmu: number
}

/**
注記図形 1 件の共通部分。オフセットはグループ内の座標 (画像左上が原点) の EMU で、
`a:off` にそのまま入る。
*/
interface AnnotationShapeBase {
  readonly offsetXEmu: number
  readonly offsetYEmu: number
  /**
  図形実寸 EMU (`xdr:ext` と `a:ext` の双方に入る)。
  */
  readonly widthEmu: number
  readonly heightEmu: number
}

/**
吹き出しの枠。画像の右の余白に置き、anchor から決まる矢印の先への矢印は別の ArrowShape で描く。
*/
export interface CalloutShape extends AnnotationShapeBase {
  readonly kind: 'callout'
  readonly text: string
}

/**
強調枠。
*/
export interface HighlightShape extends AnnotationShapeBase {
  readonly kind: 'highlight'
}

/**
矢印。`prst="line"` + 矢尻を from→to のバウンディングボックスに置き、向きを flip で表す。
rot を使うと、LibreOffice の計測で 8 方位中 4 方位の向きが成立しない。
*/
export interface ArrowShape extends AnnotationShapeBase {
  readonly kind: 'arrow'
  readonly flipH: boolean
  readonly flipV: boolean
}

export type AnnotationShape = CalloutShape | HighlightShape | ArrowShape

/**
エビデンス項目 1 件の配置結果。キャプション帯は rows 側に入る。
*/
export interface ImagePlacement {
  /**
  通し番号 (1 始まり)。有効 item に対する連番なので欠番が出ない。
  */
  readonly index: number
  readonly anchor: ImageAnchor
  /**
  画像と注記をまとめた描画の全体の幅と高さ (EMU)。吹き出しがあれば右の余白と、画像より下に並んだ枠を含む。
  */
  readonly drawingWidthEmu: number
  readonly drawingHeightEmu: number
  /**
  注記図形。spec の annotations の順で、吹き出しは枠と矢印の 2 つの図形になる。
  */
  readonly annotationShapes: readonly AnnotationShape[]
  /**
  描画の全体の高さから算出した占有行数。次項目の開始行の決定に使う。
  */
  readonly occupiedRows: number
}

/**
原寸が判明した有効画像 1 件。
*/
export interface EvidenceImageSource {
  readonly item: NormalizedEvidenceItem
  /**
  原寸幅 (px)。
  */
  readonly width: number
  /**
  原寸高 (px)。
  */
  readonly height: number
  readonly logs?: readonly LogReference[]
}

/**
項目に記載するログ 1 件と、その内容を記載する先頭のシート。
*/
export interface LogReference {
  readonly fileName: string
  readonly sheetName: string
}

/**
セル (row / column は 1-based) から、別のシートのセルへ移動するリンク。
*/
export interface SheetHyperlink {
  readonly row: number
  readonly column: number
  readonly targetSheet: string
  readonly targetRow: number
  readonly targetColumn: number
}

/**
「実行コマンド」シート。SQL を記述した項目が 1 件も無ければ作らない。
*/
export interface CommandSheet {
  readonly name: string
  readonly rows: readonly SheetRow[]
  readonly hyperlinks: readonly SheetHyperlink[]
  readonly lastRow: number
}

/**
ログのシートの先頭の行に記載する、項目の見出しと、項目へ戻るリンク。
*/
export interface LogSheetHeading {
  readonly text: string
  readonly backLink: SheetHyperlink
}

export interface EvidenceLayoutInput {
  readonly title: string
  readonly createdDate: string
  readonly extraHeaders: readonly HeaderField[]
  readonly images: readonly EvidenceImageSource[]
}

export interface EvidenceLayout {
  readonly sheetName: string
  /**
  シートに書く行 (行の昇順)。sheet1.xml の sheetData はこれだけから組む。
  */
  readonly rows: readonly SheetRow[]
  readonly placements: readonly ImagePlacement[]
  /**
  内容がある最終行 (1-based)。dimension ref の終端に使う。
  */
  readonly lastRow: number
  /**
  値列の表示幅 (px)。吹き出しがあれば、帯の右端が枠の右端とそろう幅まで広げる。
  */
  readonly valueColumnWidthPx: number
  /**
  本文のシートの、見出しの帯のすぐ下から「実行コマンド」シートとログのシートへのリンク。
  */
  readonly hyperlinks: readonly SheetHyperlink[]
  readonly commandSheet: CommandSheet | undefined
  /**
  キーは LogReference の sheetName。
  */
  readonly logHeadings: ReadonlyMap<string, LogSheetHeading>
}

/**
行割付を決める。行 1 = タイトル帯、行 2 = 作成日、行 3〜 = extraHeaders。
その後は ITEM_GAP_ROWS の空行を挟み、item ごとに
「キャプション帯 → 空行かリンクの行 → 画像 → 空行」を積む。

注記の相対座標は縮小後の表示 px を基準に写すので、画像を縮小しても注記は
同じ位置を指す。吹き出しの枠は画像の右の余白で縦に並べ、枠が画像より下に出れば占有行数を増やす。
*/
export function buildEvidenceLayout(input: Readonly<EvidenceLayoutInput>): EvidenceLayout {
  const rows: SheetRow[] = [
    bandRow(1, TITLE_ROW_HEIGHT_POINTS, input.title, TITLE_BAND),
    labeledRow(2, CREATED_DATE_LABEL, input.createdDate),
  ]
  let nextRow = 3
  for (const header of input.extraHeaders) {
    rows.push(labeledRow(nextRow, header.label, header.value))
    nextRow += 1
  }
  // ヘッダー最終行。item が 0 件でも dimension が縮退しないよう lastRow の初期値にする。
  let lastRow = nextRow - 1
  nextRow += ITEM_GAP_ROWS

  const placements: ImagePlacement[] = []
  const hyperlinks: SheetHyperlink[] = []
  const commandRows: SheetRow[] = []
  const commandHyperlinks: SheetHyperlink[] = []
  const logHeadings = new Map<string, LogSheetHeading>()
  let nextCommandRow = 1
  for (const [offset, image] of input.images.entries()) {
    const index = offset + 1
    const display = scaleToDisplay(image.width, image.height)
    const annotationShapes = toAnnotationShapes(image.item.annotations, display.width, display.height)
    const drawing = drawingSize(annotationShapes, display.width, display.height)
    const occupiedRows = Math.ceil(drawing.height / ROW_HEIGHT_PX)
    const captionRow = nextRow
    const heading = `No.${index.toString()} ${image.item.caption}`
    const caption = bandRow(captionRow, BAND_ROW_HEIGHT_POINTS, heading, CAPTION_BAND)
    const { command } = image.item
    const logs = image.logs ?? []
    // 見出しの帯と画像の間の行に置く。帯の中に置くと、長い見出しが値列へはみ出せずに切れる。
    const linkRow = captionRow + 1
    const gapRows = Math.max(CAPTION_GAP_ROWS, logs.length)
    rows.push(caption, ...linkRows(linkRow, command !== undefined, logs))
    for (const [logOffset, log] of logs.entries()) {
      hyperlinks.push({ row: linkRow + logOffset, column: VALUE_COLUMN, targetSheet: log.sheetName, targetRow: 1, targetColumn: COMMAND_TEXT_COLUMN })
      logHeadings.set(log.sheetName, {
        text: heading,
        backLink: { row: 1, column: COMMAND_LINK_COLUMN, targetSheet: SHEET_NAME, targetRow: captionRow, targetColumn: LABEL_COLUMN },
      })
    }
    if (command !== undefined) {
      const headingRow = nextCommandRow
      hyperlinks.push({ row: linkRow, column: LABEL_COLUMN, targetSheet: COMMAND_SHEET_NAME, targetRow: headingRow, targetColumn: COMMAND_TEXT_COLUMN })
      commandHyperlinks.push({ row: headingRow, column: COMMAND_LINK_COLUMN, targetSheet: SHEET_NAME, targetRow: captionRow, targetColumn: LABEL_COLUMN })
      commandRows.push({
        row: headingRow,
        heightPoints: DEFAULT_ROW_HEIGHT_POINTS,
        cells: [
          { row: headingRow, column: COMMAND_LINK_COLUMN, text: BACK_LINK_TEXT, style: 'commandLink' },
          { row: headingRow, column: COMMAND_TEXT_COLUMN, text: heading, style: 'commandHeading' },
        ],
      })
      const lines = command.replace(TRAILING_LINE_BREAKS, '').split(LINE_BREAK)
      for (const [lineOffset, line] of lines.entries()) {
        const row = headingRow + 1 + lineOffset
        commandRows.push({
          row,
          heightPoints: DEFAULT_ROW_HEIGHT_POINTS,
          cells: line === '' ? [] : [{ row, column: COMMAND_TEXT_COLUMN, text: line, style: 'command' }],
        })
      }
      nextCommandRow = headingRow + 1 + lines.length + COMMAND_GAP_ROWS
    }
    placements.push({
      index,
      anchor: {
        column: MARGIN_LEFT_COL,
        // 1-based の captionRow の直下は 0-based で captionRow になる。
        row: captionRow + gapRows,
        displayWidthPx: display.width,
        displayHeightPx: display.height,
        widthEmu: display.width * EMU_PER_PIXEL,
        heightEmu: display.height * EMU_PER_PIXEL,
      },
      drawingWidthEmu: drawing.width * EMU_PER_PIXEL,
      drawingHeightEmu: drawing.height * EMU_PER_PIXEL,
      annotationShapes,
      occupiedRows,
    })
    // 画像は 1-based で captionRow + gapRows + 1 行目から occupiedRows 行を占める。
    lastRow = captionRow + gapRows + occupiedRows
    nextRow = lastRow + 1 + ITEM_GAP_ROWS
  }

  const contentWidthPx = Math.max(
    DISPLAY_WIDTH_PX,
    ...placements.map(placement => Math.ceil(placement.drawingWidthEmu / EMU_PER_PIXEL)),
  )
  return {
    sheetName: SHEET_NAME,
    rows,
    placements,
    lastRow,
    valueColumnWidthPx: contentWidthPx - LABEL_COLUMN_WIDTH_PX,
    hyperlinks,
    commandSheet: commandRows.length === 0
      ? undefined
      : { name: COMMAND_SHEET_NAME, rows: commandRows, hyperlinks: commandHyperlinks, lastRow: nextCommandRow - 1 - COMMAND_GAP_ROWS },
    logHeadings,
  }
}

function linkCell(row: number, column: number, text: string): SheetCell {
  return { row, column, text, style: 'link' }
}

/**
左の列に「実行コマンド」、その右の列にログのリンクを 1 行に 1 つずつ置く。
*/
function linkRows(firstRow: number, hasCommand: boolean, logs: readonly LogReference[]): readonly SheetRow[] {
  const count = Math.max(hasCommand ? 1 : 0, logs.length)
  return Array.from({ length: count }, (_value, offset): SheetRow => {
    const row = firstRow + offset
    const log = logs.at(offset)
    return {
      row,
      heightPoints: DEFAULT_ROW_HEIGHT_POINTS,
      cells: [
        ...(hasCommand && offset === 0 ? [linkCell(row, LABEL_COLUMN, COMMAND_LINK_TEXT)] : []),
        ...(log === undefined ? [] : [linkCell(row, VALUE_COLUMN, `${LOG_LINK_PREFIX}${log.fileName}`)]),
      ],
    }
  })
}

/**
ラベル列に文言を置き、値列は装飾専用セルで埋める帯 1 行。2 セルに同じ塗りを与えて
2 列ぶん (= 描画の最大の幅) の帯にする。罫線だけは左右で別書式にして帯の
内側の辺を落とす (同じ書式にすると B/C 境界に縦線が残る)。mergeCells は使わない —
merge しても各セルへの塗りは要るので、得るものがない。
*/
function bandRow(
  row: number,
  heightPoints: number,
  text: string,
  band: Readonly<BandStyles>,
): SheetRow {
  return {
    row,
    heightPoints,
    cells: [
      { row, column: LABEL_COLUMN, text, style: band.left },
      { row, column: VALUE_COLUMN, text: undefined, style: band.right },
    ],
  }
}

/**
ラベル列 + 値列の表 1 行。
値が空のときは値なしセルにして、ラベルが列幅 (LABEL_COLUMN_WIDTH_PX) を超えても値列へはみ出して読めるようにする。
空文字を入れると「隣が空でない」扱いになるため、はみ出さず、折り返されず、そのまま切れる。

ラベルと値の両方が入っていて、かつラベルが列幅を超える場合は切れる。
行高を全行で明示している (行割付の前提) ので、折り返し (wrapText) は行高を自前で見積もることになる。
そのため折り返しは取らず、既知の制約として許容する。
*/
function labeledRow(row: number, label: string, value: string): SheetRow {
  return {
    row,
    heightPoints: BAND_ROW_HEIGHT_POINTS,
    cells: [
      { row, column: LABEL_COLUMN, text: label, style: 'label' },
      { row, column: VALUE_COLUMN, text: value === '' ? undefined : value, style: 'value' },
    ],
  }
}

/**
DISPLAY_WIDTH_PX 以下へ縦横比維持で縮小した表示寸法 (px) を返す。拡大はしない。

丸めはここ 1 か所だけで行う。表示 px を Math.round で整数化してから EMU / 占有行数を
導出することで、`ext` と占有行数・キャプション行の関係が px 単位で一貫する。
*/
function scaleToDisplay(width: number, height: number): { readonly width: number, readonly height: number } {
  const scale = Math.min(1, DISPLAY_WIDTH_PX / width)
  return {
    width: Math.round(width * scale),
    height: Math.round(height * scale),
  }
}

/**
表示 px 基準の矩形 (整数 px)。EMU 換算前の中間形。
*/
interface PixelRect {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

/**
画像の上の注記 (highlight・arrow) は spec の順に写す。吹き出しは指し先の高さの順に右の余白へ並べ、
枠と、枠の左辺の中点から矢印の先 (arrowTarget) への矢印の 2 つの図形にする。
*/
function toAnnotationShapes(
  annotations: readonly Annotation[],
  displayWidthPx: number,
  displayHeightPx: number,
): readonly AnnotationShape[] {
  const calloutBoxes = placeCallouts(
    annotations.filter((annotation): annotation is CalloutAnnotation => annotation.type === 'callout'),
    displayWidthPx,
    displayHeightPx,
  )
  const highlightRects = annotations
    .filter((annotation): annotation is HighlightAnnotation => annotation.type === 'highlight')
    .map(annotation => toPixelRect(annotation.box, displayWidthPx, displayHeightPx))
  return annotations.flatMap((annotation): readonly AnnotationShape[] => {
    switch (annotation.type) {
      case 'callout': {
        const placed = calloutBoxes.get(annotation)
        if (placed === undefined) throw new Error('callout box is not placed')
        return [
          { kind: 'callout', text: annotation.text, ...toEmu(placed.box) },
          toArrowShape({ x: placed.box.left, y: placed.middleY }, arrowTarget(placed.anchor, highlightRects)),
        ]
      }
      case 'highlight': {
        return [{ kind: 'highlight', ...toEmu(toPixelRect(annotation.box, displayWidthPx, displayHeightPx)) }]
      }
      case 'arrow': {
        return [toArrowShape(toPixelPoint(annotation.from, displayWidthPx, displayHeightPx), toPixelPoint(annotation.to, displayWidthPx, displayHeightPx))]
      }
    }
  })
}

/**
anchor を含む強調枠のうち面積の最小のもの (同じなら spec の先のもの) の右辺の縦の中央。含む枠が無ければ anchor。
判定は描画と同じ整数 px の矩形で行い、辺の上は内側とする。
*/
function arrowTarget(anchor: PixelPoint, highlights: readonly PixelRect[]): PixelPoint {
  let target: PixelRect | undefined
  for (const rect of highlights) {
    const isInside = anchor.x >= rect.left && anchor.x <= rect.left + rect.width
      && anchor.y >= rect.top && anchor.y <= rect.top + rect.height
    if (isInside && (target === undefined || rect.width * rect.height < target.width * target.height)) target = rect
  }
  return target === undefined ? anchor : { x: target.left + target.width, y: Math.round(target.top + target.height / 2) }
}

interface PixelPoint {
  readonly x: number
  readonly y: number
}

interface PlacedCallout {
  readonly box: PixelRect
  readonly middleY: number
  readonly anchor: PixelPoint
}

/**
枠の縦の中心を指し先の高さに合わせ、上の枠と重なるときは、上の枠の下端から間隔を空けた位置まで下げる。
*/
function placeCallouts(
  callouts: readonly CalloutAnnotation[],
  displayWidthPx: number,
  displayHeightPx: number,
): ReadonlyMap<CalloutAnnotation, PlacedCallout> {
  const anchored = callouts.map(callout => ({ callout, anchor: toPixelPoint(callout.anchor, displayWidthPx, displayHeightPx) }))
    .toSorted((upper, lower) => upper.anchor.y - lower.anchor.y)
  const placed = new Map<CalloutAnnotation, PlacedCallout>()
  let nextTop = 0
  for (const { callout, anchor } of anchored) {
    const height = calloutHeightPx(callout.text)
    const top = Math.max(anchor.y - height / 2, nextTop)
    placed.set(callout, {
      box: { left: displayWidthPx + CALLOUT_GAP_PX, top, width: CALLOUT_WIDTH_PX, height },
      middleY: top + height / 2,
      anchor,
    })
    nextTop = top + height + CALLOUT_SPACING_PX
  }
  return placed
}

/**
枠の幅から左右の余白を除いた幅で文言を折り返したときの、枠の高さ (偶数の px)。偶数にして縦の中心を整数にする。
*/
function calloutHeightPx(text: string): number {
  return countWrappedLines(text, CALLOUT_WIDTH_PX - CALLOUT_INSET_X_PX * 2) * CALLOUT_LINE_HEIGHT_PX + CALLOUT_INSET_Y_PX * 2
}

/**
空白を含まない半角の並びは 1 語として、語の切れ目で折り返す。行より長い語だけを文字の単位で折り返す。
*/
function countWrappedLines(text: string, lineWidthPx: number): number {
  let lines = 1
  let width = 0
  const tokens = text.match(HALF_WIDTH_WORD_OR_CHARACTER) ?? []
  for (const token of tokens) {
    const tokenWidth = textWidthPx(token)
    if (tokenWidth <= lineWidthPx) {
      if (width > 0 && width + tokenWidth > lineWidthPx) {
        lines += 1
        width = 0
      }
      width += tokenWidth
      continue
    }
    for (const character of token) {
      const characterWidth = textWidthPx(character)
      if (width > 0 && width + characterWidth > lineWidthPx) {
        lines += 1
        width = 0
      }
      width += characterWidth
    }
  }
  return lines
}

function textWidthPx(text: string): number {
  let width = 0
  for (const character of text) width += isHalfWidth(character) ? HALF_WIDTH_CHAR_PX : FULL_WIDTH_CHAR_PX
  return width
}

function isHalfWidth(character: string): boolean {
  const codePoint = character.codePointAt(0) ?? 0
  return codePoint <= 0xFF || (codePoint >= 0xFF_61 && codePoint <= 0xFF_9F)
}

/**
吹き出しの枠を含めた描画の全体の大きさ (px)。枠が無ければ画像の大きさ。
*/
function drawingSize(
  shapes: readonly AnnotationShape[],
  displayWidthPx: number,
  displayHeightPx: number,
): { readonly width: number, readonly height: number } {
  let width = displayWidthPx
  let height = displayHeightPx
  for (const shape of shapes) {
    if (shape.kind !== 'callout') continue
    width = Math.max(width, (shape.offsetXEmu + shape.widthEmu) / EMU_PER_PIXEL)
    height = Math.max(height, (shape.offsetYEmu + shape.heightEmu) / EMU_PER_PIXEL)
  }
  return { width, height }
}

function toPixelPoint(point: Readonly<Point>, displayWidthPx: number, displayHeightPx: number): PixelPoint {
  return { x: Math.round(point.x * displayWidthPx), y: Math.round(point.y * displayHeightPx) }
}

/**
位置・寸法は from→to の軸平行バウンディングボックス、向きは flipH / flipV。
min / abs で組むので負のオフセットは原理的に発生しない。
*/
function toArrowShape(from: PixelPoint, to: PixelPoint): ArrowShape {
  return {
    kind: 'arrow',
    flipH: to.x < from.x,
    flipV: to.y < from.y,
    ...toEmu({
      left: Math.min(from.x, to.x),
      top: Math.min(from.y, to.y),
      width: Math.max(Math.abs(to.x - from.x), MIN_SHAPE_SIZE_PX),
      height: Math.max(Math.abs(to.y - from.y), MIN_SHAPE_SIZE_PX),
    }),
  }
}

/**
相対矩形を表示 px の整数矩形にする。幅は `left` と `right` をそれぞれ丸めた差で
出す。`round(w × W)` を独立に丸めると `x + w = 1` の注記が画像右端を最大 1 px
超えるため、端を一致させるにはこの順序でなければならない。
*/
function toPixelRect(rect: Readonly<Rect>, displayWidthPx: number, displayHeightPx: number): PixelRect {
  const left = Math.round(rect.x * displayWidthPx)
  const top = Math.round(rect.y * displayHeightPx)
  return {
    left,
    top,
    width: Math.max(Math.round((rect.x + rect.w) * displayWidthPx) - left, MIN_SHAPE_SIZE_PX),
    height: Math.max(Math.round((rect.y + rect.h) * displayHeightPx) - top, MIN_SHAPE_SIZE_PX),
  }
}

/**
整数 px の矩形を EMU へ写す。丸めは toPixelRect で済んでいるのでここでは行わない。
*/
function toEmu(rect: Readonly<PixelRect>): AnnotationShapeBase {
  return {
    offsetXEmu: rect.left * EMU_PER_PIXEL,
    offsetYEmu: rect.top * EMU_PER_PIXEL,
    widthEmu: rect.width * EMU_PER_PIXEL,
    heightEmu: rect.height * EMU_PER_PIXEL,
  }
}
