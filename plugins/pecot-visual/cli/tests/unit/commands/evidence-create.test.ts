/**
@module-tag component
*/
// commands/evidence-xlsx/create.ts の unit test。
// fs は DI で差し替え、spec の読込・parse・検証の各失敗と成功時の結果を pin する。

import { describe, expect, it, vi } from 'vitest'

import type { EvidenceCreateDependencies } from '../../../src/commands/evidence-xlsx/create.js'
import {
  errorData,
  EvidenceCreateError,
  executeEvidenceCreate,
  evidenceCreateDefaultDependencies,
  runEvidenceCreate,
} from '../../../src/commands/evidence-xlsx/create.js'
import { rejectionOf } from '../../_helpers/rejection.js'
import type { EvidenceWriteResult } from '../../../src/infra/evidence-xlsx/workbook-writer.js'
import { defaultLintText } from '../../../src/infra/text-lint.js'
import { EvidenceWorkbookError, writeEvidenceWorkbook } from '../../../src/infra/evidence-xlsx/workbook-writer.js'
import { explains } from '../../_helpers/explains.js'
import { testFeature } from '../../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep } from '../../_helpers/step.js'

testFeature('PV-MCP-EVIDENCE_CREATE')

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

// 違反文を literal で持たない。語を分けて組み立てる。
const HYPE_WORDS = ['ゲーム', 'チェンジャー'].join('')
const HYPE = [HYPE_WORDS, 'となる基盤です。'].join('')

const VALID_SPEC = {
  title: 'ログイン機能 動作確認エビデンス',
  createdDate: '2026-08-17',
  extraHeaders: [{ label: '作成者', value: 'K. Hayakawa' }],
  items: [{ imagePath: '/img/01-login.png' }],
}

function writeResult(overrides: Partial<EvidenceWriteResult> = {}): EvidenceWriteResult {
  return {
    outPath: '/abs/evidence.xlsx',
    items: 1,
    annotations: 0,
    logs: 0,
    skipped: [],
    ...overrides,
  }
}

function buildDependencies(overrides: Partial<EvidenceCreateDependencies> = {}): EvidenceCreateDependencies {
  return {
    stdout: overrides.stdout ?? asStream(makeStream()),
    stderr: overrides.stderr ?? asStream(makeStream()),
    readFile: overrides.readFile ?? (() => Promise.resolve(JSON.stringify(VALID_SPEC))),
    lintText: overrides.lintText ?? defaultLintText,
    writeWorkbook: overrides.writeWorkbook ?? (() => Promise.resolve(writeResult())),
  }
}

