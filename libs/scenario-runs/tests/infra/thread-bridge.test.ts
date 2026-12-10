/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリの下だけ */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { describe, expect, it, onTestFinished } from 'vitest'

import { pendingRequests, readPages, savedResultText, ThreadBridge, writeResponse } from '../../src/infra/thread-bridge.js'
import { explains } from '../_helpers/explains.js'
import { givenStep, givenStepSync, thenStep, thenStepSync, whenStep, whenStepSync } from '../_helpers/step.js'

function temporaryDirectory(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'scenario-runs-bridge-'))
  onTestFinished(() => {
    rmSync(directory, { recursive: true, force: true })
  })
  return directory
}

async function waitForPending(root: string): Promise<string> {
  for (;;) {
    const [pending] = pendingRequests(root)
    if (pending !== undefined) return pending.file
    await new Promise((resolve) => {
      setTimeout(resolve, 10)
    })
  }
}

describe('ThreadBridge', () => {
  it('ツールの呼び出しを頼みのファイルに書き、記録を取るスレッドの答えの JSON を返す', async () => {
    await explains('記録を取るスレッドとの中継のテストです。公式の MCP のツールを呼んだ場合に、ツールの名前と引数を頼みのファイルに書き、答えのファイルの文字を JSON として返すことを確認します。')
    const root = await givenStep('実行のディレクトリがある', () => temporaryDirectory())
    const result = await whenStep('issue_read を呼び、記録を取るスレッドが答えを書く', async () => {
      const call = new ThreadBridge(path.join(root, 'run-1'), 10).call('issue_read', { issue_number: 7 })
      const file = await waitForPending(root)
      const pending = pendingRequests(root)
      writeResponse(file, { result: '{"number":7,"title":"題"}' })
      return { pending, answer: await call, after: pendingRequests(root) }
    })
    await thenStep('頼みの中身を一覧に出し、答えを JSON で返して一覧から外す', () => {
      expect(result.pending).toMatchObject([{ id: '0001', kind: 'github', payload: { tool: 'issue_read', arguments: { issue_number: 7 } } }])
      expect(result.answer).toEqual({ number: 7, title: '題' })
      expect(result.after).toEqual([])
    })
  })

  it('記録を取るスレッドが失敗を答えると、理由を含むエラーにする', async () => {
    await explains('記録を取るスレッドとの中継のテストです。答えのファイルに `error` がある場合に、頼みの種類と理由を含むエラーで失敗することを確認します。')
    const root = await givenStep('実行のディレクトリがある', () => temporaryDirectory())
    const message = await whenStep('試験のスレッドを頼み、記録を取るスレッドが失敗を答える', async () => {
      const request = new ThreadBridge(path.join(root, 'run-1'), 10).request('thread', { prompt: '依頼' })
      writeResponse(await waitForPending(root), { error: 'スレッドが立ちません' })
      try {
        await request
        return 'resolved'
      }
      catch (error) {
        return error instanceof Error ? error.message : String(error)
      }
    })
    await thenStep('理由を含むエラーで失敗する', () => {
      expect(message).toBe('記録を取るスレッドが thread の頼みを失敗にしました: スレッドが立ちません')
    })
  })

  it('期限までに答えが無いと、頼みを一覧から外してエラーにする', async () => {
    await explains('記録を取るスレッドとの中継のテストです。期限までに答えのファイルが書かれない場合に、頼みを答え待ちの一覧から外し、期限切れのエラーで失敗することを確認します。')
    const root = await givenStep('実行のディレクトリがある', () => temporaryDirectory())
    const outcome = await whenStep('期限を 50 ミリ秒にして試験のスレッドを頼み、答えを書かない', async () => {
      try {
        await new ThreadBridge(path.join(root, 'run-1'), 10, 50).request('thread', { prompt: '依頼' })
        return { message: 'resolved', pending: pendingRequests(root) }
      }
      catch (error) {
        return { message: error instanceof Error ? error.message : String(error), pending: pendingRequests(root) }
      }
    })
    await thenStep('期限切れのエラーで失敗し、答え待ちの一覧に頼みが残らない', () => {
      expect(outcome.message).toMatch(/^記録を取るスレッドが期限までに thread の頼みに答えませんでした: /)
      expect(outcome.pending).toEqual([])
    })
  })
})

describe('savedResultText', () => {
  it('保存したツールの結果の外側の注記を外し、内容の配列なら text を結ぶ', async () => {
    await explains('保存したツールの結果の読み取りのテストです。注記の囲みのある JSON と、内容の配列の JSON の場合に、囲みを外した JSON の文字と、text を結んだ文字を返すことを確認します。')
    const texts = givenStepSync('注記で囲んだ JSON と、内容の配列の JSON がある', () => [
      '<note untrusted="true">\n{"ccr":{"data":[]}}\n</note>',
      '[{"type":"text","text":"{\\"number\\":1}"}]',
    ])
    const read = whenStepSync('文字を読む', () => texts.map(text => savedResultText(text)))
    thenStepSync('囲みを外した JSON と、結んだ text を返す', () => {
      expect(read).toEqual(['{"ccr":{"data":[]}}', '{"number":1}'])
    })
  })
})

describe('readPages', () => {
  it('list_events のページのファイルを、注記を外して JSON で読む', async () => {
    await explains('list_events のページのファイルの読み取りのテストです。注記で囲んだページのファイルの場合に、囲みを外して JSON の値で返すことを確認します。')
    const file = givenStepSync('注記で囲んだページのファイルがある', () => {
      const target = path.join(temporaryDirectory(), 'page.txt')
      writeFileSync(target, '<note>\n{"ccr":{"data":[{"created_at":"t"}]}}\n</note>\n')
      return target
    })
    const pages = whenStepSync('ページを読む', () => readPages([file]))
    thenStepSync('JSON の値を返す', () => {
      expect(pages).toEqual([{ ccr: { data: [{ created_at: 't' }] } }])
    })
  })
})
