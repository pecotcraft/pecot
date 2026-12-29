// evidence_create のハンドラのコンポーネント統合テスト。既定 deps (実 fs) で動く成功ルートとエラー分岐を pin する。
// tools/list に載る形は src/mcp/tests/contract.test.ts が見る。文面確認の lintText は実物（辞書同梱）を使う。

/* eslint-disable security/detect-non-literal-fs-filename -- 一時ディレクトリ配下のテスト生成物のみを触る */
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'

import { afterEach, describe, expect, it, vi } from 'vitest'

import type { CallToolResult } from '@modelcontextprotocol/server'
import { compareStrings } from '../../../domain/_shared/compare-strings.js'
import { buildPng } from '../../../../tests/_helpers/image-fixture.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStep } from '../../../../tests/_helpers/step.js'
import { evidenceCreateTool as evidenceCreateDefinition } from '../evidence-create.js'
import { CALL, CANCELLED, dataOf, sentenceOf, structuredOf } from './_call.js'
import { withOutputCheck } from './_output.js'
import { CLEAN, HYPE, HYPE_2, HYPE_3, HYPE_ID, PARITY_RULES, PARITY_TEXT, ruleIdsOf, VIOLATION_MESSAGE_1, VIOLATION_MESSAGE_3, violationsOf } from './_text-rules.js'
import { useTemporaryDirectory } from '../../../../tests/_helpers/temporary-directory.js'

function callEvidenceCreate(arguments_: Readonly<Record<string, unknown>>): Promise<CallToolResult> {
  return withOutputCheck(evidenceCreateDefinition).handler(arguments_, CALL)
}

const workDirectory = useTemporaryDirectory('pecotv-test-evidence-')

afterEach(() => {
  rmSync(workDirectory(), { recursive: true, force: true })
})

/**
spec JSON と、そこから参照する PNG を実ファイルとして置く。
*/
function placeSpec(spec: Readonly<Record<string, unknown>>): string {
  const specPath = workDirectory('spec.json')
  writeFileSync(specPath, JSON.stringify(spec), 'utf8')
  return specPath
}

function placePng(name: string): string {
  const imagePath = workDirectory(name)
  writeFileSync(imagePath, buildPng(40, 30))
  return imagePath
}

function validSpec(): Record<string, unknown> {
  return {
    title: 'ログイン機能 動作確認エビデンス',
    createdDate: '2026-08-26',
    items: [{ imagePath: placePng('01-login.png'), caption: 'ログイン画面' }],
  }
}