describe('runEvidenceCreate', () => {
  it('検証を通った spec と出力先で writeWorkbook を呼び出し、caption は補完した値を渡す', async () => {
    await explains('`runEvidenceCreate` が `writeWorkbook` を呼び出すときの引数のテストです。有効な spec と出力先を渡した場合に、`caption` がファイル名から補完され、`annotations` が空の配列で渡されることを確認します。')
    const writeWorkbook = givenStepSync('writeWorkbook の stub がある', () => {
      const writeWorkbook = vi.fn<EvidenceCreateDependencies['writeWorkbook']>(
        () => Promise.resolve(writeResult()),
      )
      return writeWorkbook
    })
    const result = await whenStep('検証を通る spec と出力先で runEvidenceCreate を呼ぶ', async () => {
      const result = await runEvidenceCreate(
        '/abs/spec.json',
        '/abs/out.xlsx',
        buildDependencies({ writeWorkbook }),
      )
      return result
    })
    thenStepSync('writeWorkbook が出力先を返し、caption をファイル名から補った spec と出力先で 1 回呼ばれる', () => {
      expect(result.outPath).toBe('/abs/evidence.xlsx')
      expect(writeWorkbook).toHaveBeenCalledTimes(1)
      expect(writeWorkbook.mock.calls[0]?.[0]).toStrictEqual({
        title: 'ログイン機能 動作確認エビデンス',
        createdDate: '2026-08-17',
        extraHeaders: [{ label: '作成者', value: 'K. Hayakawa' }],
        items: [{ imagePath: '/img/01-login.png', caption: '01-login', annotations: [] }],
      })
      expect(writeWorkbook.mock.calls[0]?.[1]).toBe('/abs/out.xlsx')
    })
  })

  it('spec を読み込めない場合は、input-not-found の EvidenceCreateError が発生する', async () => {
    await explains('spec の読み込みに失敗した場合のテストです。`readFile` が `ENOENT` で失敗した場合に、`reason` が `input-not-found` の `EvidenceCreateError` が発生することを確認します。')
    const dependencies = givenStepSync('ENOENT で失敗する readFile を持つ依存がある', () => buildDependencies({ readFile: () => Promise.reject(new Error('ENOENT: no such file')) }))
    const error = await whenStep('runEvidenceCreate を呼ぶ', async () => await rejectionOf(runEvidenceCreate('/abs/spec.json', '/abs/out.xlsx', dependencies)))
    thenStepSync('reason が input-not-found の EvidenceCreateError で拒否される', () => {
      expect(error).toMatchObject({ name: 'EvidenceCreateError', reason: 'input-not-found' })
    })
  })

  it('spec が JSON として不正な場合は、invalid-json の EvidenceCreateError が発生する', async () => {
    await explains('spec の JSON の解析に失敗した場合のテストです。内容が途中で終わった JSON を渡した場合に、`reason` が `invalid-json` の `EvidenceCreateError` が発生することを確認します。')
    const dependencies = givenStepSync('途中で終わった JSON を返す readFile を持つ依存がある', () => buildDependencies({ readFile: () => Promise.resolve('{ "title": ') }))
    const error = await whenStep('runEvidenceCreate を呼ぶ', async () => await rejectionOf(runEvidenceCreate('/abs/spec.json', '/abs/out.xlsx', dependencies)))
    thenStepSync('reason が invalid-json の EvidenceCreateError で拒否される', () => {
      expect(error).toMatchObject({ name: 'EvidenceCreateError', reason: 'invalid-json' })
    })
  })

  it('spec の検証に失敗した場合は、invalid-spec の例外のメッセージに、パス付きですべてのエラーを含める', async () => {
    await explains('spec の検証エラーの報告のテストです。`title` が空で、日付が暦に存在せず、注記の箱が範囲を超える場合に、3 件すべてがパス付きでメッセージに含まれることを確認します。')
    const broken = givenStepSync('title が空で、日付が暦になく、注記の箱が範囲を超える spec がある', () => {
      const broken = {
        title: '',
        createdDate: '2026-02-31',
        items: [{
          imagePath: '/img/01.png',
          annotations: [{ type: 'highlight', box: { x: 0.9, y: 0, w: 0.3, h: 0.1 } }],
        }],
      }
      return broken
    })
    const caught = await whenStep('runEvidenceCreate を呼んで例外を捕まえる', async () => await rejectionOf(runEvidenceCreate(
      '/abs/spec.json',
      '/abs/out.xlsx',
      buildDependencies({ readFile: () => Promise.resolve(JSON.stringify(broken)) }),
    )))
    thenStepSync('invalid-spec の EvidenceCreateError で、メッセージにパス付きの 3 件のエラー行を含む', () => {
      expect(caught).toBeInstanceOf(EvidenceCreateError)
      expect(caught).toMatchObject({ reason: 'invalid-spec' })
      const message = caught instanceof Error ? caught.message : ''
      expect(message).toContain('- title: must not be empty')
      expect(message).toContain('- createdDate: not a valid calendar date: 2026-02-31')
      expect(message).toContain('- items[0].annotations[0].box.w: x + w exceeds 1')
    })
  })

  it('spec 全体が不正な場合は、エラーのパスを (root) と表示する', async () => {
    await explains('spec の最上位の形式が不正な場合のテストです。spec が配列だった場合に、メッセージに `- (root): EvidenceSpec must be an object` が含まれることを確認します。')
    // spec が object ではない (配列) ケース。SpecValidationError.path は空文字になる。
    const dependencies = givenStepSync('配列の spec を返す readFile を持つ依存がある', () => buildDependencies({ readFile: () => Promise.resolve('[]') }))
    const caught = await whenStep('runEvidenceCreate を呼んで例外を捕まえる', async () => await rejectionOf(runEvidenceCreate('/abs/spec.json', '/abs/out.xlsx', dependencies)))
    thenStepSync('メッセージに (root) と書いたエラー行を含む', () => {
      const message = caught instanceof Error ? caught.message : ''
      expect(message).toContain('- (root): EvidenceSpec must be an object')
    })
  })

  it('文面に違反がある場合は、text-violation ですべての違反を含め、writeWorkbook を呼び出さない', async () => {
    await explains('文面の確認のテストです。`title` と `caption` の両方に禁止の表現を含む場合に、2 件の違反を含む `text-violation` の例外が発生し、`writeWorkbook` が呼び出されないことを確認します。')
    const { writeWorkbook, spec } = givenStepSync('違反文を含む spec と writeWorkbook の stub がある', () => {
      const writeWorkbook = vi.fn<EvidenceCreateDependencies['writeWorkbook']>(
        () => Promise.resolve(writeResult()),
      )
      const spec = { ...VALID_SPEC, title: HYPE, items: [{ imagePath: '/img/a.png', caption: HYPE }] }
      return { writeWorkbook, spec }
    })
    const errors = await whenStep('同じ依存で runEvidenceCreate を 2 回呼ぶ', async () => {
      const dependencies = buildDependencies({ readFile: () => Promise.resolve(JSON.stringify(spec)), writeWorkbook })
      const first = await rejectionOf(runEvidenceCreate('/abs/spec.json', '/abs/out.xlsx', dependencies))
      const second = await rejectionOf(runEvidenceCreate('/abs/spec.json', '/abs/out.xlsx', dependencies))
      return { first, second }
    })
    thenStepSync('title と caption の 2 件の違反を持つ text-violation で拒否され、writeWorkbook は呼ばれない', () => {
      expect(errors.first).toMatchObject({
        name: 'EvidenceCreateError',
        reason: 'text-violation',
        violations: [
          { item: 'title', ruleId: 'no-ai-hype-expressions', text: HYPE },
          { item: 'items[0].caption', ruleId: 'no-ai-hype-expressions', text: HYPE },
        ],
      })
      expect(errors.second).toHaveProperty('message', expect.stringContaining('2 text violation(s)'))
      expect(writeWorkbook).not.toHaveBeenCalled()
    })
  })

  it('caption を省略した場合は、補完したファイル名を文面の確認の対象にしない', async () => {
    // 拡張子を除いた basename が違反になる imagePath。補った caption も確認されるなら例外になる
    await explains('`caption` の補完と文面の確認のテストです。違反となる語を含むファイル名の画像で `caption` を省略した場合に、補完した値は確認されず、利用者が同じ語を書いた場合にだけ違反になることを確認します。')
    const { imagePath, writeWorkbook } = givenStepSync('違反になる imagePath と writeWorkbook の stub がある', () => {
      const imagePath = `/img/${HYPE_WORDS}.png`
      const writeWorkbook = vi.fn<EvidenceCreateDependencies['writeWorkbook']>(
        () => Promise.resolve(writeResult()),
      )
      return { imagePath, writeWorkbook }
    })
    const written = givenStepSync('同じ文言を caption に書いた対照の spec がある', () => {
      // 対照: 同じ文言を利用者が caption へ書いたなら違反になる
      return { ...VALID_SPEC, items: [{ imagePath, caption: HYPE_WORDS }] }
    })
    await whenStep('caption を省略した spec で runEvidenceCreate を呼ぶ', async () => {
      const omitted = { ...VALID_SPEC, items: [{ imagePath }] }
      await runEvidenceCreate(
        '/abs/spec.json',
        '/abs/out.xlsx',
        buildDependencies({ readFile: () => Promise.resolve(JSON.stringify(omitted)), writeWorkbook }),
      )
    })
    const callsAfterOmitted = await whenStep('呼び出し回数を控える', () => Promise.resolve(writeWorkbook.mock.calls.length))
    const error = await whenStep('対照の spec で runEvidenceCreate を呼ぶ', async () => await rejectionOf(runEvidenceCreate(
      '/abs/spec.json',
      '/abs/out.xlsx',
      buildDependencies({ readFile: () => Promise.resolve(JSON.stringify(written)), writeWorkbook }),
    )))
    thenStepSync('補った caption は確認されずに writeWorkbook へ渡る', () => {
      expect(callsAfterOmitted).toBe(1)
      expect(writeWorkbook.mock.calls[0]?.[0].items[0]?.caption).toBe(HYPE_WORDS)
    })
    thenStepSync('利用者が書いた同じ文言は text-violation で拒否され、writeWorkbook は増えない', () => {
      expect(error).toMatchObject({ reason: 'text-violation' })
      expect(writeWorkbook).toHaveBeenCalledTimes(1)
    })
  })

  it('文面の確認器が失敗した場合は、text-lint-failed の例外が発生し、writeWorkbook を呼び出さない', async () => {
    await explains('文面の確認器の失敗のテストです。`lintText` が失敗した場合は、違反の一覧を持たない `text-lint-failed` の例外が発生し、`writeWorkbook` が呼び出されないことを確認します。')
    const { writeWorkbook, dependencies } = givenStepSync('失敗する lintText と writeWorkbook の stub を持つ依存がある', () => {
      const writeWorkbook = vi.fn<EvidenceCreateDependencies['writeWorkbook']>(
        () => Promise.resolve(writeResult()),
      )
      const dependencies = buildDependencies({ lintText: () => Promise.reject(new Error('辞書を読めません')), writeWorkbook })
      return { writeWorkbook, dependencies }
    })
    const error = await whenStep('runEvidenceCreate を呼ぶ', async () => await rejectionOf(runEvidenceCreate('/abs/spec.json', '/abs/out.xlsx', dependencies)))
    thenStepSync('違反の一覧を持たない text-lint-failed で拒否され、メッセージに失敗の理由を含み、writeWorkbook は呼ばれない', () => {
      expect(error).toMatchObject({
        reason: 'text-lint-failed',
        violations: undefined,
      })
      expect(error).toHaveProperty('message', expect.stringContaining('辞書を読めません'))
      expect(writeWorkbook).not.toHaveBeenCalled()
    })
  })

  it('writeWorkbook が EvidenceWorkbookError で失敗した場合は、同じ例外をそのまま送出する', async () => {
    await explains('書き出しの失敗の扱いのテストです。`writeWorkbook` が `no-valid-images` の `EvidenceWorkbookError` で失敗した場合に、変換されずに同じ種類の例外が発生することを確認します。')
    const dependencies = givenStepSync('EvidenceWorkbookError で失敗する writeWorkbook を持つ依存がある', () => buildDependencies({
      writeWorkbook: () => Promise.reject(new EvidenceWorkbookError('全滅', 'no-valid-images')),
    }))
    const error = await whenStep('runEvidenceCreate を呼ぶ', async () => await rejectionOf(runEvidenceCreate('/abs/spec.json', '/abs/out.xlsx', dependencies)))
    thenStepSync('変換されずに EvidenceWorkbookError で拒否される', () => {
      expect(error).toBeInstanceOf(EvidenceWorkbookError)
    })
  })
})

