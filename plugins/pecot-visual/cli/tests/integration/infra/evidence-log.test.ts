/**
@module-tag component-integration
*/
// ログの読み取りと、取り消し・読み取りの途中の変更で、書きかけの xlsx を残さないことを見る。

/* eslint-disable security/detect-non-literal-fs-filename -- 一時ディレクトリ配下のテスト生成物のみを触る */
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'

import { afterEach, describe, expect, it, vi } from 'vitest'

import type { NormalizedEvidenceSpec } from '../../../src/domain/evidence-xlsx/spec-schema.js'
import { analyzeLog, readLog } from '../../../src/infra/evidence-xlsx/log-reader.js'
import { writeEvidenceWorkbook } from '../../../src/infra/evidence-xlsx/workbook-writer.js'
import { explains } from '../../_helpers/explains.js'
import { testFeature } from '../../_helpers/test-feature.js'
import { buildPng } from '../../_helpers/image-fixture.js'
import { rejectionOf } from '../../_helpers/rejection.js'
import { givenStep, givenStepSync, thenStepSync, whenStep } from '../../_helpers/step.js'
import { useTemporaryDirectory } from '../../_helpers/temporary-directory.js'

testFeature('PV-MCP-EVIDENCE_CREATE')

// 2 回目の読み取りの直前に割り込むため、実物を呼び出す spy にする。
vi.mock('../../../src/infra/evidence-xlsx/log-reader.js', { spy: true })

const workDirectory = useTemporaryDirectory('pecotv-evidence-log-')

afterEach(() => {
  rmSync(workDirectory(), { recursive: true, force: true })
})

function place(name: string, content: string | Readonly<Uint8Array>): string {
  const file = workDirectory(name)
  writeFileSync(file, content)
  return file
}

interface ReadResult {
  readonly form: string
  readonly records: readonly (readonly string[])[]
  readonly lines: number
}

async function readAll(file: string): Promise<ReadResult> {
  const analysis = await analyzeLog(file)
  if (!analysis.ok) throw new Error(analysis.reason)
  const { format, lines } = analysis.log
  const records: (readonly string[])[] = []
  // eslint-disable-next-line unicorn/prefer-array-from-async -- tsconfig の lib に Array.fromAsync が無い
  for await (const record of readLog(file, format).records) records.push(record)
  return { form: format.form, records, lines }
}

/**
次の readLog の直前に、一度だけ interrupt を実行する。
*/
async function beforeNextRead(interrupt: () => void): Promise<void> {
  const actual = await vi.importActual<{ readonly readLog: typeof readLog }>('../../../src/infra/evidence-xlsx/log-reader.js')
  vi.mocked(readLog).mockImplementationOnce((...arguments_) => {
    interrupt()
    return actual.readLog(...arguments_)
  })
}

function specWithLog(logPath: string): NormalizedEvidenceSpec {
  return {
    title: 'ログの確認',
    createdDate: '2026-12-27',
    extraHeaders: [],
    items: [{ imagePath: place('01.png', buildPng(80, 60)), caption: '集計', annotations: [], logs: [{ path: logPath }] }],
  }
}

describe('analyzeLog と readLog — ポジティブなテストケース', () => {
  it('BOM のある UTF-8 と UTF-16 のファイルを、BOM を除いて読み取る', async () => {
    await explains('ログの文字コードの判定のテストです。UTF-8・UTF-16LE・UTF-16BE の BOM があるファイルを渡した場合に、BOM を値に含めず、同じ文字列を読み取ることを確認します。')
    const files = givenStepSync('BOM のある 3 つのファイルがある', () => {
      const little = Buffer.from('\u{FEFF}成功\n', 'utf16le')
      return [place('utf8.log', '\u{FEFF}成功\n'), place('le.log', little), place('be.log', Buffer.from(little).swap16())]
    })
    const results = await whenStep('3 つのファイルを読み取る', async () => await Promise.all(files.map(async file => await readAll(file))))
    thenStepSync('どのファイルからも同じ行が返る', () => {
      expect(results.map(result => result.records)).toStrictEqual([[['成功']], [['成功']], [['成功']]])
    })
  })

  it('Shift_JIS のファイルの制御文字と拡張漢字を、元の文字のまま読み取る', async () => {
    await explains('Shift_JIS のログの読み取りのテストです。Node の `shift_jis` が入れ替える制御文字 0x1A・0x1C・0x7F と、NEC 特殊文字・IBM 拡張漢字を、元の文字で読み取ることを確認します。')
    const file = givenStepSync('制御文字と ① と 髙 を含む Shift_JIS のファイルがある', () => place('sjis.log', Uint8Array.of(0x1A, 0x1C, 0x7F, 0x87, 0x40, 0xFB, 0xFC, 0x0A)))
    const result = await whenStep('ファイルを読み取る', async () => await readAll(file))
    thenStepSync('元の文字が返る', () => {
      expect(result.records).toStrictEqual([['\u{1A}\u{1C}\u{7F}①髙']])
    })
  })

  it('読み取りの区切りをまたぐ改行と文字を、分断せずに読み取る', async () => {
    await explains('大きいログの読み取りのテストです。ファイルの読み取りの区切り（64 KiB）に CRLF や日本語の文字が重なる場合に、行と文字が分断されないことを確認します。')
    const lines = givenStepSync('区切りの位置をずらした長い行がある', () => ['a'.repeat(65_535), 'b'.repeat(65_533), 'あ'.repeat(50_000), ''])
    const file = place('large.log', lines.join('\r\n'))
    const result = await whenStep('ファイルを読み取る', async () => await readAll(file))
    thenStepSync('元の行と同じ行が返る', () => {
      expect(result.records.map(record => record[0])).toStrictEqual(lines.slice(0, 3))
      expect(result.lines).toBe(3)
    })
  })

  it('行の途中の CR は行を分けず、値に残す', async () => {
    await explains('ログの改行のテストです。進捗の表示などで行の途中に CR がある場合に、行を分けず、CR を値に残すことを確認します。')
    const file = givenStepSync('行の途中に CR を含むファイルを用意してある', () => place('progress.log', '10%\r100%\nend'))
    const result = await whenStep('ファイルを読み取る', async () => await readAll(file))
    thenStepSync('2 行が返り、CR が残る', () => {
      expect(result).toStrictEqual({ form: 'text', records: [['10%\r100%'], ['end']], lines: 2 })
    })
  })

  it('空のファイルは 0 行、空白行のある CSV は空の値の行として読み取る', async () => {
    await explains('行の少ないログのテストです。空の CSV・空の文章のログが 0 行になり、CSV の途中の空白行が省略されないことを確認します。')
    const files = givenStepSync('空のファイルと、空白行のある CSV がある', () => [place('empty.csv', ''), place('empty.log', ''), place('blank.csv', 'id\n\n1\n')])
    const results = await whenStep('3 つのファイルを読み取る', async () => await Promise.all(files.map(async file => await readAll(file))))
    thenStepSync('空のファイルは 0 行、空白行は空の値になる', () => {
      expect(results).toStrictEqual([
        { form: 'table', records: [], lines: 0 },
        { form: 'text', records: [], lines: 0 },
        { form: 'table', records: [['id'], [''], ['1']], lines: 3 },
      ])
    })
  })

  it('TSV はタブで列に分ける', async () => {
    await explains('拡張子が `.tsv` のログのテストです。タブで列に分け、カンマは値に残すことを確認します。')
    const file = givenStepSync('TSV のファイルがある', () => place('result.TSV', 'id\tmessage\n1\ta,b\n'))
    const result = await whenStep('ファイルを読み取る', async () => await readAll(file))
    thenStepSync('タブで分けた値が返る', () => {
      expect(result.records).toStrictEqual([['id', 'message'], ['1', 'a,b']])
    })
  })
})