describe('evidence_create ツール', () => {
  it('spec から xlsx を生成し、CLI の --json と同形の項目を返す', async () => {
    await explains('`evidence_create` ツールが、仕様の JSON から xlsx を生成するテストです。有効な仕様と画像を渡した場合に、CLI の `--json` と同じ形の結果を返し、`out_path` に xlsx が書き出されることを確認します。')
    const { specPath, outPath } = givenStepSync('画像 1 件の spec と出力先を用意してある', () => ({ specPath: placeSpec(validSpec()), outPath: workDirectory('login-evidence.xlsx') }))

    const result = await whenStep('input_path と out_path を指定して evidence_create を呼ぶ', async () => callEvidenceCreate({ input_path: specPath, out_path: outPath }))

    thenStepSync('結果が CLI の --json と同形の項目（event・outPath・items・annotations・logs・skipped）を持つ', () => {
      expect(result.isError).toBeUndefined()
      expect(structuredOf(result)).toStrictEqual({
        event: 'result',
        outPath,
        items: 1,
        annotations: 0,
        logs: 0,
        skipped: [],
      })
    })
    thenStepSync('xlsx が書き出されている', () => {
      expect(existsSync(outPath)).toBe(true)
    })
  })

  it('out_path を省略すると、input_path と同じディレクトリの evidence.xlsx に書き出す', async () => {
    await explains('`evidence_create` ツールの出力先を省略した場合のテストです。`out_path` を省略したときに、`input_path` と同じディレクトリの `evidence.xlsx` へ書き出され、結果の `outPath` にそのパスが入ることを確認します。')
    // CLI の既定 `./evidence.xlsx` は cwd 依存で MCP からは使えないため、input 基準に導出する。
    const { specPath, expectedOut } = givenStepSync('画像 1 件の spec と既定の出力先を用意してある', () => ({ specPath: placeSpec(validSpec()), expectedOut: workDirectory('evidence.xlsx') }))

    const result = await whenStep('out_path を省略して evidence_create を呼ぶ', async () => callEvidenceCreate({ input_path: specPath }))

    thenStepSync('結果の outPath が既定の出力先になる', () => {
      expect(structuredOf(result)['outPath']).toBe(expectedOut)
    })
    thenStepSync('既定の出力先に xlsx がある', () => {
      expect(existsSync(expectedOut)).toBe(true)
    })
  })

  it('除外された画像は skipped に載せたうえで成功扱いにする', async () => {
    await explains('`evidence_create` ツールが、除外した画像を扱うテストです。仕様に存在しない画像のパスが含まれる場合に、エラーにはせず成功のまま、その画像を `skipped` に載せることを確認します。')
    const { missing, specPath } = givenStepSync('存在しない画像を含む spec を用意してある', () => {
      const missing = workDirectory('missing.png')
      const specPath = placeSpec({
        title: '一部欠落',
        createdDate: '2026-08-26',
        items: [{ imagePath: placePng('01.png') }, { imagePath: missing }],
      })
      return { missing, specPath }
    })

    const result = await whenStep('画像が欠けた spec で evidence_create を呼ぶ', async () => callEvidenceCreate({
      input_path: specPath,
      out_path: workDirectory('evidence.xlsx'),
    }))
    const data = dataOf(result)

    thenStepSync('成功のまま items が 1 件で、欠けた画像が skipped に載る', () => {
      expect(result.isError).toBeUndefined()
      expect(data['items']).toBe(1)
      expect(data['skipped']).toStrictEqual([{ path: missing, reason: 'not-found' }])
    })
  })

  it('相対の input_path は実処理を呼ばず invalid-path で返す', async () => {
    await explains('`evidence_create` ツールの入力パスの検証のテストです。`input_path` に相対パスを指定した場合に、実処理に進まず `invalid-path` のエラーと、該当する指定の一覧を返すことを確認します。')
    const inputPath = givenStepSync('相対パスの input_path がある', () => 'spec.json')
    const result = await whenStep('相対パスの input_path で evidence_create を呼ぶ', async () => callEvidenceCreate({ input_path: inputPath }))

    thenStepSync('invalid-path のエラーで、絶対パスを求める文と、該当する input_path の指定の一覧が返る', () => {
      const structured = structuredOf(result)
      expect(result.isError).toBe(true)
      expect(structured['kind']).toBe('invalid-path')
      expect(structured['detail']).toContain('must be an absolute path')
      expect(dataOf(result)['invalidPaths']).toEqual(['input_path=spec.json'])
    })
  })

  it('相対の out_path も同じく invalid-path で弾く', async () => {
    await explains('`evidence_create` ツールの出力先パスの検証のテストです。`out_path` に相対パスを指定した場合に、`invalid-path` のエラーを返し、`invalidPaths` に `out_path` の指定が入ることを確認します。')
    const specPath = givenStepSync('画像 1 件の spec を用意してある', () => placeSpec(validSpec()))

    const result = await whenStep('相対パスの out_path で evidence_create を呼ぶ', async () => callEvidenceCreate({ input_path: specPath, out_path: 'out/evidence.xlsx' }))

    thenStepSync('invalid-path のエラーで、該当する out_path の指定が invalidPaths に入る', () => {
      expect(structuredOf(result)['kind']).toBe('invalid-path')
      expect(dataOf(result)['invalidPaths']).toEqual(['out_path=out/evidence.xlsx'])
    })
  })

  it('spec が存在しないときは input-not-found で返す', async () => {
    await explains('`evidence_create` ツールの仕様ファイルの検証のテストです。`input_path` で存在しないファイルを指定した場合に、`input-not-found` のエラーを返し、本文が結果の `detail` と一致することを確認します。')
    const missing = givenStepSync('存在しない spec のパスがある', () => workDirectory('no-such.json'))
    const result = await whenStep('存在しない spec で evidence_create を呼ぶ', async () => callEvidenceCreate({ input_path: missing }))
    const structured = structuredOf(result)

    thenStepSync('input-not-found のエラーが返り、reason は含まれない', () => {
      expect(result.isError).toBe(true)
      expect(structured).toMatchObject({
        event: 'evidence.create.error',
        kind: 'input-not-found',
      })
      expect(structured).not.toHaveProperty('reason')
    })
    thenStepSync('本文が detail と一致する', () => {
      expect(sentenceOf(result)).not.toBe('')
      expect(sentenceOf(result)).toBe(structured['detail'])
    })
  })

  it('spec が JSON として破損しているときは invalid-json', async () => {
    await explains('`evidence_create` ツールの仕様ファイルの検証のテストです。JSON として不正なファイルを指定した場合に、`invalid-json` のエラーを返すことを確認します。')
    const specPath = givenStepSync('JSON として不正な spec を置いてある', () => {
      const specPath = workDirectory('broken.json')
      writeFileSync(specPath, '{ "title": ', 'utf8')
      return specPath
    })

    const result = await whenStep('不正な JSON の spec で evidence_create を呼ぶ', async () => callEvidenceCreate({ input_path: specPath }))

    thenStepSync('invalid-json のエラーが返る', () => {
      expect(result.isError).toBe(true)
      expect(structuredOf(result)['kind']).toBe('invalid-json')
    })
  })

  it('spec の検証で失敗するときは invalid-spec', async () => {
    await explains('`evidence_create` ツールの仕様の内容の検証のテストです。`title` が空で `items` も空の仕様を渡した場合に、`invalid-spec` のエラーを返すことを確認します。')
    const specPath = givenStepSync('title と items が空の spec を置いてある', () => placeSpec({ title: '', items: [] }))

    const result = await whenStep('内容の不正な spec で evidence_create を呼ぶ', async () => callEvidenceCreate({ input_path: specPath }))

    thenStepSync('invalid-spec のエラーが返る', () => {
      expect(result.isError).toBe(true)
      expect(structuredOf(result)['kind']).toBe('invalid-spec')
    })
  })

  it('有効な画像が 1 件も無いときは no-valid-images', async () => {
    await explains('`evidence_create` ツールの画像の検証のテストです。仕様に含まれる画像がすべて存在しない場合に、`no-valid-images` のエラーを返すことを確認します。')
    const specPath = givenStepSync('存在しない画像だけを持つ spec を置いてある', () => placeSpec({
      title: '画像なし',
      createdDate: '2026-08-26',
      items: [{ imagePath: workDirectory('missing.png') }],
    }))

    const result = await whenStep('画像がすべて欠けた spec で evidence_create を呼ぶ', async () => callEvidenceCreate({
      input_path: specPath,
      out_path: workDirectory('evidence.xlsx'),
    }))

    thenStepSync('no-valid-images のエラーが返る', () => {
      expect(result.isError).toBe(true)
      expect(structuredOf(result)['kind']).toBe('no-valid-images')
    })
  })

  it('成功の結果に、入れ物の項目と、捕捉した出力の stdout / stderr・log を載せない', async () => {
    await explains('`evidence_create` ツールの成功時の結果の形のテストです。成功した場合に、結果が `annotations`・`event`・`items`・`logs`・`outPath`・`skipped` の 6 項目だけを持ち、標準出力などの捕捉した出力を含まないことを確認します。')
    const specPath = givenStepSync('画像 1 件の spec を用意してある', () => placeSpec(validSpec()))

    const structured = await whenStep('evidence_create を呼んで結果の項目を取り出す', async () => structuredOf(await callEvidenceCreate({ input_path: specPath })))

    thenStepSync('結果の項目名が 6 つだけになる', () => {
      expect(Object.keys(structured).toSorted(compareStrings)).toEqual(['annotations', 'event', 'items', 'logs', 'outPath', 'skipped'])
    })
  })
})

