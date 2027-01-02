/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時ディレクトリ配下のみ */
// github-ops の pr-attach を確かめる。gh は PATH の先頭のテストダブルで、引数・cwd・環境・cwd のファイルを記録する。
import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import { useIsolatedEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { waits } from '../../../../../libs/workflow-core/tests/_helpers/fake-delay.js'
import { installFakeExecutable, readFakeCalls } from '../../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import type { ResponseRule } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { makeTemporaryDirectory } from '../../../../../libs/workflow-core/tests/_helpers/temporary.js'
import { explains } from '../../_helpers/explains.js'
import { testFeature } from '../../_helpers/test-feature.js'
import { givenStep, givenStepSync, thenStep, whenStep } from '../../_helpers/step.js'
import { verifies } from '../../_helpers/verifies.js'
import { requestLabels, restRule } from '../../_helpers/github-rules.js'
import { callOperation, startOperation, writesOf } from '../../_helpers/github-ops-case.js'
import { blob, commitAt, deleted, file, matchingReferences, opsBranches, treeOf } from '../../_helpers/ops-branch-rules.js'
import type { OpsResult } from '../../_helpers/github-ops-case.js'

testFeature('PA-ACTION-GITHUB_OPS')

useIsolatedEnvironment()

const REPO = '/repos/acme/demo'
const BRANCH = 'pecot-attach/k3v9q2xa'
const HEAD = 'c'.repeat(40)
const ATTACH_TOKEN = 'github_pat_attach'

interface FakeGh {
  readonly bin: string
  /**
  gh のテストダブルが記録した cwd・GH_TOKEN・GH_HOST・GH_REPO と、cwd のファイルの中身
  */
  readonly seen: () => Readonly<Record<string, string>>
}

interface FakeGhOptions {
  readonly stderr?: string
  readonly exitCode?: number
  readonly body?: string
  readonly viewExitCode?: number
  /**
  添付に失敗する画像の名前。省くと、exitCode がすべての添付の終了コードになる
  */
  readonly failing?: string
  /**
  api rate_limit の出力。省くと、レート制限の残りがある
  */
  readonly rateLimit?: string
  /**
  1 回目の pr edit だけを失敗させる。attached なら、失敗の前に本文の参照を URL に置き換える
  */
  readonly failsOnce?: 'attached' | 'not-attached'
}

// gh のテストダブル。api はレート制限の残りを、pr view は body を出す。pr edit は記録を gh.seen に書き、stderr と終了コードを決める
function fakeGh(options: FakeGhOptions = {}): FakeGh {
  const bin = makeTemporaryDirectory('pecot-attach-gh-')
  const seenFile = path.join(bin, 'gh.seen')
  const bodyFile = path.join(bin, 'gh.body')
  writeFileSync(bodyFile, `${options.body ?? '![shot](./shot.png)'}\n`)
  installFakeExecutable(bin, 'gh', [
    `if [ "$1" = api ]; then ${options.rateLimit ?? `printf '%s' '{"resources":{"core":{"remaining":5000,"reset":1800000000},"graphql":{"remaining":5000,"reset":1800000000}}}'`}; exit; fi`,
    `if [ "$2" = view ]; then cat '${bodyFile}'; printf '%s' '${options.viewExitCode === undefined ? '' : options.stderr ?? ''}' >&2; exit ${String(options.viewExitCode ?? 0)}; fi`,
    String.raw`{ printf 'cwd=%s\n' "$PWD"; printf 'token=%s\n' "$GH_TOKEN"; printf 'host=%s\n' "$GH_HOST"; printf 'repo=%s\n' "$GH_REPO"; for f in *; do printf 'file:%s=%s\n' "$f" "$(cat "$f")"; done; } > '${seenFile}'`,
    ...options.failing === undefined ? [] : [`case "$*" in *'./${options.failing}'*) ;; *) exit 0 ;; esac`],
    ...options.failsOnce === undefined ? [] : [`if [ -e '${bin}/retried' ]; then exit 0; fi; : > '${bin}/retried'`],
    ...options.failsOnce === 'attached' ? [`echo '![shot](https://github.com/user-attachments/assets/1)' > '${bodyFile}'`] : [],
    `printf '%s' '${options.stderr ?? ''}' >&2`,
    `exit ${String(options.exitCode ?? 0)}`,
    '',
  ].join('\n'))
  return {
    bin,
    seen: () => Object.fromEntries(readFileSync(seenFile, 'utf8').split('\n').filter(line => line !== '').map((line) => {
      const at = line.indexOf('=')
      return [line.slice(0, at), line.slice(at + 1)]
    })),
  }
}

// PR の本文の読み取りと、画像の添付の呼び出し。レート制限の残りの取得を含めない
function pullRequestCallsOf(gh: Readonly<FakeGh>): readonly (readonly string[])[] {
  return readFakeCalls(gh.bin, 'gh').filter(call => call[0] === 'pr')
}

// 画像を添付する呼び出しの、PR の番号の後の引数
function editsOf(gh: Readonly<FakeGh>): readonly (readonly string[])[] {
  return readFakeCalls(gh.bin, 'gh').filter(call => call[1] === 'edit').map(call => call.slice(3))
}

const TWO_IMAGES = [...opsBranches([[BRANCH, HEAD]], []), treeOf(HEAD, [file('before.png', 'b1'), file('after.png', 'b2')]), blob('b1', 'PNG-A'), blob('b2', 'PNG-B')]
const LIMITED = 'error: GitHub API rate limit reached; the remaining requests were not sent; re-run this job after '

interface AttachRun {
  readonly result: OpsResult
  readonly runnerTemporary: string
}

async function attach(rules: readonly ResponseRule[], gh: Readonly<FakeGh>, options: { readonly attachToken?: string, readonly branch?: string, readonly runnerTemporary?: string, readonly attempt?: string } = {}): Promise<AttachRun> {
  const runnerTemporary = givenStepSync('RUNNER_TEMP に使う一時ディレクトリを作成する', () => realpathSync(makeTemporaryDirectory('pecot-runner-temp-')))
  const setup = {
    environment: { RUNNER_TEMP: options.runnerTemporary ?? runnerTemporary, GITHUB_RUN_ATTEMPT: options.attempt ?? '1' },
    inputs: { 'attach-token': options.attachToken ?? ATTACH_TOKEN },
    path: gh.bin,
  }
  const github = await givenStep('一時ブランチの応答を返す GitHub のテストダブルを起動する', async () => await startOperation(rules, setup))
  const result = await whenStep('pr-attach を呼び出す', async () => await callOperation('pr-attach', { pr: 12, branch: options.branch ?? BRANCH }, github, setup))
  return { result, runnerTemporary }
}

const UPLOAD_RETRIES: readonly { readonly name: string, readonly failsOnce: 'attached' | 'not-attached', readonly body: string, readonly code: number, readonly edits: number }[] = [
  { name: '本文に参照が残っていると、添付を 1 回だけ再送する', failsOnce: 'not-attached', body: '![shot](./shot.png)', code: 0, edits: 2 },
  { name: '本文の参照が URL に置き換わっていると、添付を再送せずに成功する', failsOnce: 'attached', body: '![shot](./shot.png)', code: 0, edits: 1 },
  { name: '最初から本文に参照が無かった画像は、再送せずに失敗する', failsOnce: 'not-attached', body: '概要', code: 1, edits: 1 },
]

describe('github ops', () => {
  it('pr-attach を呼ぶと、ブランチの画像を置いたディレクトリで attach-token の gh を起こし、ブランチを消す', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-16')
    await explains('`pr-attach` のテストです。一時ブランチの画像を `RUNNER_TEMP` の下に書き、そのディレクトリで `gh pr edit --attach` を起こします。gh に `attach-token` を渡し、ブランチを消すことを確認します。')
    const gh = givenStepSync('gh のテストダブルを作成する', () => fakeGh())
    const rules = [...opsBranches([[BRANCH, HEAD]], []), treeOf(HEAD, [file('shot.png', 'b1'), file('demo.MP4', 'b2')]), blob('b1', 'PNG-A'), blob('b2', 'MP4-B'), deleted(BRANCH)]
    const { result, runnerTemporary } = await attach(rules, gh)
    await thenStep('終了コード 0 で、画像の一覧と消したブランチを返し、gh に attach-token と画像を渡す', () => {
      expect(result.code).toBe(0)
      expect(result.result).toEqual({ pr: 12, files: ['shot.png', 'demo.MP4'], deleted_branches: [BRANCH] })
      expect(readFakeCalls(gh.bin, 'gh')).toEqual([['api', 'rate_limit'], ['pr', 'view', '12', '--json', 'body', '--jq', '.body'], ['pr', 'edit', '12', '--attach', './shot.png'], ['pr', 'edit', '12', '--attach', './demo.MP4']])
      const seen = gh.seen()
      expect(path.dirname(seen['cwd'] ?? '')).toBe(runnerTemporary)
      expect(seen).toMatchObject({ 'token': ATTACH_TOKEN, 'host': 'github.com', 'repo': 'github.com/acme/demo', 'file:shot.png': 'PNG-A', 'file:demo.MP4': 'MP4-B' })
      expect(existsSync(seen['cwd'] ?? '')).toBe(false)
      expect(writesOf(result.github.requests())).toEqual([`DELETE ${REPO}/git/refs/heads/${BRANCH}`])
      expect(result.stdout).not.toContain(ATTACH_TOKEN)
    })
  })

  it('pr-attach を呼ぶと、本文で載せる画像を指すリンクを画像の記法に直した本文を、gh に渡す', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-20')
    await explains('`pr-attach` の本文のテストです。載せる画像の `./<名前>` を指すリンクだけを画像の記法に直し、その本文を `--body-file` で gh に渡すことを確認します。')
    const gh = givenStepSync('gh のテストダブルを作成する', () => fakeGh({ body: 'A [shot](./shot.png) B ![demo](./demo.MP4) C [other](./other.png)' }))
    const rules = [...opsBranches([[BRANCH, HEAD]], []), treeOf(HEAD, [file('shot.png', 'b1'), file('demo.MP4', 'b2')]), blob('b1', 'PNG-A'), blob('b2', 'MP4-B'), deleted(BRANCH)]
    const { result } = await attach(rules, gh)
    await thenStep('終了コード 0 で、画像のリンクだけを画像の記法に直した本文を gh に渡す', () => {
      expect(result.code).toBe(0)
      expect(editsOf(gh)).toEqual([['--body-file', './pecot-attach-body.md', '--attach', './shot.png'], ['--attach', './demo.MP4']])
      expect(gh.seen()['file:pecot-attach-body.md']).toBe('A ![shot](./shot.png) B ![demo](./demo.MP4) C [other](./other.png)')
    })
  })

  it('pr-attach を呼ぶと、渡したブランチのほかの pecot-attach のブランチのうち、24 時間より古いものだけを消す', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-17')
    await explains('`pr-attach` の後片付けのテストです。commit が 25 時間前と 1 時間前の `pecot-attach/` のブランチがある場合に、25 時間前のものと渡したブランチだけを消すことを確認します。')
    const gh = givenStepSync('gh のテストダブルを作成する', () => fakeGh())
    const old = 'pecot-attach/old00001'
    const fresh = 'pecot-attach/new00001'
    const rules = [
      ...opsBranches([[old, 'd'.repeat(40)], [BRANCH, HEAD], [fresh, 'e'.repeat(40)]], []),
      commitAt('d'.repeat(40), 25),
      commitAt('e'.repeat(40), 1),
      deleted(old),
      treeOf(HEAD, [file('shot.png', 'b1')]),
      blob('b1', 'PNG-A'),
      deleted(BRANCH),
    ]
    const { result } = await attach(rules, gh)
    await thenStep('終了コード 0 で、古い pecot-attach のブランチと渡したブランチだけを消す', () => {
      expect(result.code).toBe(0)
      expect(result.result).toMatchObject({ deleted_branches: [old, BRANCH] })
      expect(writesOf(result.github.requests())).toEqual([`DELETE ${REPO}/git/refs/heads/${old}`, `DELETE ${REPO}/git/refs/heads/${BRANCH}`])
    })
  })

  it('pr-attach を呼ぶと、gh pr edit の前と後の変更の要求との間隔を 1 秒ずつ空ける', async () => {
    await explains('`pr-attach` の変更の要求の間隔のテストです。古いブランチの削除・`gh pr edit`・渡したブランチの削除を順に実行する場合に、`gh pr edit` も変更の要求として扱い、それぞれの間に 1 秒待つことを確認します。')
    const gh = givenStepSync('gh のテストダブルを作成する', () => fakeGh())
    const old = 'pecot-attach/old00001'
    const rules = [
      ...opsBranches([[old, 'd'.repeat(40)], [BRANCH, HEAD]], []),
      commitAt('d'.repeat(40), 25),
      deleted(old),
      treeOf(HEAD, [file('shot.png', 'b1')]),
      blob('b1', 'PNG-A'),
      deleted(BRANCH),
    ]
    const { result } = await attach(rules, gh)
    await thenStep('終了コード 0 で、gh pr edit の前と後に 1 秒ずつ待つ', () => {
      expect(result.code).toBe(0)
      expect(waits()).toEqual([1000, 1000])
    })
  })

  it('pr-attach を呼ぶと、pecot-render のブランチのうち 24 時間より古いものも消す', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-17')
    await explains('`pr-attach` の後片付けのテストです。commit が 25 時間前と 1 時間前の `pecot-render/` のブランチがある場合に、25 時間前のものも消すことを確認します。')
    const gh = givenStepSync('gh のテストダブルを作成する', () => fakeGh())
    const old = 'pecot-render/old00001'
    const fresh = 'pecot-render/new00001'
    const rules = [
      ...opsBranches([[BRANCH, HEAD]], [[old, 'd'.repeat(40)], [fresh, 'e'.repeat(40)]]),
      commitAt('d'.repeat(40), 25),
      commitAt('e'.repeat(40), 1),
      deleted(old),
      treeOf(HEAD, [file('shot.png', 'b1')]),
      blob('b1', 'PNG-A'),
      deleted(BRANCH),
    ]
    const { result } = await attach(rules, gh)
    await thenStep('終了コード 0 で、古い pecot-render のブランチと渡したブランチだけを消す', () => {
      expect(result.code).toBe(0)
      expect(result.result).toMatchObject({ deleted_branches: [old, BRANCH] })
      expect(writesOf(result.github.requests())).toEqual([`DELETE ${REPO}/git/refs/heads/${old}`, `DELETE ${REPO}/git/refs/heads/${BRANCH}`])
    })
  })

  it('pr-attach の branch が pecot-attach/ で始まらないと、GitHub を呼ばずに invalid-input を返す', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-19')
    await explains('`pr-attach` の入力のテストです。`pecot-attach/` で始まらないブランチを渡した場合に、GitHub を呼ばず、ブランチを消さずに `invalid-input` を返すことを確認します。')
    const gh = givenStepSync('gh のテストダブルを作成する', () => fakeGh())
    const { result } = await attach([], gh, { branch: 'feat/demo/7' })
    await thenStep('終了コード 1 で、invalid-input を返し、GitHub と gh を呼ばない', () => {
      expect(result.code).toBe(1)
      expect(result.line).toMatchObject({ ok: false, error: { kind: 'invalid-input' } })
      expect(result.github.requests()).toEqual([])
      expect(readFakeCalls(gh.bin, 'gh')).toEqual([])
    })
  })

  it.for([
    { name: '直下にファイルが無い', entries: [], reason: 'has no file' },
    { name: 'サブツリーがある', entries: [file('shot.png', 'b1'), { path: 'nested', type: 'tree', mode: '040000', sha: 'f'.repeat(40) }], reason: 'nested is not a file' },
    { name: '受けない拡張子がある', entries: [file('shot.png', 'b1'), file('notes.txt', 'b3')], reason: 'notes.txt is not one of' },
    { name: '受けない名前がある', entries: [file('my shot.png', 'b1')], reason: 'my shot.png has a name other than' },
    { name: '51 個の画像がある', entries: Array.from({ length: 51 }, (_, index) => file(`shot${String(index)}.png`, `b${String(index)}`)), reason: 'gh attaches at most 50' },
  ])('pr-attach のブランチに $name と、PR を読まずに invalid-input を返し、ブランチを消す', async ({ entries, reason }, context) => {
    await verifies(context, 'PA-GITHUB-OPS-18')
    await explains('`pr-attach` の画像の形のテストです。一時ブランチの直下に載せられないものがある場合に、何も載せず、`invalid-input` を返してブランチを消すことを確認します。')
    const gh = givenStepSync('gh のテストダブルを作成する', () => fakeGh())
    const { result, runnerTemporary } = await attach([...opsBranches([[BRANCH, HEAD]], []), treeOf(HEAD, entries), deleted(BRANCH)], gh)
    await thenStep('終了コード 1 で、invalid-input を返し、PR を読まずにブランチを消す', () => {
      expect(result.code).toBe(1)
      expect(result.line).toMatchObject({ ok: false, error: { kind: 'invalid-input' } })
      expect(result.message).toContain(reason)
      expect(pullRequestCallsOf(gh)).toEqual([])
      expect(readdirSync(runnerTemporary)).toEqual([])
      expect(requestLabels(result.github.requests())).toContain(`DELETE ${REPO}/git/refs/heads/${BRANCH}`)
    })
  })

  it('pr-attach で gh が失敗すると、gh の標準エラーを message に入れた github-api を返し、ブランチを消す', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-18')
    await explains('`pr-attach` の gh の失敗のテストです。gh が 0 以外で終わった場合に、gh の標準エラーを `message` に入れた `github-api` を返し、ブランチを消すことを確認します。')
    const gh = givenStepSync('gh のテストダブルを作成する', () => fakeGh({ stderr: 'failed to upload shot.png: HTTP 404', exitCode: 1 }))
    const { result } = await attach([...opsBranches([[BRANCH, HEAD]], []), treeOf(HEAD, [file('shot.png', 'b1')]), blob('b1', 'PNG-A'), deleted(BRANCH)], gh)
    await thenStep('終了コード 1 で、gh の標準エラーを含む github-api を返し、ブランチを消す', () => {
      expect(result.code).toBe(1)
      expect(result.line).toMatchObject({ ok: false, error: { kind: 'github-api' } })
      expect(result.message).toContain('failed to upload shot.png: HTTP 404')
      expect(writesOf(result.github.requests())).toEqual([`DELETE ${REPO}/git/refs/heads/${BRANCH}`])
    })
  })

  it('pr-attach で attach-token が空だと、gh を起こさずに github-auth を返し、ブランチを消す', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-18')
    await explains('`pr-attach` の token の不足のテストです。`attach-token` が空の場合に、画像を読まず gh も起こさずに `github-auth` を返し、ブランチを消すことを確認します。')
    const gh = givenStepSync('gh のテストダブルを作成する', () => fakeGh())
    const { result } = await attach([...opsBranches([[BRANCH, HEAD]], []), deleted(BRANCH)], gh, { attachToken: '' })
    await thenStep('終了コード 1 で、github-auth を返し、gh を呼ばない', () => {
      expect(result.code).toBe(1)
      expect(result.line).toMatchObject({ ok: false, error: { kind: 'github-auth' } })
      expect(result.message).toContain('PECOT_ATTACH_TOKEN')
      expect(readFakeCalls(gh.bin, 'gh')).toEqual([])
    })
  })

  it('pr-attach で gh pr view が失敗すると、gh pr edit を起こさずに github-api を返し、ブランチを消す', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-18')
    await explains('`pr-attach` の本文の読み取りの失敗のテストです。`gh pr view` が 0 以外で終わった場合に、`gh pr edit` を起こさず、`github-api` を返してブランチを消すことを確認します。')
    const gh = givenStepSync('gh のテストダブルを作成する', () => fakeGh({ stderr: 'HTTP 502: Bad Gateway', viewExitCode: 1 }))
    const { result } = await attach([...opsBranches([[BRANCH, HEAD]], []), treeOf(HEAD, [file('shot.png', 'b1')]), blob('b1', 'PNG-A'), deleted(BRANCH)], gh)
    await thenStep('終了コード 1 で、gh pr view の失敗を含む github-api を返し、ブランチを消す', () => {
      expect(result.code).toBe(1)
      expect(result.line).toMatchObject({ ok: false, error: { kind: 'github-api' } })
      expect(result.message).toContain('gh pr view failed (exit 1): HTTP 502: Bad Gateway')
      expect(readFakeCalls(gh.bin, 'gh').map(call => call[1])).toEqual(['rate_limit', 'view', 'view', 'view', 'view'])
      expect(writesOf(result.github.requests())).toEqual([`DELETE ${REPO}/git/refs/heads/${BRANCH}`])
    })
  })

  it.for([
    { stderr: 'HTTP 401: Bad credentials', exits: { viewExitCode: 1 }, guidance: 'update the secret PECOT_ATTACH_TOKEN' },
    { stderr: 'attaching files requires write access to the repository', exits: { exitCode: 1 }, guidance: 'check the permissions of the personal access token' },
  ])('pr-attach で gh が「$stderr」で失敗すると、PAT の対処を案内する github-auth を返し、ブランチを消す', async ({ stderr, exits, guidance }) => {
    await explains('`pr-attach` の PAT の失敗のテストです。gh が PAT の期限切れか権限の不足で失敗した場合に、`PECOT_ATTACH_TOKEN` の対処を案内する `github-auth` を返すことを確認します。')
    const gh = givenStepSync('gh のテストダブルを作成する', () => fakeGh({ stderr, ...exits }))
    const { result } = await attach([...opsBranches([[BRANCH, HEAD]], []), treeOf(HEAD, [file('shot.png', 'b1')]), blob('b1', 'PNG-A'), deleted(BRANCH)], gh)
    await thenStep('終了コード 1 で、gh の標準エラーと PAT の対処を含む github-auth を返し、ブランチを消す', () => {
      expect(result.code).toBe(1)
      expect(result.line).toMatchObject({ ok: false, error: { kind: 'github-auth' } })
      expect(result.message).toContain(stderr)
      expect(result.message).toContain(guidance)
      expect(writesOf(result.github.requests())).toEqual([`DELETE ${REPO}/git/refs/heads/${BRANCH}`])
    })
  })

  it('pr-attach で RUNNER_TEMP が空だと、画像を読まずに invalid-input を返し、ブランチを消す', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-18')
    await explains('`pr-attach` の実行環境のテストです。`RUNNER_TEMP` が空の場合に、画像を読まず PR も読まずに `invalid-input` を返し、ブランチを消すことを確認します。')
    const gh = givenStepSync('gh のテストダブルを作成する', () => fakeGh())
    const { result } = await attach([...opsBranches([[BRANCH, HEAD]], []), deleted(BRANCH)], gh, { runnerTemporary: '' })
    await thenStep('終了コード 1 で、invalid-input を返し、PR を読まない', () => {
      expect(result.code).toBe(1)
      expect(result.line).toMatchObject({ ok: false, error: { kind: 'invalid-input' } })
      expect(result.message).toContain('RUNNER_TEMP is not set')
      expect(pullRequestCallsOf(gh)).toEqual([])
    })
  })

  it('pr-attach で渡したブランチが無いと、PR を読まずに github-not-found を返す', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-18')
    await explains('`pr-attach` のブランチの不在のテストです。渡した `pecot-attach/` のブランチが存在しない場合に、PR を読まずに `github-not-found` を返すことを確認します。')
    const gh = givenStepSync('gh のテストダブルを作成する', () => fakeGh())
    const { result } = await attach([...opsBranches([], []), deleted(BRANCH)], gh)
    await thenStep('終了コード 1 で、github-not-found を返し、PR を読まない', () => {
      expect(result.code).toBe(1)
      expect(result.line).toMatchObject({ ok: false, error: { kind: 'github-not-found' } })
      expect(result.message).toContain(`branch not found: ${BRANCH}`)
      expect(pullRequestCallsOf(gh)).toEqual([])
    })
  })

  it('pr-attach で古いブランチをほかの実行が先に消していると、消した一覧から外して続ける', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-17')
    await explains('`pr-attach` の後片付けのテストです。24 時間より古いブランチの削除が 422 で断られた場合は、消した一覧から外し、画像を載せて成功を返すことを確認します。')
    const gh = givenStepSync('gh のテストダブルを作成する', () => fakeGh())
    const old = 'pecot-attach/old00001'
    const rules = [
      ...opsBranches([[old, 'd'.repeat(40)], [BRANCH, HEAD]], []),
      commitAt('d'.repeat(40), 25),
      restRule('DELETE', `${REPO}/git/refs/heads/${old}`, 422, { message: 'Reference does not exist' }),
      treeOf(HEAD, [file('shot.png', 'b1')]),
      blob('b1', 'PNG-A'),
      deleted(BRANCH),
    ]
    const { result } = await attach(rules, gh)
    await thenStep('終了コード 0 で、消した一覧から外した result を返す', () => {
      expect(result.code).toBe(0)
      expect(result.result).toMatchObject({ deleted_branches: [BRANCH] })
    })
  })

  it('pr-attach で古いブランチの削除が 422 のほかで断られると、画像を載せずに失敗を返し、渡したブランチを消す', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-18')
    await explains('`pr-attach` の後片付けの失敗のテストです。24 時間より古いブランチの削除が 403 で断られた場合は、PR を読まず `ok: false` を返し、渡したブランチを消すことを確認します。')
    const gh = givenStepSync('gh のテストダブルを作成する', () => fakeGh())
    const old = 'pecot-attach/old00001'
    const rules = [
      matchingReferences('pecot-attach/', [[old, 'd'.repeat(40)], [BRANCH, HEAD]]),
      commitAt('d'.repeat(40), 25),
      restRule('DELETE', `${REPO}/git/refs/heads/${old}`, 403, { message: 'Resource not accessible by integration' }),
      deleted(BRANCH),
    ]
    const { result } = await attach(rules, gh)
    await thenStep('終了コード 1 で、失敗を返し、PR を読まずに渡したブランチを消す', () => {
      expect(result.code).toBe(1)
      expect(result.line).toMatchObject({ ok: false })
      expect(pullRequestCallsOf(gh)).toEqual([])
      expect(requestLabels(result.github.requests())).toContain(`DELETE ${REPO}/git/refs/heads/${BRANCH}`)
    })
  })

  it.for([
    { name: '120 秒の待機を指示する 429', stderr: 'HTTP 429: rate limited; retry after 120 seconds (https://uploads.github.com/x)', time: '2026-11-09T12:02:00Z' },
    { name: '日時まで待機を指示する 429', stderr: 'HTTP 429: rate limited; retry after Mon, 09 Nov 2026 12:05:00 GMT (https://uploads.github.com/x)', time: '2026-11-09T12:05:00Z' },
    { name: '待機の指示の無い 403', stderr: 'HTTP 403: API rate limit exceeded for user ID 1. (https://api.github.com/graphql)', time: '2026-11-09T13:00:00Z' },
  ])('pr-attach で 1 件目の画像の添付に、$name が返ると、残りの画像を添付せずに再実行できる時刻を出力し、ブランチを残す', async ({ stderr, time }) => {
    await explains('`pr-attach` の画像の添付のレート制限のテストです。gh がレート制限のエラーで失敗した場合に、残りの画像を添付せず、ブランチも削除しないことを確認します。再実行できる時刻・残したブランチの名前・gh の標準エラーも出力します。')
    const gh = givenStepSync('画像の添付でレート制限のエラーになる gh のテストダブルを作成し、時計を止める', () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-09T12:00:00Z') })
      return fakeGh({ stderr, exitCode: 1, body: '![before](./before.png) ![after](./after.png)' })
    })
    const { result } = await attach(TWO_IMAGES, gh)
    await thenStep('終了コード 1 で、添付を 1 回だけ呼び出し、時刻とブランチの名前を出力する', () => {
      expect(result.code).toBe(1)
      expect(result.line).toMatchObject({ ok: false, error: { kind: 'github-rate-limit' } })
      expect(result.stderr).toContain(`${LIMITED}${time}`)
      expect(result.stderr.split('\n').some(line => line.startsWith('warning: ') && line.includes(BRANCH))).toBe(true)
      expect(result.stderr).toContain(stderr)
      expect(editsOf(gh)).toEqual([['--attach', './before.png']])
      expect(writesOf(result.github.requests())).toEqual([])
    })
  })

  it('pr-attach で PR の本文の読み取りがレート制限のエラーになると、画像を添付せずに、ブランチを残す', async () => {
    await explains('`pr-attach` の本文の読み取りのレート制限のテストです。`gh pr view` がレート制限のエラーで失敗した場合に、画像を添付せず、ブランチも削除しないことを確認します。')
    const gh = givenStepSync('本文の読み取りでレート制限のエラーになる gh のテストダブルを作成する', () => fakeGh({ stderr: 'GraphQL: API rate limit exceeded for user ID 1.', viewExitCode: 1 }))
    const { result } = await attach(TWO_IMAGES, gh)
    await thenStep('終了コード 1 で、画像を添付せず、ブランチを消さない', () => {
      expect(result.code).toBe(1)
      expect(result.stderr).toContain(LIMITED)
      expect(editsOf(gh)).toEqual([])
      expect(writesOf(result.github.requests())).toEqual([])
    })
  })

  it('pr-attach で 2 件目の画像の添付がレート制限のほかのエラーになると、残りの画像を添付せずに、ブランチを消す', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-18')
    await explains('`pr-attach` の画像の添付の途中の失敗のテストです。レート制限でないエラーの場合は、残りの画像を添付せずに、一時ブランチを削除して失敗を返すことを確認します。')
    const gh = givenStepSync('2 件目の画像の添付で失敗する gh のテストダブルを作成する', () => fakeGh({ stderr: 'HTTP 404: Not Found', exitCode: 1, failing: 'after.png' }))
    const { result } = await attach([...TWO_IMAGES, deleted(BRANCH)], gh)
    await thenStep('終了コード 1 で、github-api を返し、ブランチを消す', () => {
      expect(result.code).toBe(1)
      expect(result.line).toMatchObject({ ok: false, error: { kind: 'github-api' } })
      expect(editsOf(gh)).toHaveLength(2)
      expect(writesOf(result.github.requests())).toEqual([`DELETE ${REPO}/git/refs/heads/${BRANCH}`])
    })
  })

  it.for([
    { api: 'core', name: 'REST API' },
    { api: 'graphql', name: 'GraphQL API' },
  ])('pr-attach で PAT の $name のレート制限の残りが 0 だと、一時ブランチを読まずに失敗し、解除の時刻を出力する', async ({ api }) => {
    await explains('`pr-attach` の PAT のレート制限の残りのテストです。2 つの API のどちらかの残りが 0 の場合に、一時ブランチの読み取りも画像の添付も実行せず、解除の時刻を出力することを確認します。')
    const gh = givenStepSync('残りが 0 の PAT を使用する gh のテストダブルを作成する', () => {
      const resources = { core: { remaining: 5000, reset: 1 }, graphql: { remaining: 5000, reset: 1 }, [api]: { remaining: 0, reset: Date.parse('2026-11-09T12:30:00Z') / 1000 } }
      return fakeGh({ rateLimit: `printf '%s' '${JSON.stringify({ resources })}'` })
    })
    const { result } = await attach([], gh)
    await thenStep('終了コード 1 で、解除の時刻を出力し、レート制限の残りのほかを読まない', () => {
      expect(result.code).toBe(1)
      expect(result.stderr).toContain(`${LIMITED}2026-11-09T12:30:00Z`)
      expect(readFakeCalls(gh.bin, 'gh')).toEqual([['api', 'rate_limit']])
      expect(requestLabels(result.github.requests())).toEqual(['GET /rate_limit'])
    })
  })

  it('pr-attach で PAT のレート制限の残りを読めないと、画像の添付を続ける', async () => {
    await explains('`pr-attach` の PAT のレート制限の残りのテストです。レート制限が無効の GitHub Enterprise Server は 404 を返すので、残りを読めない場合は、画像を添付することを確認します。')
    const gh = givenStepSync('残りの取得が 404 になる gh のテストダブルを作成する', () => fakeGh({ rateLimit: `echo 'gh: Rate limiting is not enabled. (HTTP 404)' >&2; exit 1` }))
    const { result } = await attach([...TWO_IMAGES, deleted(BRANCH)], gh)
    await thenStep('終了コード 0 で、2 件の画像を添付する', () => {
      expect(result.code).toBe(0)
      expect(editsOf(gh)).toHaveLength(2)
    })
  })

  it('pr-attach の再実行で、本文に参照がある画像だけを添付し、ほかの画像の名前を警告する', async () => {
    await explains('`pr-attach` の再実行のテストです。`GITHUB_RUN_ATTEMPT` が 2 の場合に、本文の `./<名前>` の参照がある画像だけを添付し、添付しない画像の名前を warning の行に出力することを確認します。')
    const gh = givenStepSync('1 件の画像の参照が残る本文を返す gh のテストダブルを作成する', () => fakeGh({ body: '![before](https://github.com/user-attachments/assets/1) ![after](./after.png)' }))
    const { result } = await attach([...TWO_IMAGES, deleted(BRANCH)], gh, { attempt: '2' })
    await thenStep('終了コード 0 で、参照のある画像だけを添付し、ブランチを消す', () => {
      expect(result.code).toBe(0)
      expect(result.result).toMatchObject({ files: ['after.png'], deleted_branches: [BRANCH] })
      expect(editsOf(gh)).toEqual([['--attach', './after.png']])
      expect(result.stderr).toMatch(/^warning: .*before\.png/mu)
    })
  })

  it('pr-attach の再実行で、本文に画像の参照が無いと、画像を添付せずに、ブランチを消す', async () => {
    await explains('`pr-attach` の再実行のテストです。すべての画像を添付した後に停止した場合は、画像を重複して添付せず、残っている一時ブランチを削除することを確認します。')
    const gh = givenStepSync('画像の参照の無い本文を返す gh のテストダブルを作成する', () => fakeGh({ body: '変更の説明です。' }))
    const { result } = await attach([...TWO_IMAGES, deleted(BRANCH)], gh, { attempt: '2' })
    await thenStep('終了コード 0 で、gh pr edit を呼び出さず、ブランチを消す', () => {
      expect(result.code).toBe(0)
      expect(result.result).toMatchObject({ files: [], deleted_branches: [BRANCH] })
      expect(editsOf(gh)).toEqual([])
      expect(writesOf(result.github.requests())).toEqual([`DELETE ${REPO}/git/refs/heads/${BRANCH}`])
    })
  })

  it.for(UPLOAD_RETRIES)('pr-attach で画像の添付に 502 が返り、$name', async ({ failsOnce, body, code, edits }) => {
    await explains('`pr-attach` の画像の添付の再送のテストです。`gh pr edit` に 502 が返った場合に、PR の本文の参照から添付の完了を判定し、画像が重複しないように再送を決めることを確認します。')
    const gh = givenStepSync('1 回目の添付だけが 502 で失敗する gh のテストダブルを作成する', () => fakeGh({ stderr: 'HTTP 502: Bad Gateway (https://api.github.com/graphql)', exitCode: 1, failsOnce, body }))
    const { result } = await attach([...opsBranches([[BRANCH, HEAD]], []), treeOf(HEAD, [file('shot.png', 'b1')]), blob('b1', 'PNG-A'), deleted(BRANCH)], gh)
    await thenStep('終了コードと、添付の呼び出しの回数が合う', () => {
      expect(result.code).toBe(code)
      expect(editsOf(gh)).toHaveLength(edits)
    })
  })
})
