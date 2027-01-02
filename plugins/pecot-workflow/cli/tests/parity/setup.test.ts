/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは createSandbox が作った一時 root 配下のみ */
import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { attachOutput } from '../../../../../tools/living-docs/src/vitest/attach.js'
import { compareStrings } from './baseline.js'
import { parseScenario } from './scenario.js'
import type { Sandbox } from './setup.js'
import { baseEnvironment, createSandbox, destroySandbox, pluginRoot } from './setup.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

testFeature('LIVING_DOCS-COMMAND-TEST_RUN')

const sandboxes: Sandbox[] = []

function make(yaml: string): Sandbox {
  const sandbox = createSandbox(parseScenario('pr-show-ok', `id: pr-show-ok\ntool: pr_show\n${yaml}`))
  sandboxes.push(sandbox)
  return sandbox
}

function run(sandbox: Sandbox, command: string, arguments_: readonly string[]): string {
  const stdout = execFileSync(command, arguments_, { cwd: sandbox.repositoryDirectory, env: baseEnvironment(sandbox), encoding: 'utf8' })
  attachOutput([command, ...arguments_].join(' '), 0, stdout, '')
  return stdout
}

afterEach(() => {
  for (const sandbox of sandboxes.splice(0)) destroySandbox(sandbox)
})

// 例外を投げる処理を実行し、投げられた値を返す。投げなければ undefined を返す。
function captureError(action: () => unknown): unknown {
  try {
    action()
  }
  catch (error: unknown) {
    return error
  }
  return undefined
}

