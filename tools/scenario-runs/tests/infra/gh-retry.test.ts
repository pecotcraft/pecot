/**
@module-tag component-integration
*/
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { describe, expect, it } from 'vitest'

import { installFakeExecutable } from '../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import { installRetryingGh, runRetryingGh } from '../../src/infra/gh-retry.js'
import type { GhRunner } from '../../src/infra/github-requests.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

testFeature('SCENARIO_RUNS-ALL-RELIABILITY')

const TAG = 'pecot-tools-v1.2.3'
const VIEW = ['release', 'view', TAG, '-R', 'a/b']
const DISPATCH = ['workflow', 'run', 'publish-npm.yml', '-f', `tag=${TAG}`, '--ref', TAG, '-R', 'a/b']
const SERVER_ERROR = 'HTTP 502: Server Error (https://api.github.com/repos/a/b)\n'

function noWait(): void {
  // テストでは待たない
}

interface FakeGh {
  readonly run: GhRunner
  readonly calls: string[]
  /**
  publish-npm.yml の実行の表示名
  */
  readonly runs: string[]
}

// 常に同じ結果を返す gh のテストダブル。
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- Buffer は mutable
function fixed(done: ReturnType<GhRunner>): GhRunner {
  return () => done
}

// 実行の一覧の読み取りにだけ 401 を返す gh のテストダブル。
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- 呼び出しを記録する
function withoutRunList(calls: string[], done: ReturnType<GhRunner>): GhRunner {
  return (arguments_) => {
    if (arguments_[0] === 'api') return { status: 1, stdout: Buffer.from(''), stderr: 'gh: Bad credentials (HTTP 401)\n' }
    calls.push(arguments_.slice(0, 2).join(' '))
    return done
  }
}

// gh のテストダブル。最初の 1 回だけ、起動の前か後に 502 を返す
function fakeGh(fault?: 'before' | 'after', runs: string[] = []): FakeGh {
  const calls: string[] = []
  let remaining = fault
  return {
    calls,
    runs,
    run: (arguments_) => {
      if (arguments_[0] === 'api') return { status: 0, stdout: Buffer.from(JSON.stringify({ workflow_runs: runs.map((title, index) => ({ id: index + 1, display_title: title })) })), stderr: '' }
      calls.push(arguments_.slice(0, 2).join(' '))
      const current = remaining
      remaining = undefined
      if (current !== 'before' && arguments_[0] === 'workflow') runs.push(`publish-npm ${TAG}`)
      return current === undefined ? { status: 0, stdout: Buffer.from('out\n'), stderr: 'note\n' } : { status: 1, stdout: Buffer.from('partial\n'), stderr: SERVER_ERROR }
    },
  }
}