describe('executeEvidenceCreate — 成功時の結果', () => {
  it('result イベントに絶対パス・項目数・注記数・除外の一覧を載せる', async () => {
    await explains('`executeEvidenceCreate` の成功時の結果のテストです。xlsx の作成が成功した場合は、`result` のイベントへ絶対パス・項目数・注記数・除外した画像の一覧が含まれることを確認します。')
    const dependencies = givenStepSync('3 項目・注記 5 件・除外 1 件の書き出し結果を返す依存がある', () => buildDependencies({
      writeWorkbook: () => Promise.resolve(writeResult({
        items: 3,
        annotations: 5,
        skipped: [{ path: '/img/broken.png', reason: 'unreadable' }],
      })),
    }))
    const execution = await whenStep('executeEvidenceCreate を呼ぶ', async () => await executeEvidenceCreate({ input: 'spec.json', out: 'out.xlsx' }, dependencies))
    thenStepSync('絶対パス・項目数・注記数・除外の一覧を載せた result イベントを返す', () => {
      expect(execution).toStrictEqual({
        event: 'result',
        outPath: '/abs/evidence.xlsx',
        items: 3,
        annotations: 5,
        logs: 0,
        skipped: [{ path: '/img/broken.png', reason: 'unreadable' }],
      })
    })
  })

  it('相対の out は cwd 基準の絶対パスで writeWorkbook に渡る', async () => {
    await explains('`executeEvidenceCreate` の出力先のテストです。相対パスの `out` を指定した場合に、カレントディレクトリを基準にした絶対パスを `writeWorkbook` へ渡すことを確認します。')
    const writeWorkbook = givenStepSync('writeWorkbook の stub がある', () => {
      const writeWorkbook = vi.fn<EvidenceCreateDependencies['writeWorkbook']>(
        () => Promise.resolve(writeResult()),
      )
      return writeWorkbook
    })
    await whenStep('相対の out で executeEvidenceCreate を呼ぶ', async () => {
      await executeEvidenceCreate({ input: 'spec.json', out: 'evidence.xlsx' }, buildDependencies({ writeWorkbook }))
    })
    thenStepSync('writeWorkbook に cwd 基準の絶対パスが渡る', () => {
      expect(writeWorkbook.mock.calls[0]?.[1]).toBe(`${process.cwd()}/evidence.xlsx`)
    })
  })
})

