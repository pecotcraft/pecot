/**
@module-tag component-integration
*/
import { describe, expect, it } from 'vitest'

import { retryGitRemote } from '../../src/infra/git-remote.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'
import { thrownMessage } from '../_helpers/thrown.js'

testFeature('SCENARIO_RUNS-ALL-RELIABILITY')

function noWait(): void {
  // テストでは待たない
}

// execFileSync と同じく、標準エラー出力を stderr に持つ例外を 1 回だけ送出する。
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- 呼び出しを記録する
function failingOnce(calls: string[], stderr: string): () => string {
  return () => {
    calls.push('git')
    if (calls.length === 1) throw Object.assign(new Error('Command failed: git'), { stderr: Buffer.from(stderr) })
    return 'ok'
  }
}

describe('retryGitRemote', () => {
  it.each([
    { case: 'GitHub の 503', stderr: 'fatal: unable to access \'https://github.com/a/b.git/\': The requested URL returned error: 503' },
    { case: '途中で切れた応答', stderr: 'fatal: early EOF' },
    { case: '相手からの切断', stderr: 'fatal: the remote end hung up unexpectedly' },
    { case: '予期しない切断', stderr: 'fetch-pack: unexpected disconnect while reading sideband packet' },
    { case: '名前解決の失敗', stderr: 'fatal: unable to access \'https://github.com/a/b.git/\': Could not resolve host: github.com' },
    { case: '接続の失敗', stderr: 'fatal: unable to access \'https://github.com/a/b.git/\': Failed to connect to github.com port 443' },
  ])('$case で git が 1 回失敗すると、もう一度実行して結果を返す', async ({ stderr }) => {
    await explains('git clone と git push を実行し直す関数のテストです。GitHub の一時的なエラーで失敗した git を、もう一度実行することを確認します。')
    const calls: string[] = []
    const run = givenStepSync('1 回目だけ失敗する git がある', () => failingOnce(calls, stderr))
    const value = whenStepSync('retryGitRemote を呼び出す', () => retryGitRemote(run, noWait))
    thenStepSync('2 回実行し、2 回目の結果を返す', () => {
      expect(calls).toHaveLength(2)
      expect(value).toBe('ok')
    })
  })

  it.each([
    { case: 'リポジトリが無いエラー', stderr: 'remote: Repository not found.' },
    { case: '404', stderr: 'fatal: unable to access \'https://github.com/a/b.git/\': The requested URL returned error: 404' },
    { case: 'push の拒否', stderr: '! [rejected] main -> main (non-fast-forward)' },
  ])('$case で git が失敗すると、実行し直さずに失敗する', async ({ stderr }) => {
    await explains('git clone と git push を実行し直す関数のテストです。一時的でないエラーで失敗した git を、1 回だけ実行することを確認します。')
    const calls: string[] = []
    const run = givenStepSync('一時的でないエラーで失敗する git がある', () => failingOnce(calls, stderr))
    const message = whenStepSync('retryGitRemote を呼び出す', () => thrownMessage(() => retryGitRemote(run, noWait)))
    thenStepSync('1 回だけ実行し、git の失敗を送出する', () => {
      expect(calls).toHaveLength(1)
      expect(message).toBe('Command failed: git')
    })
  })
})