describe('createSandbox', () => {
  it('origin は git@host:owner/repo.git の形で、ssh のテストダブル経由で ベアリポジトリに届く', async () => {
    await explains('サンドボックスのリポジトリの作成のテストです。`origin` の URL が `git@ghes.example.com:o/r.git` の形になり、ブランチとコミットが指定どおりで、push と fetch が成功することを確認します。')
    const sandbox = givenStepSync('owner・name・branch と追加のブランチ・コミットを指定したサンドボックスがある', () => make(`setup:
  repo:
    owner: o
    name: r
    branch: feat/1
    branches: [{ name: develop }]
    commits: [{ message: second, files: { a.txt: A } }]
`))
    const observed = whenStepSync('リモートとブランチを調べる', () => ({
      url: run(sandbox, 'git', ['remote', 'get-url', 'origin']).trim(),
      references: run(sandbox, 'git', ['ls-remote', 'origin']).split('\n').filter(Boolean).map(line => line.split('\t', 2)[1] ?? '').toSorted(compareStrings),
      current: run(sandbox, 'git', ['branch', '--show-current']).trim(),
      log: run(sandbox, 'git', ['log', '--format=%s', 'origin/main']).trim().split('\n'),
      head: run(sandbox, 'git', ['rev-parse', '--abbrev-ref', 'origin/HEAD']).trim(),
    }))
    // push・fetch も通る
    whenStepSync('push と fetch を動かす', () => {
      run(sandbox, 'git', ['push', '-q', 'origin', 'feat/1'])
      run(sandbox, 'git', ['fetch', '-q', 'origin'])
    })
    thenStepSync('origin の URL・ブランチ・ログが指定どおりになっている', () => {
      expect(observed.url).toBe('git@ghes.example.com:o/r.git')
      expect(observed.references).toEqual(['HEAD', 'refs/heads/develop', 'refs/heads/main'])
      expect(observed.current).toBe('feat/1')
      expect(observed.log).toEqual(['second', 'initial commit'])
      expect(observed.head).toBe('origin/main')
    })
  })

  it('同じ入力ならコミットの SHA が同じになる', async () => {
    await explains('コミットの再現性のテストです。同じ入力でサンドボックスを 2 回作成した場合に、`HEAD` のコミットの SHA が一致することを確認します。')
    const yaml = givenStepSync('コミットを 1 つ持つシナリオの入力がある', () => 'setup:\n  repo:\n    commits: [{ message: m, files: { a.txt: A } }]\n')
    const [first, second] = whenStepSync('同じ入力でサンドボックスを 2 回作り、HEAD の SHA を調べる', () => [
      run(make(yaml), 'git', ['rev-parse', 'HEAD']),
      run(make(yaml), 'git', ['rev-parse', 'HEAD']),
    ])
    thenStepSync('2 回の SHA が同じになっている', () => {
      expect(first).toBe(second)
    })
  })

  it('files はコミットせず作業ツリーに配置し、symlink も配置できる。data はデータ用のディレクトリに配置する', async () => {
    await explains('サンドボックスのファイル配置のテストです。`files` がコミットされず作業ツリーに置かれ（symlink を含む）、`data` がデータ用のディレクトリに置かれることを確認します。')
    const sandbox = givenStepSync('files に通常のファイルと symlink、data に設定ファイルを指定したサンドボックスがある', () => make(`setup:
  repo:
    files: { .pecot/state/flag: on, link: { symlink: .pecot/state/flag } }
  data: { config/hosts.json: "{}" }
`))
    const observed = whenStepSync('配置したファイルを調べる', () => ({
      flag: readFileSync(path.join(sandbox.repositoryDirectory, '.pecot/state/flag'), 'utf8'),
      symlink: lstatSync(path.join(sandbox.repositoryDirectory, 'link')).isSymbolicLink(),
      hosts: readFileSync(path.join(sandbox.dataDirectory, 'config/hosts.json'), 'utf8'),
      status: run(sandbox, 'git', ['status', '--porcelain']).trim(),
    }))
    thenStepSync('files は作業ツリーに置かれてコミットされず、data はデータ用のディレクトリに置かれる', () => {
      expect(observed.flag).toBe('on')
      expect(observed.symlink).toBe(true)
      expect(observed.hosts).toBe('{}')
      expect(observed.status).toBe('?? link')
    })
  })

  it('gh のスタブは、token を指定すると auth token で返し、指定しないと終了コード 1 で終了する', async () => {
    await explains('`gh` コマンドのテストダブルのテストです。`token` を指定した場合は `gh auth token` がその値を出力し、指定しない場合は失敗（終了コード 1）になることを確認します。')
    const { withToken, without } = givenStepSync('token ありと token なしのサンドボックスがある', () => ({ withToken: make('setup:\n  gh: { token: abc }\n'), without: make('') }))
    const observed = whenStepSync('それぞれで gh auth token を動かす', () => ({
      token: run(withToken, 'gh', ['auth', 'token']).trim(),
      failure: captureError(() => run(without, 'gh', ['auth', 'token'])),
    }))
    thenStepSync('token ありでは token を返し、token なしでは失敗する', () => {
      expect(observed.token).toBe('abc')
      expect(observed.failure).toBeInstanceOf(Error)
    })
  })

  it('雛形に依存せず、info/exclude は固定の内容になり、hooks ディレクトリは作成されない', async () => {
    await explains('サンドボックスの git 設定のテストです。`.git/info/exclude` が固定の内容で、作業リポジトリとリモートの両方に `hooks` ディレクトリが存在しないことを確認します。')
    const sandbox = givenStepSync('既定の設定のサンドボックスがある', () => make(''))
    const observed = whenStepSync('exclude と hooks を調べる', () => ({
      exclude: readFileSync(path.join(sandbox.repositoryDirectory, '.git/info/exclude'), 'utf8'),
      hooks: existsSync(path.join(sandbox.repositoryDirectory, '.git/hooks')),
      remoteHooks: existsSync(path.join(sandbox.root, 'remotes/acme/demo.git/hooks')),
    }))
    thenStepSync('exclude が固定の内容で、hooks ディレクトリが存在しない', () => {
      expect(observed.exclude).toBe('# parity fixed exclude\n')
      expect(observed.hooks).toBe(false)
      expect(observed.remoteHooks).toBe(false)
    })
  })

  it('ブランチごとにコミットを作成して push し、HEAD は指定したブランチのままになる', async () => {
    await explains('ブランチ指定つきのサンドボックスの作成のテストです。`release` ブランチに積んだコミットが `origin/release` に push され、現在のブランチは `feat/1` のままで、そのファイルが作業ツリーに存在しないことを確認します。')
    const sandbox = givenStepSync('release ブランチにコミットを積み、現在のブランチを feat/1 にしたサンドボックスがある', () => make(`setup:
  repo:
    branch: feat/1
    branches:
      - name: release
        commits: [{ message: on release, files: { r.txt: R } }]
      - name: feat/1
`))
    const observed = whenStepSync('ブランチのログと HEAD を調べる', () => ({
      release: run(sandbox, 'git', ['log', '--format=%s', 'origin/release']).trim().split('\n'),
      feature: run(sandbox, 'git', ['log', '--format=%s', 'origin/feat/1']).trim(),
      current: run(sandbox, 'git', ['branch', '--show-current']).trim(),
      file: existsSync(path.join(sandbox.repositoryDirectory, 'r.txt')),
    }))
    thenStepSync('release のコミットが push され、現在のブランチは feat/1 のままで、そのファイルは作業ツリーに無い', () => {
      expect(observed.release).toEqual(['on release', 'initial commit'])
      expect(observed.feature).toBe('initial commit')
      expect(observed.current).toBe('feat/1')
      expect(observed.file).toBe(false)
    })
  })

  it('タグは at で指定したブランチか HEAD に付き、push: true のタグだけ origin にも送られる', async () => {
    await explains('タグの作成のテストです。`at` を省略したタグは `main` に、`at: release` のタグは `release` に付き、`push: true` のタグだけが `origin` に存在することを確認します。')
    const sandbox = givenStepSync('push: true のタグと、at: release のタグを指定したサンドボックスがある', () => make(`setup:
  repo:
    branches: [{ name: release, commits: [{ message: m, files: { r.txt: R } }] }]
    tags:
      - { name: v0.1.0, push: true }
      - { name: v0.2.0, at: release }
`))
    const observed = whenStepSync('タグの指す先とリモートのタグを調べる', () => ({
      tag1: run(sandbox, 'git', ['rev-parse', 'v0.1.0']).trim(),
      main: run(sandbox, 'git', ['rev-parse', 'main']).trim(),
      tag2: run(sandbox, 'git', ['rev-parse', 'v0.2.0']).trim(),
      release: run(sandbox, 'git', ['rev-parse', 'release']).trim(),
      remote: run(sandbox, 'git', ['ls-remote', '--tags', 'origin']),
    }))
    thenStepSync('タグが指定した先に付き、push: true のタグだけ origin に存在する', () => {
      expect(observed.tag1).toBe(observed.main)
      expect(observed.tag2).toBe(observed.release)
      expect(observed.remote).toContain('refs/tags/v0.1.0')
      expect(observed.remote).not.toContain('refs/tags/v0.2.0')
    })
  })

  it('一時ディレクトリがリポジトリの中にあっても、親のディレクトリをたどって実際のリポジトリを参照しない', async () => {
    await explains('サンドボックスの分離のテストです。`TMPDIR` をリポジトリ内に指定しても、親のディレクトリをたどった実際のリポジトリを `git rev-parse` が参照せず、失敗することを確認します。')
    const previous = process.env['TMPDIR']
    const outer = path.join(pluginRoot, '..', '..', '.pecot', 'work', '1314')
    mkdirSync(outer, { recursive: true })
    process.env['TMPDIR'] = outer
    try {
      const sandbox = givenStepSync('TMPDIR がリポジトリの中を指し、その下にサンドボックスがある', () => make(''))
      // home は作業リポと並ぶ一時 root の下。親をたどれば実リポに当たるが、ceiling で止まる
      const failure = whenStepSync('サンドボックスの home で git rev-parse --show-toplevel を動かす', () => captureError(() => execFileSync('git', ['rev-parse', '--show-toplevel'], {
        cwd: path.join(sandbox.root, 'home'),
        env: baseEnvironment(sandbox),
        stdio: 'pipe',
      })))
      thenStepSync('サンドボックスは TMPDIR の下にあり、実際のリポジトリを参照せず失敗する', () => {
        expect(sandbox.root.startsWith(realpathSync(outer))).toBe(true)
        expect(failure).toBeInstanceOf(Error)
      })
    }
    finally {
      if (previous === undefined) delete process.env['TMPDIR']
      else process.env['TMPDIR'] = previous
    }
  })

  it('作成の途中で失敗した場合は、一時ディレクトリを削除して例外を再送出する', async () => {
    await explains('サンドボックスの作成に失敗した場合のテストです。存在しない ref にタグを付ける指定で例外が発生し、一時ディレクトリが削除されて空になることを確認します。')
    const previous = process.env['TMPDIR']
    const outer = path.join(pluginRoot, '..', '..', '.pecot', 'work', '1314', 'A-fail')
    rmSync(outer, { recursive: true, force: true })
    mkdirSync(outer, { recursive: true })
    process.env['TMPDIR'] = outer
    try {
      // tags の at が存在しない ref なので git tag が失敗する
      const yaml = givenStepSync('TMPDIR が空のディレクトリを指し、存在しない ref にタグを付けるシナリオの入力がある', () => 'setup:\n  repo:\n    tags: [{ name: v1, at: no-such-ref }]\n')
      const observed = whenStepSync('サンドボックスを作る', () => ({
        failure: captureError(() => make(yaml)),
        remaining: readdirSync(outer),
      }))
      thenStepSync('例外が発生し、一時ディレクトリが空になる', () => {
        expect(observed.failure).toBeInstanceOf(Error)
        expect(observed.remaining).toEqual([])
      })
    }
    finally {
      if (previous === undefined) delete process.env['TMPDIR']
      else process.env['TMPDIR'] = previous
      rmSync(outer, { recursive: true, force: true })
    }
  })

  it('destroySandbox を呼ぶと、一時ディレクトリが削除される', async () => {
    await explains('サンドボックスの削除のテストです。`destroySandbox` を呼ぶと、一時ディレクトリが存在しなくなることを確認します。')
    const sandbox = givenStepSync('サンドボックスがある', () => createSandbox(parseScenario('pr-show-ok', 'id: pr-show-ok\ntool: pr_show\n')))
    const wasCreated = whenStepSync('存在を調べてから、destroySandbox を呼ぶ', () => {
      const wasPresent = existsSync(sandbox.root)
      destroySandbox(sandbox)
      return wasPresent
    })
    thenStepSync('削除前は存在し、削除後は存在しない', () => {
      expect(wasCreated).toBe(true)
      expect(existsSync(sandbox.root)).toBe(false)
    })
  })
})