describe('errorData — 失敗時の data', () => {
  it('xlsx に置ける画像が無いときは no-valid-images と detail を返す', async () => {
    await explains('`errorData` のエラーの分類のテストです。xlsx に配置できる画像がない場合に、理由が `no-valid-images` で、`detail` に説明を含むエラーのデータを返すことを確認します。')
    const dependencies = givenStepSync('画像を置けない失敗で拒否される writeWorkbook を持つ依存がある', () => buildDependencies({
      writeWorkbook: () => Promise.reject(
        new EvidenceWorkbookError('no images can be placed (all 2 items excluded)', 'no-valid-images'),
      ),
    }))
    const data = await whenStep('executeEvidenceCreate の失敗から errorData を求める', async () => errorData(await rejectionOf(executeEvidenceCreate({ input: 'spec.json', out: 'out.xlsx' }, dependencies))))
    thenStepSync('no-valid-images の理由と detail を持つ data を返す', () => {
      expect(data).toStrictEqual({
        event: 'evidence.create.error',
        reason: 'no-valid-images',
        detail: 'no images can be placed (all 2 items excluded)',
      })
    })
  })

  it('spec を読めないときは input-not-found を返す', async () => {
    await explains('`errorData` のエラーの分類のテストです。仕様の JSON を読み込めない場合に、理由が `input-not-found` で、`detail` に読み込めない旨が含まれることを確認します。')
    const dependencies = givenStepSync('読めない spec を返す依存がある', () => buildDependencies({ readFile: () => Promise.reject(new Error('ENOENT: no such file')) }))
    const data = await whenStep('executeEvidenceCreate の失敗から errorData を求める', async () => errorData(await rejectionOf(executeEvidenceCreate({ input: 'spec.json', out: 'out.xlsx' }, dependencies))))
    thenStepSync('input-not-found の理由と、読めない旨を含む detail を持つ', () => {
      expect(data['reason']).toBe('input-not-found')
      expect(data['detail']).toContain('cannot read spec JSON')
    })
  })

  it('検証エラーは invalid-spec と detail に全件を返す', async () => {
    await explains('`errorData` のエラーの分類のテストです。仕様の JSON の検証が失敗した場合は、理由が `invalid-spec` で、`detail` へ違反がすべて含まれることを確認します。')
    const dependencies = givenStepSync('項目が空の spec を返す依存がある', () => buildDependencies({
      readFile: () => Promise.resolve(JSON.stringify({ title: 'T', createdDate: '2026-08-17', items: [] })),
    }))
    const data = await whenStep('executeEvidenceCreate の失敗から errorData を求める', async () => errorData(await rejectionOf(executeEvidenceCreate({ input: 'spec.json', out: 'out.xlsx' }, dependencies))))
    thenStepSync('invalid-spec の理由と、違反の全件を含む detail を持つ', () => {
      expect(data['reason']).toBe('invalid-spec')
      expect(data['detail']).toContain('- items: must have at least one item')
    })
  })

  it('文面の違反は text-violation と violations の全件を返す', async () => {
    await explains('`errorData` のエラーの分類のテストです。仕様の文面が規則に違反する場合は、理由が `text-violation` で、`violations` へ違反がすべて含まれることを確認します。')
    const dependencies = givenStepSync('title に違反文を含む spec を返す依存がある', () => buildDependencies({
      readFile: () => Promise.resolve(JSON.stringify({ ...VALID_SPEC, title: HYPE })),
    }))
    const data = await whenStep('executeEvidenceCreate の失敗から errorData を求める', async () => errorData(await rejectionOf(executeEvidenceCreate({ input: 'spec.json', out: 'out.xlsx' }, dependencies))))
    thenStepSync('text-violation の理由と、title だけを示す violations を持つ', () => {
      expect(data['reason']).toBe('text-violation')
      // eslint-disable-next-line no-restricted-syntax -- violations の要素を検証用に narrowing
      expect((data['violations'] as { item: string }[]).map(v => v.item)).toStrictEqual(['title'])
    })
  })
})

describe('evidenceCreateDefaultDependencies', () => {
  it('既定の依存は、標準出力・標準エラー・書き出し関数・文面の確認器に実物を接続する', async () => {
    await explains('`evidenceCreateDefaultDependencies` のテストです。既定の依存の `stdout` と `stderr` が `process` の実物と一致し、`writeWorkbook` と `lintText` が実装の関数と一致することを確認します。')
    const dependencies = givenStepSync('既定の依存がある', () => evidenceCreateDefaultDependencies())
    const error = await whenStep('存在しないパスを readFile で読む', async () => await rejectionOf(dependencies.readFile('/no/such/spec.json')))
    thenStepSync('標準出力・標準エラー・書き出し関数・文面の確認器が実物で、存在しないパスの読み込みは拒否される', () => {
      expect(dependencies.stdout).toBe(process.stdout)
      expect(dependencies.stderr).toBe(process.stderr)
      expect(dependencies.writeWorkbook).toBe(writeEvidenceWorkbook)
      expect(dependencies.lintText).toBe(defaultLintText)
      expect(error).toBeInstanceOf(Error)
    })
  })
})