function placeEvidence(spec: Readonly<Record<string, unknown>>): { input: string, out: string } {
  return { input: placeSpec(spec), out: workDirectory('e.xlsx') }
}

function callEvidence(input: string, out: string): Promise<CallToolResult> {
  return callEvidenceCreate({ input_path: input, out_path: out })
}

describe('evidence_create の文面確認', () => {
  afterEach(() => {
    vi.doUnmock('@pecot/text-rules')
    vi.resetModules()
  })

  it('title に違反がある場合は、text-violation で失敗し、xlsx を書き出さない', async () => {
    await explains('`title` が文章規則に違反する入力を、`evidence_create` に渡した場合のテストです。`text-violation` の失敗になり、違反の項目として `title` が返され、xlsx が作成されないことを確認します。')
    const { input, out } = givenStepSync('title が違反する入力を置いてある', () => placeEvidence({
      title: HYPE,
      createdDate: '2026-10-28',
      items: [{ imagePath: placePng('a.png'), caption: CLEAN }],
    }))

    const result = await whenStep('evidence_create で入力を変換する', async () => await callEvidence(input, out))

    thenStepSync('text-violation の失敗になり、文面とイベントが返る', () => {
      const structured = structuredOf(result)
      expect(result.isError).toBe(true)
      expect(structured['kind']).toBe('text-violation')
      expect(sentenceOf(result)).toContain(VIOLATION_MESSAGE_1)
      expect(dataOf(result)['event']).toBe('evidence.create.error')
      expect(structuredOf(result)['kind']).toBe('text-violation')
    })
    thenStepSync('違反の項目が title だけになる', () => {
      expect(violationsOf(result).map(v => [v['item'], v['ruleId'], v['text']])).toStrictEqual([
        ['title', HYPE_ID, HYPE],
      ])
    })
    thenStepSync('xlsx が作られない', () => {
      expect(existsSync(out)).toBe(false)
    })
  })

  it('title、caption、callout の 3 項目の違反を、すべて返す', async () => {
    await explains('`title`、`caption`、注釈の `callout` のすべてが違反する入力を、`evidence_create` に渡した場合のテストです。3 項目の違反がすべて返され、xlsx が作成されないことを確認します。')
    const { input, out } = givenStepSync('title・caption・callout が違反する入力を置いてある', () => placeEvidence({
      title: HYPE,
      createdDate: '2026-10-28',
      items: [{
        imagePath: placePng('a.png'),
        caption: HYPE_2,
        annotations: [
          { type: 'highlight', box: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 } },
          { type: 'callout', text: HYPE_3, anchor: { x: 0.5, y: 0.5 } },
        ],
      }],
    }))

    const result = await whenStep('evidence_create で入力を変換する', async () => await callEvidence(input, out))

    thenStepSync('3 項目の違反がすべて返る', () => {
      expect(sentenceOf(result)).toContain(VIOLATION_MESSAGE_3)
      expect(violationsOf(result).map(v => v['item'])).toStrictEqual([
        'title',
        'items[0].caption',
        'items[0].annotations[1].text',
      ])
    })
    thenStepSync('xlsx が作られない', () => {
      expect(existsSync(out)).toBe(false)
    })
  })

  it('入力の spec は書き換えない', async () => {
    await explains('`title` に違反がある入力を、`evidence_create` に渡した場合のテストです。`text-violation` の失敗になり、入力の spec ファイルの内容が変更されないことを確認します。')
    const { input, out } = givenStepSync('title が違反する入力を置いてある', () => placeEvidence({
      title: HYPE,
      createdDate: '2026-10-28',
      items: [{ imagePath: placePng('a.png') }],
    }))
    const before = givenStepSync('変換の前の spec を読んである', () => readFileSync(input, 'utf8'))

    const result = await whenStep('evidence_create で入力を変換する', async () => await callEvidence(input, out))

    thenStepSync('text-violation の失敗になる', () => {
      expect(structuredOf(result)['kind']).toBe('text-violation')
    })
    thenStepSync('spec の内容が変わらない', () => {
      expect(readFileSync(input, 'utf8')).toBe(before)
    })
  })

  it('文章規則の確認自体が失敗した場合は、text-lint-failed で失敗し、xlsx を書き出さない', async () => {
    await explains('文章規則の確認が失敗する場合の、`evidence_create` のテストです。`text-lint-failed` の失敗になり、`detail` に失敗の原因が含まれ、xlsx が作成されないことを確認します。')
    givenStepSync('lintText が失敗する差し替えを用意してある', () => {
      vi.doMock('@pecot/text-rules', () => ({
        lintText: () => Promise.reject(new Error('辞書を読めません')),
      }))
    })
    const { input, out } = givenStepSync('違反の無い入力を置いてある', () => placeEvidence({
      title: CLEAN,
      createdDate: '2026-10-28',
      items: [{ imagePath: placePng('a.png'), caption: CLEAN }],
    }))

    const result = await whenStep('文面確認が失敗する状態で evidence_create を呼ぶ', async () => await callEvidence(input, out))

    thenStepSync('text-lint-failed の失敗になり、原因が返る', () => {
      expect(structuredOf(result)['kind']).toBe('text-lint-failed')
      expect(String(dataOf(result)['detail'])).toContain('辞書を読めません')
    })
    thenStepSync('xlsx が作られない', () => {
      expect(existsSync(out)).toBe(false)
    })
  })
})