describe('runRetryingGh', () => {
  it('gh release view に 502 が 1 回返ると、もう一度実行した出力を返す', async () => {
    await explains('gh を実行し直す関数のテストです。GitHub の一時的なエラーの後に同じコマンドを実行し、成功した実行の出力だけを返すことを確認します。')
    const gh = givenStepSync('1 回目だけ 502 で失敗する gh がある', () => fakeGh('before'))
    const output = whenStepSync('runRetryingGh を呼び出す', () => runRetryingGh(VIEW, { run: gh.run, sleep: noWait }))
    thenStepSync('2 回実行し、2 回目の出力を返す', () => {
      expect(gh.calls).toEqual(['release view', 'release view'])
      expect(output).toEqual({ status: 0, stdout: Buffer.from('out\n'), stderr: 'note\n' })
    })
  })

  it('gh が一時的でないエラーで失敗すると、実物と同じ出力と終了コードを返す', async () => {
    await explains('gh を実行し直す関数のテストです。失敗の終了コード・標準出力・標準エラー出力を、変更せずに返すことを確認します。')
    const failure = { status: 4, stdout: Buffer.from('partial\n'), stderr: 'release not found\n' }
    const run = givenStepSync('終了コード 4 で失敗する gh がある', (): GhRunner => fixed(failure))
    const output = whenStepSync('runRetryingGh を呼び出す', () => runRetryingGh(VIEW, { run, sleep: noWait }))
    thenStepSync('実物の結果を返す', () => {
      expect(output).toEqual(failure)
    })
  })

  it('gh を起動できないと、理由を標準エラー出力に返し、終了コード 127 で失敗する', async () => {
    await explains('gh を実行し直す関数のテストです。PATH に gh が無いときも、シェルと同じ終了コードで失敗することを確認します。')
    // eslint-disable-next-line unicorn/no-null -- 起動できないとき、spawnSync は status に null を返す
    const run = givenStepSync('起動できない gh がある', (): GhRunner => fixed({ status: null, stdout: Buffer.from(''), stderr: '', error: new Error('spawn gh ENOENT') }))
    const output = whenStepSync('runRetryingGh を呼び出す', () => runRetryingGh(VIEW, { run, sleep: noWait }))
    thenStepSync('終了コード 127 と理由を返す', () => {
      expect(output.status).toBe(127)
      expect(output.stderr).toContain('spawn gh ENOENT')
    })
  })

  it.each<{ readonly case: string, readonly fault: 'before' | 'after', readonly expected: number }>([
    { case: '起動の前', fault: 'before', expected: 2 },
    { case: '起動の完了の後', fault: 'after', expected: 1 },
  ])('ワークフローの $case に 502 が返ると、新しい実行を 1 つだけ作成する', async ({ fault, expected }) => {
    await explains('gh を実行し直す関数のテストです。ワークフローの起動を再送する前に実行の一覧を読み、同じタグの実行を重ねて作成しないことを確認します。')
    const gh = givenStepSync('前からある同じ表示名の実行を返す gh を用意する', () => fakeGh(fault, [`publish-npm ${TAG}`]))
    const output = whenStepSync('ワークフローを起動する', () => runRetryingGh(DISPATCH, { run: gh.run, sleep: noWait }))
    thenStepSync('成功し、新しい実行が 1 つだけになる', () => {
      expect(output.status).toBe(0)
      expect(gh.calls).toHaveLength(expected)
      expect(gh.runs).toHaveLength(2)
    })
  })

  it.each([
    { case: '成功', done: { status: 0, stdout: Buffer.from('created\n'), stderr: '' } },
    { case: '502', done: { status: 1, stdout: Buffer.from(''), stderr: SERVER_ERROR } },
  ])('ワークフローの起動の前に実行の一覧を読めないと、gh を 1 回だけ実行し、$case の結果をそのまま返す', async ({ done }) => {
    await explains('gh を実行し直す関数のテストです。起動が完了したかを確認できないときは、実行を重ねて作成しないよう、起動を再送しないことを確認します。')
    const calls: string[] = []
    const run = givenStepSync('実行の一覧の読み取りに 401 を返す gh がある', () => withoutRunList(calls, done))
    const output = whenStepSync('ワークフローを起動する', () => runRetryingGh(DISPATCH, { run, sleep: noWait }))
    thenStepSync('1 回だけ実行し、実物の結果を返す', () => {
      expect(calls).toEqual(['workflow run'])
      expect(output).toEqual(done)
    })
  })
})

describe('installRetryingGh', () => {
  it('配置した gh は、PATH の後ろにある実物の gh を実行する', async () => {
    await explains('gh の代わりに実行するコマンドを配置する関数のテストです。配置した gh が自身を呼び出さずに、実物の引数と出力を中継することを確認します。')
    const { directory, real } = givenStepSync('実物の gh と、配置した gh がある', () => {
      const root = mkdtempSync(path.join(tmpdir(), 'gh-retry-'))
      const folders = { directory: path.join(root, 'retry'), real: path.join(root, 'real') }
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- テストの一時ディレクトリの中
      mkdirSync(folders.directory)
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- テストの一時ディレクトリの中
      mkdirSync(folders.real)
      installFakeExecutable(folders.real, 'gh', 'printf \'%s|\' "$@"\n')
      installRetryingGh(folders.directory)
      return folders
    })
    const output = whenStepSync('PATH の先頭の gh を実行する', () => execFileSync('gh', ['release', 'view', 'a b'], { encoding: 'utf8', env: { ...process.env, PATH: [directory, real, process.env['PATH'] ?? ''].join(path.delimiter) } }))
    thenStepSync('実物の出力を返す', () => {
      expect(output).toBe('release|view|a b|')
    })
  })
})
