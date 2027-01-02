/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../../tests/_helpers/step.js'
import { encodeXstring } from '../log-sheet.js'
import { CELL_MAX_CHARACTERS, LogTableMeasure, placeValues, SHEET_MAX_COLUMNS, splitCellText, splitRows, type LogRecord, type LogTable } from '../log-table.js'
import { columnName } from '../ooxml.js'

testFeature('PV-MCP-EVIDENCE_CREATE')

function measureTable(records: readonly LogRecord[]): LogTable | undefined {
  const measure = new LogTableMeasure('table')
  for (const record of records) measure.add(record)
  return measure.finish()
}

describe('splitCellText', () => {
  it('サロゲートペアの途中では分割しない', async () => {
    await explains('1 セルの文字数の上限で文字列を分割する `splitCellText` のテストです。上限の位置に絵文字がある場合に、絵文字を分断せず、連結すると元の文字列に戻ることを確認します。')
    const text = givenStepSync('上限の位置に絵文字がある文字列', () => 'ab😀cd')
    const pieces = whenStepSync('上限を 3 文字にして分割する', () => splitCellText(text, 3))
    thenStepSync('絵文字の前で分割される', () => {
      expect(pieces).toStrictEqual(['ab', '😀c', 'd'])
    })
  })
})

describe('LogTableMeasure', () => {
  it('続きが 2 列以上の列は、2 列目からの見出しに番号を付ける', async () => {
    await explains('ログの表の大きさを測る `LogTableMeasure` のテストです。上限の 2 倍を超える値がある場合に、続きの列が 2 つ追加され、値が元の列と続きの列に割り付けられることを確認します。')
    const long = 'x'.repeat(CELL_MAX_CHARACTERS * 2 + 1)
    const records = givenStepSync('上限の 2 倍を超える値がある表', () => [['message', 'id'], [long, '1']])
    const table = whenStepSync('表の大きさを測る', () => measureTable(records))
    thenStepSync('続きの列の見出しが 2 つ追加される', () => {
      expect(table?.headings).toStrictEqual(['message', 'id', 'message（続き）', 'message（続き）2'])
    })
    thenStepSync('値が元の列と続きの列に割り付けられる', () => {
      const placed = placeValues([long, '1'], table?.continuations ?? [])
      expect(placed.map(({ offset, text }) => [offset, text.length])).toStrictEqual([
        [0, CELL_MAX_CHARACTERS],
        [1, 1],
        [2, CELL_MAX_CHARACTERS],
        [3, 1],
      ])
    })
  })

  it('見出しより列の多い行があると、見出しの無い列を追加する', async () => {
    await explains('`LogTableMeasure` のテストです。見出しの行より値の多い行がある場合に、値を失わないように、空の見出しの列を追加することを確認します。')
    const records = givenStepSync('見出しが 1 列、値が 3 列の表', () => [['id'], ['1', '2', '3']])
    const table = whenStepSync('表の大きさを測る', () => measureTable(records))
    thenStepSync('見出しが 3 列になる', () => {
      expect(table?.headings).toStrictEqual(['id', '', ''])
    })
  })

  it('列の上限を超える表は、表として扱わない', async () => {
    await explains('`LogTableMeasure` のテストです。Excel の列の上限を 1 列超える行がある場合に、`undefined` を返すことを確認します。')
    const records = givenStepSync('上限を 1 列超える行がある', () => [Array.from({ length: SHEET_MAX_COLUMNS + 1 }, () => 'x')])
    const table = whenStepSync('表の大きさを測る', () => measureTable(records))
    thenStepSync('undefined が返る', () => {
      expect(table).toBeUndefined()
    })
  })
})

describe('splitRows', () => {
  it('上限ちょうどの行数は 1 枚、1 行超えると 2 枚に分ける', async () => {
    await explains('ログの行をシートに分ける `splitRows` のテストです。0 行・上限ちょうど・上限の 1 行超えで、シートごとの行数を確認します。')
    const capacity = givenStepSync('1 シートに 10 行を記載できる', () => 10)
    const sheets = whenStepSync('0 行・10 行・11 行を分ける', () => [0, 10, 11].map(rows => splitRows(rows, capacity)))
    thenStepSync('1 枚・1 枚・2 枚になる', () => {
      expect(sheets).toStrictEqual([[0], [10], [10, 1]])
    })
  })
})

describe('encodeXstring', () => {
  it('XML で表現できない文字と CR を _xHHHH_ に変え、同じ形の文字列を保護する', async () => {
    await explains('ログの文字列をセルの値へ変換する `encodeXstring` のテストです。CR・ESC・U+FFFF が `_xHHHH_` に変わり、タブと改行は変わらないことを確認します。元からある `_x0041_` は `_x005F_` で保護します。')
    const text = givenStepSync('制御文字と _x0041_ を含む文字列', () => 'a\r\t\n\u{1B}\u{FFFF}_x0041_')
    const encoded = whenStepSync('セルの値へ変換する', () => encodeXstring(text))
    thenStepSync('制御文字だけが _xHHHH_ に変わる', () => {
      expect(encoded).toBe('a_x000D_\t\n_x001B__xFFFF__x005F_x0041_')
    })
  })
})

describe('columnName', () => {
  it('27 列目からは 2 文字以上の列名にする', async () => {
    await explains('列番号を A1 参照の列名にする `columnName` のテストです。桁の変わる列と、Excel の最後の列の名前を確認します。')
    const columns = givenStepSync('桁の変わる列と最後の列', () => [1, 26, 27, 702, 703, SHEET_MAX_COLUMNS])
    const names = whenStepSync('列名にする', () => columns.map(column => columnName(column)))
    thenStepSync('Excel と同じ列名になる', () => {
      expect(names).toStrictEqual(['A', 'Z', 'AA', 'ZZ', 'AAA', 'XFD'])
    })
  })
})