describe('止める場所ごとの規則名の一致', () => {
  it('evidence_create に禁止文を渡すと、ほかの止める場所と同じ 3 つの規則名を返す', async () => {
    await explains('禁止された表現を含む `title` を、`evidence_create` に渡した場合のテストです。返された違反の規則名が、ほかの確認の場所と同じ 3 つになることを確認します。')
    const { input, out } = givenStepSync('禁止された表現の title を持つ入力を置いてある', () => placeEvidence({
      title: PARITY_TEXT,
      createdDate: '2026-10-28',
      items: [{ imagePath: placePng('a.png') }],
    }))

    const result = await whenStep('evidence_create で入力を変換する', async () => await callEvidence(input, out))

    thenStepSync('違反の規則名の集合が 3 つの規則名と一致する', () => {
      expect(ruleIdsOf(violationsOf(result))).toStrictEqual(PARITY_RULES)
    })
  })
})

describe('取り消し済みの呼び出し', () => {
  it('evidence_create の呼び出しが取り消されていると、ファイルを作成しない', async () => {
    await explains('`evidence_create` の呼び出しの取り消しのテストです。取り消し済みの呼び出しを処理した場合に、結果のファイルを作成しないことを確認します。')
    const { input, output } = givenStepSync('有効な入力と、まだ存在しない出力先がある', () => {
      const imagePath = placePng('01-login.png')
      const input = placeSpec({ title: 'ログイン', createdDate: '2026-12-24', items: [{ imagePath, caption: 'ログイン画面' }] })
      return { input, output: workDirectory('login.xlsx') }
    })

    const result = await whenStep('取り消し済みの呼び出しとしてツールを実行する', async () => await evidenceCreateDefinition.handler({ input_path: input, out_path: output }, CANCELLED))

    thenStepSync('取り消しのエラーになり、出力先にファイルが存在しない', () => {
      expect(result.isError).toBe(true)
      expect(JSON.stringify(result.structuredContent)).toContain('abort')
      expect(existsSync(output)).toBe(false)
    })
  })
})