describe('ログのある writeEvidenceWorkbook — ネガティブなテストケース', () => {
  it('ディレクトリを指定したログは、unreadable で除外する', async () => {
    await explains('読めないログのテストです。ログのパスにディレクトリを指定した場合に、`unreadable` で除外されることを確認します。')
    const directory = givenStepSync('ディレクトリがある', () => {
      const target = workDirectory('logs')
      mkdirSync(target)
      return target
    })
    const result = await whenStep('ログを調べる', async () => await analyzeLog(directory))
    thenStepSync('unreadable が返る', () => {
      expect(result).toStrictEqual({ ok: false, reason: 'unreadable' })
    })
  })

  it('1 回目と 2 回目の読み取りの間にログが変わると、失敗し、xlsx を残さない', async () => {
    await explains('読み取りの途中で変更されたログのテストです。大きさを測った後に行が追記された場合に、`output-write-failed` で失敗し、書きかけの xlsx が残らないことを確認します。')
    const logPath = await givenStep('1 回目の読み取りの直後に追記されるログがある', async () => {
      const file = place('app.log', 'start\n')
      await beforeNextRead(() => {
        appendFileSync(file, 'added\n')
      })
      return file
    })
    const out = workDirectory('changed.xlsx')
    const error = await whenStep('xlsx を書き出す', async () => await rejectionOf(writeEvidenceWorkbook(specWithLog(logPath), out)))
    thenStepSync('output-write-failed になり、xlsx が残らない', () => {
      expect(error).toMatchObject({ reason: 'output-write-failed' })
      expect(String(error)).toContain('changed while it was being read')
      expect(existsSync(out)).toBe(false)
    })
  })

  it('書き出しの途中で取り消されると、書きかけの xlsx を削除して失敗する', async () => {
    await explains('取り消しのテストです。ログのシートの書き出しが始まってから取り消された場合に、取り消しの理由で失敗し、書きかけの xlsx が残らないことを確認します。')
    const controller = new AbortController()
    const logPath = await givenStep('2 回目の読み取りの開始で取り消されるログがある', async () => {
      await beforeNextRead(() => {
        controller.abort(new Error('cancelled'))
      })
      return place('app.log', 'line\n'.repeat(100_000))
    })
    const out = workDirectory('cancelled.xlsx')
    const error = await whenStep('xlsx を書き出す', async () => await rejectionOf(writeEvidenceWorkbook(specWithLog(logPath), out, controller.signal)))
    thenStepSync('取り消しの理由で失敗し、xlsx が残らない', () => {
      expect(error).toMatchObject({ message: 'cancelled' })
      expect(existsSync(out)).toBe(false)
    })
  })

  it('出力先がログのファイルを指すと、ログを変更せずに失敗する', async () => {
    await explains('出力先の検証のテストです。`out_path` がログへのシンボリックリンクの場合に、`output-write-failed` で失敗し、ログの内容が変わらないことを確認します。')
    const logPath = givenStepSync('ログと、そのログへのリンクを用意してある', () => {
      const file = place('app.log', 'start\n')
      symlinkSync(file, workDirectory('link.xlsx'))
      return file
    })
    const error = await whenStep('リンクのパスへ xlsx を書き出す', async () => await rejectionOf(writeEvidenceWorkbook(specWithLog(logPath), workDirectory('link.xlsx'))))
    thenStepSync('output-write-failed になり、ログの内容が残る', () => {
      expect(error).toMatchObject({ reason: 'output-write-failed' })
      expect(String(error)).toContain('it is the log file')
      expect(readFileSync(logPath, 'utf8')).toBe('start\n')
    })
  })
})
