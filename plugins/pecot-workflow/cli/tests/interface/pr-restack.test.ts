/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時 root 配下のみ */
// pr_restack（PW-PR-RESTACK-*）を、ツールをプロセス内で呼んで確かめる。
// GitHub は読まず、公式の読み取りの結果を reads に渡す。git は一時リポ（origin は bare）で、実際の git を動かす。
import { chmodSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import { useIsolatedEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { callToolOnce } from '../_helpers/mcp-client.js'
import type { ToolOutcome } from '../_helpers/mcp-client.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStep, givenStepSync, stepSync, thenStepSync, whenStep, whenStepSync } from '../_helpers/step.js'
import { lines, stateFile } from '../_helpers/workspace-inspect.js'
import { AMBIGUOUS_MESSAGE, ambiguousWorkspaceFiles, NO_ACTIVE_FILES, SECOND_PROJECT } from '../_helpers/project-selection.js'
import { openWorkspace } from '../_helpers/workspace.js'
import type { ConfigOptions, Workspace } from '../_helpers/workspace.js'
import { TOOLS } from '../../src/commands/registry.js'
import { PUSH_TIMEOUT_MILLISECONDS } from '@pecot/workflow-core/infra/git.js'

testFeature('PW-MCP-PR_RESTACK')

useIsolatedEnvironment()

function installHook(workspace: Readonly<Workspace>, name: string, script: string): string {
  const hooks = path.resolve(workspace.directory, workspace.git(['rev-parse', '--git-path', 'hooks']).trim())
  mkdirSync(hooks, { recursive: true })
  const hook = path.join(hooks, name)
  writeFileSync(hook, script)
  chmodSync(hook, 0o755)
  return hook
}

// 30 秒かかる pre-push のフックを置き、そのパスを返す。時間切れの後にすぐ返らないと、テストの時間切れで落ちる
function installSlowPrePush(workspace: Readonly<Workspace>): string {
  return installHook(workspace, 'pre-push', '#!/bin/sh\nexec sleep 30\n')
}

// 親ブランチは Issue #11 の feat/demo/11、子ブランチは Issue #12 の feat/demo/12
const BOTTOM = 'feat/demo/10'
const LOWER = 'feat/demo/11'
const UPPER = 'feat/demo/12'
const BASE_FILE = stateFile('.pecot-base')
const PROGRESS_FILE = stateFile('.pecot-restack')

type LowerState = 'OPEN' | 'MERGED' | 'CLOSED' | undefined

function branchEnd(name: string): Record<string, unknown> {
  return { ref: name, repo: { full_name: 'acme/demo' } }
}

// list_pull_requests（head acme:feat/demo/11）の結果。親 PR は #20 で、undefined なら PR は無い
function lowerPullRequests(state: LowerState, headSha?: string): readonly Record<string, unknown>[] {
  if (state === undefined) return []
  return [{
    number: 20,
    state: state === 'OPEN' ? 'open' : 'closed',
    ...state === 'MERGED' && { merged_at: '2026-11-01T00:00:00Z' },
    html_url: 'https://ghes.example.com/acme/demo/pull/20',
    head: { ...branchEnd(LOWER), ...headSha !== undefined && { sha: headSha } },
    base: branchEnd('main'),
  }]
}

const FOREIGN_REBASE = `a rebase that pr_restack did not start is in progress\n  finish it with: ${['git', 'rebase', '--continue'].join(' ')}\n  or go back to the position before it: ${['git', 'rebase', '--abort'].join(' ')}\n  then call pr_restack`

const UPPER_BODY = 'upper\n\nCloses #12'

// pull_request_read（method get）の結果。既定は、main に向き Closes #12 を持つ、子ブランチの開いた PR #21
function upperPullRequest(extra: Readonly<Record<string, unknown>> = {}): Record<string, unknown> {
  return { number: 21, title: 'feat: #12 upper', body: UPPER_BODY, state: 'open', draft: false, merged: false, html_url: 'https://ghes.example.com/acme/demo/pull/21', head: { ref: UPPER }, base: { ref: 'main' }, ...extra }
}

const RELINK_REASON = 'GitHub links the closing Issues of PR #21 only when its body is saved while the PR goes to main: call update_pull_request for PR #21, passing its body unchanged'
// 本文が Issue を閉じない子 PR の読み取り。開発ブランチへスタックし直したとき、relink と warning は出ない
const NO_RELINK = { reads: { pull_request: upperPullRequest({ body: 'upper' }) } }
const RELINK_WARNING = `${UPPER} is now on main: pass the open PR of the branch as reads.pull_request (pull_request_read, method get) to learn whether its body must be saved again to link its closing Issues`

// 作業リポジトリごとの親 PR の状態。pr_restack を呼ぶ補助が、reads.pull_requests に入れて渡す
const lowerStates = new WeakMap<Readonly<Workspace>, LowerState>()
// 作業リポジトリごとの、親 PR の head のコミット
const lowerHeads = new WeakMap<Readonly<Workspace>, string>()

function withReads(workspace: Readonly<Workspace>, arguments_: Readonly<Record<string, unknown>>): Record<string, unknown> {
  if (!lowerStates.has(workspace)) return { ...arguments_ }
  const given = typeof arguments_['reads'] === 'object' ? arguments_['reads'] : {}
  return { ...arguments_, reads: { pull_requests: lowerPullRequests(lowerStates.get(workspace), lowerHeads.get(workspace)), ...given } }
}

function restack(workspace: Readonly<Workspace>, arguments_: Readonly<Record<string, unknown>>): ReturnType<Workspace['run']> {
  return workspace.run('pr_restack', withReads(workspace, arguments_))
}

function commitFile(workspace: Readonly<Workspace>, file: string, content: string, message: string): void {
  writeFileSync(path.join(workspace.directory, file), content)
  workspace.git(['add', file])
  workspace.git(['commit', '-m', message])
}

function head(workspace: Readonly<Workspace>, reference = 'HEAD'): string {
  return workspace.git(['rev-parse', reference]).trim()
}

// 1〜20 の行のファイル。changed の行だけを、その文字列に替える
function numbered(changed: Readonly<Record<number, string>>): string {
  return Array.from({ length: 20 }, (_, index) => `${changed[index + 1] ?? String(index + 1)}\n`).join('')
}

// 子ブランチの base の記録を、親ブランチの今の remote の先頭で書く
function recordLowerBase(workspace: Readonly<Workspace>): void {
  const target = path.join(workspace.directory, BASE_FILE)
  mkdirSync(path.dirname(target), { recursive: true })
  const lowerHead = head(workspace, `origin/${LOWER}`)
  lowerHeads.set(workspace, lowerHead)
  writeFileSync(target, `${LOWER} ${lowerHead} acme/demo#11\n`)
}

// 親ブランチから着手した、スタック先の Issue の無い記録を書く
function recordWithoutIssue(workspace: Readonly<Workspace>): void {
  writeFileSync(path.join(workspace.directory, BASE_FILE), `${LOWER} ${head(workspace, `origin/${LOWER}`)}\n`)
  lowerStates.delete(workspace)
}

interface StackedOptions {
  /**
  親 PR の状態。既定は OPEN
  */
  readonly lower?: LowerState
  /**
  false なら、子ブランチを push しない
  */
  readonly isPushed?: boolean
  readonly config?: ConfigOptions | false
  readonly files?: Readonly<Record<string, string>>
}

// main の上に親ブランチ、その上に子ブランチをスタックし、子ブランチを checkout して base の記録を書く
function openStacked(options: Readonly<StackedOptions> = {}): Workspace {
  const workspace = openWorkspace({
    branches: [{ name: LOWER, commits: [{ message: 'lower', files: { 'lower.txt': '1\n' } }] }],
    ...options.config !== undefined && { config: options.config },
    ...options.files !== undefined && { files: options.files },
  })
  workspace.git(['checkout', '-b', UPPER, `origin/${LOWER}`])
  commitFile(workspace, 'upper.txt', 'upper\n', 'upper')
  if (options.isPushed !== false) workspace.git(['push', '-u', 'origin', UPPER])
  recordLowerBase(workspace)
  lowerStates.set(workspace, 'lower' in options ? options.lower : 'OPEN')
  return workspace
}

// 追跡参照を記録の位置へ戻し、fetch が追跡参照を更新した直後に、親ブランチを remote から削除する
function deleteLowerAfterFetch(workspace: Readonly<Workspace>, recorded: string): void {
  const remoteDirectory = workspace.remoteGit(['rev-parse', '--absolute-git-dir']).trim()
  workspace.git(['update-ref', `refs/remotes/origin/${LOWER}`, recorded])
  installHook(workspace, 'reference-transaction', `#!/bin/sh
[ "$1" = committed ] && grep -q 'refs/remotes/origin/${LOWER}$' && git --git-dir='${remoteDirectory}' update-ref -d 'refs/heads/${LOWER}'
exit 0
`)
}

// 別のブランチでコミットを作り、origin の target へ push して、子ブランチに戻る
function pushTo(workspace: Readonly<Workspace>, from: string, target: string, file: string, content: string): void {
  workspace.git(['checkout', '-b', `work-${target.replaceAll('/', '-')}`, from])
  commitFile(workspace, file, content, `change ${file}`)
  workspace.git(['push', '--force', 'origin', `HEAD:refs/heads/${target}`])
  workspace.git(['checkout', UPPER])
}

// 親ブランチを squash で main へ入れ、親ブランチを消す
function mergeLower(workspace: Readonly<Workspace>): void {
  pushTo(workspace, 'origin/main', 'main', 'lower.txt', '1\n')
  workspace.remoteGit(['update-ref', '-d', `refs/heads/${LOWER}`])
}

// GitHub がマージの後に行う書き換え。子ブランチのコミットを、新しい main の上に作り直して置き換える
function rewriteUpperOnRemote(workspace: Readonly<Workspace>): void {
  workspace.git(['fetch', 'origin'])
  workspace.git(['checkout', '-b', 'rewritten', 'origin/main'])
  workspace.git(['cherry-pick', UPPER])
  workspace.git(['commit', '--amend', '--no-edit', '--date', '2001-01-01T00:00:00Z'])
  workspace.git(['push', '--force', 'origin', `HEAD:refs/heads/${UPPER}`])
  workspace.git(['checkout', UPPER])
}

function preReceiveHook(workspace: Readonly<Workspace>): string {
  return path.join(workspace.remoteGit(['rev-parse', '--absolute-git-dir']).trim(), 'hooks', 'pre-receive')
}

// origin への push を、すべて拒む
function rejectPushes(workspace: Readonly<Workspace>): void {
  const hook = preReceiveHook(workspace)
  mkdirSync(path.dirname(hook), { recursive: true })
  writeFileSync(hook, '#!/bin/sh\nexit 1\n')
  chmodSync(hook, 0o755)
}

function allowPushes(workspace: Readonly<Workspace>): void {
  rmSync(preReceiveHook(workspace))
}

// origin/main の上で lower.txt を content にしたコミットを作り、origin の target へ force push する
function pushLowerFileOnMain(workspace: Readonly<Workspace>, target: string, content: string): void {
  workspace.git(['checkout', '--detach', 'origin/main'])
  commitFile(workspace, 'lower.txt', content, `lower ${content.trim()}`)
  workspace.git(['push', '--force', 'origin', `HEAD:refs/heads/${target}`])
  workspace.git(['checkout', UPPER])
}

// 親ブランチを、main の上の別のコミットに書き換える
function rewriteLower(workspace: Readonly<Workspace>, content: string): void {
  pushLowerFileOnMain(workspace, LOWER, content)
}

// push を拒ませて打ち、手元だけがスタックし直された形にしてから、push を許す
async function restackLocallyOnly(workspace: Readonly<Workspace>): Promise<void> {
  rejectPushes(workspace)
  const rejected = await restack(workspace, {})
  stepSync('push が拒まれたことを確かめる', () => {
    expect(lines(rejected.stderr)[0]).toMatch(/^error: push was rejected: /u)
  })
  allowPushes(workspace)
}

// HEAD の reflog のうち、rebase が書いた項目の数。rebase は、コミットを作り直さずに済んでも項目を書く
function rebaseEntries(workspace: Readonly<Workspace>): number {
  return lines(workspace.git(['reflog', '--format=%gs', 'HEAD'])).filter(line => line.startsWith('rebase')).length
}

function subjectsBetween(workspace: Readonly<Workspace>, from: string, to: string): readonly string[] {
  return lines(workspace.git(['log', '--format=%s', `${from}..${to}`]))
}

// 親ブランチと子ブランチが同じファイルを足して、スタックし直しが衝突する形にする
function makeConflict(workspace: Readonly<Workspace>): void {
  pushTo(workspace, `origin/${LOWER}`, LOWER, 'upper.txt', 'lower\n')
}

// openTwoCommitStack の親ブランチの先頭。remote のブランチを削除しても残る、手元のブランチ
const LOWER_TIP = 'lower-tip'

// first.txt を変更する 2 件と second.txt を変更する 2 件の commit を持つ親ブランチに、子ブランチをスタックする。親ブランチは remote に無い
function openTwoCommitStack(): Workspace {
  const workspace = openWorkspace({
    branches: [{ name: LOWER, commits: ['first', 'second'].flatMap(name => [
      { message: `${name} 1`, files: { [`${name}.txt`]: '1\n' } },
      { message: `${name} 2`, files: { [`${name}.txt`]: '1\n2\n' } },
    ]) }],
  })
  workspace.git(['branch', '--no-track', LOWER_TIP, `origin/${LOWER}`])
  workspace.git(['checkout', '-b', UPPER, `origin/${LOWER}`])
  commitFile(workspace, 'upper.txt', 'upper\n', 'upper')
  workspace.git(['push', '-u', 'origin', UPPER])
  recordLowerBase(workspace)
  workspace.remoteGit(['update-ref', '-d', `refs/heads/${LOWER}`])
  return workspace
}

// files を変更した 1 つのコミットを、squash マージの結果として main に追加する
function squashOnMain(workspace: Readonly<Workspace>, files: Readonly<Record<string, string>>): void {
  workspace.git(['fetch', 'origin', 'main'])
  workspace.git(['checkout', '--detach', 'origin/main'])
  for (const [file, content] of Object.entries(files)) writeFileSync(path.join(workspace.directory, file), content)
  workspace.git(['add', ...Object.keys(files)])
  workspace.git(['commit', '-m', 'squash'])
  workspace.git(['push', 'origin', 'HEAD:refs/heads/main'])
  workspace.git(['checkout', UPPER])
}

interface MergedPullRequestOptions {
  readonly number: number
  readonly sha: string | undefined
  /**
  既定は親ブランチ
  */
  readonly branch?: string
  readonly mergedAt?: string
}

// main へマージされた PR の、list_pull_requests の結果
function mergedPullRequest({ number, sha, branch = LOWER, mergedAt = '2026-11-01T00:00:00Z' }: Readonly<MergedPullRequestOptions>): Record<string, unknown> {
  return {
    number,
    state: 'closed',
    merged_at: mergedAt,
    html_url: `https://ghes.example.com/acme/demo/pull/${String(number)}`,
    head: { ...branchEnd(branch), ...sha !== undefined && { sha } },
    base: branchEnd('main'),
  }
}

function withPullRequests(...pullRequests: readonly Readonly<Record<string, unknown>>[]): Record<string, unknown> {
  return { reads: { pull_requests: pullRequests, pull_request: upperPullRequest({ body: 'upper' }) } }
}

function detailOf(outcome: Readonly<ToolOutcome>): string {
  const detail = outcome.structured['detail']
  return typeof detail === 'string' ? detail : ''
}

async function callTool(workspace: Readonly<Workspace>, arguments_: Readonly<Record<string, unknown>>): Promise<ToolOutcome> {
  const previous = process.cwd()
  process.chdir(workspace.directory)
  try {
    return await callToolOnce(TOOLS, 'pr_restack', withReads(workspace, arguments_))
  }
  finally {
    process.chdir(previous)
  }
}

describe('pr_restack', () => {
  it('親ブランチの直しが子ブランチの変更の近くに入ってからマージされても、GitHub が書き換えた子ブランチへ合わせる', async () => {
    await explains('親ブランチの修正が、子ブランチの変更の近くへ入ってからマージされた場合の、`pr_restack` のテストです。GitHub が書き換えた子ブランチへ合わせ、`synced` の行を出力することを確認します。')
    const workspace = givenStepSync('リポジトリがある', () => openWorkspace({
      branches: [{ name: LOWER, commits: [{ message: 'lower', files: { 'f.txt': numbered({ 2: 'lower' }) } }] }],
    }))
    givenStepSync('親 PR がマージ済みで子ブランチが積まれている', () => {
      lowerStates.set(workspace, 'MERGED')
      workspace.git(['checkout', '-b', UPPER, `origin/${LOWER}`])
      commitFile(workspace, 'f.txt', numbered({ 2: 'lower', 8: 'upper' }), 'upper')
      workspace.git(['push', '-u', 'origin', UPPER])
      recordLowerBase(workspace)
    })
    givenStepSync('remote に別の内容が push されている', () => {
      // 親ブランチの直し（5 行目）は、子ブランチの変更（8 行目）の前後 3 行に入る
      pushTo(workspace, 'origin/main', 'main', 'f.txt', numbered({ 2: 'lower', 5: 'fixed' }))
    })
    givenStepSync('親ブランチが remote から消えている', () => {
      workspace.remoteGit(['update-ref', '-d', `refs/heads/${LOWER}`])
    })
    givenStepSync('GitHub が子ブランチを書き換えている', () => {
      rewriteUpperOnRemote(workspace)
    })
    const rewritten = givenStepSync('子ブランチの remote の位置を控えている', () => workspace.remoteGit(['rev-parse', UPPER]).trim())
    const result = await whenStep('子 PR の読み取りを渡して pr_restack を呼ぶ', () => restack(workspace, { reads: { pull_request: upperPullRequest() } }))
    thenStepSync('終了コードと出力・ブランチの位置が期待どおりになっている', () => {
      expect(result).toStrictEqual({ code: 0, stdout: '', stderr: `updated: ${UPPER} synced with origin/${UPPER}\n` })
      expect(head(workspace)).toBe(rewritten)
    })
  })

  it('.active が無くても、対象のリポを含む設定が 1 つならその設定で確かめる', async () => {
    await explains('`.active` が存在しない場合の、`pr_restack` のテストです。対象のリポジトリを含む設定が 1 つだけのときに、その設定を使って確認できることを確認します。')
    const workspace = givenStepSync('有効な設定の無いスタックがある', () => openStacked({ lower: 'OPEN', files: NO_ACTIVE_FILES }))
    const result = await whenStep('pr_restack を呼ぶ', () => restack(workspace, {}))
    thenStepSync('終了コードと出力が期待どおりになっている', () => {
      expect(result).toStrictEqual({ code: 0, stdout: '', stderr: `unchanged: ${UPPER} is up to date\n` })
    })
  })

  describe('スタックし直し済みの判断', () => {
    it('push が拒まれた後に親ブランチが書き換えられてから打ち直すと、古い親ブランチのコミットを当て直さずにスタックし直す', async () => {
      await explains('push が拒否された後に、親ブランチが書き換えられた場合の、`pr_restack` のテストです。古い親ブランチのコミットを当て直さずに、スタックし直すことを確認します。')
      const workspace = givenStepSync('親 PR の開いたスタックがある', () => openStacked({ lower: 'OPEN' }))
      givenStepSync('remote に別の内容が push されている', () => {
        rewriteLower(workspace, 'first\n')
      })
      await givenStep('手元だけスタックし直された形になっている', async () => {
        await restackLocallyOnly(workspace)
      })
      givenStepSync('remote に別の内容が push されている', () => {
        rewriteLower(workspace, 'second\n')
      })
      const result = await whenStep('pr_restack を呼ぶ', () => restack(workspace, {}))
      thenStepSync('終了コードと出力・ブランチの位置が期待どおりになっている', () => {
        expect(result).toStrictEqual({ code: 0, stdout: '', stderr: `updated: ${UPPER} restacked on ${LOWER}\n` })
        expect(head(workspace, 'HEAD~1')).toBe(head(workspace, `origin/${LOWER}`))
        expect(subjectsBetween(workspace, `origin/${LOWER}`, `origin/${UPPER}`)).toStrictEqual(['upper'])
        expect(workspace.read(BASE_FILE)).toBe(`${LOWER} ${head(workspace, `origin/${LOWER}`)} acme/demo#11`)
      })
    })
  })

  describe('MCP の data', () => {
    describe('MCP の呼び出し', () => {
      it('スタックし直すと、base の記録を新しい base のブランチと位置に書き直す', async () => {
        await explains('MCP の `pr_restack` が、base の記録を書き直すテストです。スタックし直した場合に、記録を新しい base のブランチと位置へ書き直すことを確認します。')
        const workspace = givenStepSync('親 PR の開いたスタックがある', () => openStacked({ lower: 'OPEN' }))
        givenStepSync('親ブランチが進んでいる', () => {
          workspace.advanceRemote(LOWER)
        })
        const outcome = await whenStep('pr_restack を呼ぶ', () => callTool(workspace, {}))
        thenStepSync('structuredContent・ブランチの位置・状態ファイルが期待どおりになっている', () => {
          const lowerHead = head(workspace, `origin/${LOWER}`)
          expect(outcome.structured).toStrictEqual({ branch: UPPER, base: LOWER, outcome: 'restacked', pushed: true })
          expect(head(workspace, 'HEAD~1')).toBe(lowerHead)
          expect(workspace.remoteGit(['rev-parse', UPPER]).trim()).toBe(head(workspace))
          expect(workspace.read(BASE_FILE)).toBe(`${LOWER} ${lowerHead} acme/demo#11`)
        })
      })

      it('親 PR がマージ済みで GitHub が子ブランチを書き換えていると、push せずに remote へ合わせ、記録からスタック先の Issue を外して relink を返す', async () => {
        await explains('親 PR がマージ済みで、GitHub が子ブランチを書き換えた場合の、MCP の `pr_restack` のテストです。push せずに remote へ合わせ、記録からスタック先の Issue を外し、`relink` を返すことを確認します。')
        const workspace = givenStepSync('親 PR がマージ済みのスタックがある', () => openStacked({ lower: 'MERGED' }))
        givenStepSync('親ブランチがマージされている', () => {
          mergeLower(workspace)
        })
        givenStepSync('GitHub が子ブランチを書き換えている', () => {
          rewriteUpperOnRemote(workspace)
        })
        const rewritten = givenStepSync('子ブランチの remote の位置を控えている', () => workspace.remoteGit(['rev-parse', UPPER]).trim())
        givenStepSync('remote が push を拒む', () => {
          rejectPushes(workspace)
        })
        const outcome = await whenStep('子 PR の読み取りを渡して pr_restack を呼ぶ', () => callTool(workspace, { reads: { pull_request: upperPullRequest() } }))
        thenStepSync('ブランチの位置・状態ファイルが期待どおりになっている', () => {
          expect(outcome.structured).toStrictEqual({ branch: UPPER, base: 'main', outcome: 'synced', relink: { pullRequest: 21, reason: RELINK_REASON } })
          expect(head(workspace)).toBe(rewritten)
          expect(workspace.read(BASE_FILE)).toBe(`main ${head(workspace, 'origin/main')}`)
        })
      })

      it('子 PR の base が開発ブランチでないと、base を開発ブランチにして保存し直す案内を relink に返す', async () => {
        await explains('開発ブランチへスタックし直した後の、MCP の `pr_restack` のテストです。子 PR の `base` が親ブランチのままのとき、`relink` の案内に `base` を `main` にする旨を含めることを確認します。')
        const workspace = givenStepSync('親 PR がマージ済みのスタックがある', () => openStacked({ lower: 'MERGED' }))
        givenStepSync('親ブランチがマージされている', () => {
          mergeLower(workspace)
        })
        const outcome = await whenStep('子 PR の読み取りを渡して pr_restack を呼ぶ', () => callTool(workspace, { reads: { pull_request: upperPullRequest({ base: { ref: LOWER } }) } }))
        thenStepSync('structuredContent が期待どおりになっている', () => {
          expect(outcome.structured['relink']).toStrictEqual({
            pullRequest: 21,
            reason: 'GitHub links the closing Issues of PR #21 only when its body is saved while the PR goes to main: call update_pull_request for PR #21 with base main, passing its body unchanged',
          })
        })
      })

      it.for([
        { name: 'PR の本文に閉じるキーワードが無い', extra: { body: 'upper' } },
        { name: 'PR が閉じている', extra: { state: 'closed' } },
        { name: 'PR の head が別のブランチ', extra: { head: { ref: 'feat/demo/13' } } },
      ])('$name とき、relink を返さない', async ({ name, extra }) => {
        await explains(`開発ブランチへスタックし直した後の、MCP の \`pr_restack\` のテストです。${name}場合は、保存し直す PR が無いため \`relink\` を返さないことを確認します。`)
        const workspace = givenStepSync('親 PR がマージ済みのスタックがある', () => openStacked({ lower: 'MERGED' }))
        givenStepSync('親ブランチがマージされている', () => {
          mergeLower(workspace)
        })
        const outcome = await whenStep('子 PR の読み取りを渡して pr_restack を呼ぶ', () => callTool(workspace, { reads: { pull_request: upperPullRequest(extra) } }))
        thenStepSync('structuredContent が期待どおりになっている', () => {
          expect(outcome.structured).toStrictEqual({ branch: UPPER, base: 'main', outcome: 'restacked', pushed: true })
        })
      })

      it('開発ブランチへスタックし直した後に reads.pull_request が無いと、relink を返さず、渡すよう案内する文を warnings に入れる', async () => {
        await explains('開発ブランチへスタックし直す場合に、子 PR の読み取りを渡さない MCP の `pr_restack` のテストです。成功を返し、`reads.pull_request` を渡す案内を `warnings` に含めることを確認します。')
        const workspace = givenStepSync('親 PR がマージ済みのスタックがある', () => openStacked({ lower: 'MERGED' }))
        givenStepSync('親ブランチがマージされている', () => {
          mergeLower(workspace)
        })
        const outcome = await whenStep('pr_restack を呼ぶ', () => callTool(workspace, {}))
        thenStepSync('ブランチの位置・状態ファイルが期待どおりになっている', () => {
          expect(outcome.isError).toBe(false)
          expect(outcome.structured).toStrictEqual({ branch: UPPER, base: 'main', outcome: 'restacked', pushed: true, warnings: [RELINK_WARNING] })
          expect(workspace.read(BASE_FILE)).toBe(`main ${head(workspace, 'origin/main')}`)
        })
      })

      it('スタックしたブランチで reads.pull_requests が無いと、スタックし直さずに、親ブランチと読み方を detail に入れて invalid-input の失敗を返す', async () => {
        await explains('スタックの記録のあるブランチで、親ブランチの PR の読み取りを渡さない MCP の `pr_restack` のテストです。ブランチを動かさず、`list_pull_requests` の読み方を示す `invalid-input` の失敗を返すことを確認します。')
        const workspace = givenStepSync('親 PR の開いたスタックがある', () => openStacked({ lower: 'OPEN' }))
        givenStepSync('親 PR の読み取りが渡されない', () => {
          lowerStates.delete(workspace)
        })
        givenStepSync('親ブランチが進んでいる', () => {
          workspace.advanceRemote(LOWER)
        })
        const before = givenStepSync('今の HEAD の位置を控えている', () => head(workspace))
        const outcome = await whenStep('pr_restack を呼ぶ', () => callTool(workspace, {}))
        thenStepSync('失敗の kind と detail・ブランチの位置が期待どおりになっている', () => {
          expect(outcome.structured).toStrictEqual({
            kind: 'invalid-input',
            detail: `${UPPER} is stacked on ${LOWER}: read its PRs with list_pull_requests (owner acme, repo demo, head acme:${LOWER}, state all) and pass its result as reads.pull_requests`,
          })
          expect(head(workspace)).toBe(before)
        })
      })

      it('reads.pull_requests が公式の MCP の結果の形でないと、github-mcp-shape の失敗を返す', async () => {
        await explains('`reads.pull_requests` に配列でない値を渡す MCP の `pr_restack` のテストです。公式の GitHub MCP の結果の形と異なるため、種別 `github-mcp-shape` の失敗を返すことを確認します。')
        const workspace = givenStepSync('親 PR の開いたスタックがある', () => openStacked({ lower: 'OPEN' }))
        const outcome = await whenStep('形の違う親 PR の読み取りを渡して pr_restack を呼ぶ', () => callTool(workspace, { reads: { pull_requests: { items: [] } } }))
        thenStepSync('失敗の kind と detail が期待どおりになっている', () => {
          expect(outcome.isError).toBe(true)
          expect(outcome.structured['kind']).toBe('github-mcp-shape')
          expect(outcome.structured['detail']).toContain('reads.pull_requests')
        })
      })

      it('親ブランチが動いていないと、何も変えずに outcome を up-to-date にする', async () => {
        await explains('親ブランチが動いていない場合の、MCP の `pr_restack` のテストです。何も変更せず、`outcome` を `up-to-date` にして返すことを確認します。')
        const workspace = givenStepSync('親 PR の開いたスタックがある', () => openStacked({ lower: 'OPEN' }))
        const before = givenStepSync('今の HEAD の位置を控えている', () => head(workspace))
        const outcome = await whenStep('pr_restack を呼ぶ', () => callTool(workspace, {}))
        thenStepSync('ブランチの位置が期待どおりになっている', () => {
          expect(outcome.structured).toStrictEqual({ branch: UPPER, base: LOWER, outcome: 'up-to-date' })
          expect(head(workspace)).toBe(before)
        })
      })

      it('スタックし直しが衝突すると、continue・abort の案内を detail に入れ、途中の記録を書く', async () => {
        await explains('スタックし直しが衝突した場合の、MCP の `pr_restack` のテストです。続行・取りやめの案内を `detail` に含め、途中の記録を書くことを確認します。')
        const workspace = givenStepSync('親 PR の開いたスタックがある', () => openStacked({ lower: 'OPEN' }))
        givenStepSync('スタックし直しが衝突する形になっている', () => {
          makeConflict(workspace)
        })
        const outcome = await whenStep('pr_restack を呼ぶ', () => callTool(workspace, {}))
        thenStepSync('失敗の kind と detail・状態ファイルが期待どおりになっている', () => {
          expect(outcome.structured).toStrictEqual({
            kind: 'git-conflict',
            detail: 'conflict in upper.txt\n  resolve the conflicts and git add the files, then call pr_restack with continue: true\n  or go back to the position before the restack: pr_restack with abort: true',
            branch: UPPER,
            base: LOWER,
            outcome: 'conflict',
            conflicts: ['upper.txt'],
          })
          expect(workspace.exists(PROGRESS_FILE)).toBe(true)
        })
      })

      it('衝突で停止している間に continue と abort のどちらも指定せずに呼ぶと、どちらかの指定を案内し、rebase を変更しない', async () => {
        await explains('衝突で停止している間の、MCP の `pr_restack` のテストです。`continue` と `abort` を指定しない呼び出しが、どちらかの指定を案内し、途中の rebase と記録を変更しないことを確認します。')
        const workspace = givenStepSync('親 PR の開いたスタックがある', () => openStacked({ lower: 'OPEN' }))
        givenStepSync('スタックし直しが衝突する形になっている', () => {
          makeConflict(workspace)
        })
        await givenStep('pr_restack が衝突で停止している', async () => {
          await callTool(workspace, {})
        })
        const stopped = givenStepSync('停止したときの HEAD を控えている', () => head(workspace))
        const outcome = await whenStep('pr_restack を呼ぶ', () => callTool(workspace, {}))
        thenStepSync('失敗の kind と detail・rebase の状態が期待どおりになっている', () => {
          expect(outcome.structured).toStrictEqual({ kind: 'invalid-input', detail: 'a rebase is in progress\n  continue the restack: pr_restack with continue: true\n  or abort it: pr_restack with abort: true' })
          expect(head(workspace)).toBe(stopped)
          expect(workspace.exists(PROGRESS_FILE)).toBe(true)
        })
      })

      it('pr_restack の停止を git で中止した後に利用者が開始した rebase は、continue を指定しても変更しない', async () => {
        await explains('途中の記録が古い場合の、MCP の `pr_restack` の `continue` のテストです。記録と異なる rebase の途中では、rebase を変更せず、古い記録を削除して、種別 `invalid-input` の失敗を返すことを確認します。')
        const workspace = givenStepSync('親 PR の開いたスタックがある', () => openStacked({ lower: 'OPEN' }))
        givenStepSync('スタックし直しが衝突する形になっている', () => {
          makeConflict(workspace)
        })
        await givenStep('pr_restack が衝突で停止した後に、利用者が git で rebase を中止している', async () => {
          await callTool(workspace, {})
          workspace.git(['rebase', '--abort'])
        })
        const stopped = givenStepSync('利用者が別の rebase を開始して衝突で停止している', () => {
          pushTo(workspace, 'origin/main', 'other', 'upper.txt', 'other\n')
          try {
            workspace.git(['rebase', 'origin/other'])
          }
          catch {
            return head(workspace)
          }
          throw new Error('rebase が衝突しなかった')
        })
        const outcome = await whenStep('continue を指定して pr_restack を呼ぶ', () => callTool(workspace, { continue: true }))
        thenStepSync('失敗の kind と detail・rebase の状態が期待どおりになっている', () => {
          expect(outcome.structured).toStrictEqual({ kind: 'invalid-input', detail: FOREIGN_REBASE })
          expect(head(workspace)).toBe(stopped)
          expect(workspace.exists(path.join('.git', 'rebase-merge'))).toBe(true)
          expect(workspace.exists(PROGRESS_FILE)).toBe(false)
        })
      })

      it('親 PR のマージ先のブランチの名前に Issue の番号が無いと、base の記録に Issue を書かない', async () => {
        await explains('親 PR が、名前の末尾に番号を持たないブランチへマージされた場合の、MCP の `pr_restack` のテストです。マージ先のブランチへスタックし直し、base の記録から古い親の Issue を削除することを確認します。')
        const workspace = givenStepSync('親 PR がマージ済みのスタックがある', () => openStacked({ lower: 'MERGED' }))
        const merged = givenStepSync('親ブランチが release へ squash でマージされ、削除されている', () => {
          pushTo(workspace, 'origin/main', 'release', 'lower.txt', '1\n')
          workspace.remoteGit(['update-ref', '-d', `refs/heads/${LOWER}`])
          return [{ ...lowerPullRequests('MERGED')[0], base: { ref: 'release', repo: { full_name: 'acme/demo' } } }]
        })
        const outcome = await whenStep('マージ先が release の親 PR を渡して pr_restack を呼ぶ', () => callTool(workspace, { reads: { pull_requests: merged } }))
        thenStepSync('structuredContent と base の記録が期待どおりになっている', () => {
          expect(outcome.structured).toStrictEqual({ branch: UPPER, base: 'release', outcome: 'restacked', pushed: true })
          expect(workspace.read(BASE_FILE)).toBe(`release ${head(workspace, 'origin/release')}`)
        })
      })

      it('親 PR が開発ブランチ以外のブランチへマージされていると、そのブランチへスタックし直し、記録をそのブランチへのスタックに書き直す', async () => {
        await explains('親 PR が開発ブランチ以外のブランチへマージされた場合の、MCP の `pr_restack` のテストです。マージ先のブランチへスタックし直し、base の記録を、マージ先のブランチとその名前の末尾の Issue の番号に書き直すことを確認します。')
        const workspace = givenStepSync('親 PR がマージ済みのスタックがある', () => openStacked({ lower: 'MERGED' }))
        const merged = givenStepSync('親ブランチが feat/demo/10 へ squash でマージされ、削除されている', () => {
          pushTo(workspace, 'origin/main', BOTTOM, 'lower.txt', '1\n')
          workspace.remoteGit(['update-ref', '-d', `refs/heads/${LOWER}`])
          return [{ ...lowerPullRequests('MERGED')[0], base: { ref: BOTTOM, repo: { full_name: 'acme/demo' } } }]
        })
        const outcome = await whenStep('マージ先が feat/demo/10 の親 PR を渡して pr_restack を呼ぶ', () => callTool(workspace, { reads: { pull_requests: merged } }))
        thenStepSync('structuredContent と base の記録が期待どおりになっている', () => {
          expect(outcome.structured).toStrictEqual({ branch: UPPER, base: BOTTOM, outcome: 'restacked', pushed: true })
          expect(workspace.read(BASE_FILE)).toBe(`${BOTTOM} ${head(workspace, `origin/${BOTTOM}`)} acme/demo#10`)
          expect(subjectsBetween(workspace, `origin/${BOTTOM}`, `origin/${UPPER}`)).toStrictEqual(['upper'])
        })
      })

      it('親 PR のマージ先のブランチが削除され、手元の追跡参照も無いと、削除されたブランチの PR のマージ先へスタックし直す', async () => {
        await explains('親 PR のマージ先の `feat/demo/10` が、`main` へマージされて remote から削除され、手元の追跡参照も削除されている場合の、MCP の `pr_restack` のテストです。`main` へスタックし直し、base の記録も `main` に書き直すことを確認します。')
        const workspace = givenStepSync('親 PR がマージ済みのスタックがある', () => openStacked({ lower: 'MERGED' }))
        const merged = givenStepSync('親ブランチと feat/demo/10 が squash で順にマージされ、remote と追跡参照から削除されている', () => {
          pushTo(workspace, 'origin/main', 'main', 'lower.txt', '1\n')
          workspace.remoteGit(['update-ref', '-d', `refs/heads/${LOWER}`])
          workspace.git(['fetch', '-q', '--prune', 'origin'])
          const [lower] = lowerPullRequests('MERGED')
          return [{ ...lower, base: branchEnd(BOTTOM) }, { ...lower, number: 19, html_url: 'https://ghes.example.com/acme/demo/pull/19', head: branchEnd(BOTTOM), base: branchEnd('main') }]
        })
        const outcome = await whenStep('2 つの PR を渡して pr_restack を呼ぶ', () => callTool(workspace, { reads: { pull_requests: merged, pull_request: upperPullRequest({ body: 'upper' }) } }))
        thenStepSync('structuredContent と base の記録が期待どおりになっている', () => {
          expect(outcome.structured).toStrictEqual({ branch: UPPER, base: 'main', outcome: 'restacked', pushed: true })
          expect(workspace.read(BASE_FILE)).toBe(`main ${head(workspace, 'origin/main')}`)
          expect(subjectsBetween(workspace, 'origin/main', `origin/${UPPER}`)).toStrictEqual(['upper'])
        })
      })

      it('停止しているスタックし直しが無いのに continue を指定すると、kind が invalid-input の失敗を返す', async () => {
        await explains('途中の記録が無い状態での、MCP の `pr_restack` の `continue` のテストです。rebase の途中でもない場合に、種別 `invalid-input` の失敗を返し、入力を指定しない呼び出しを案内することを確認します。')
        const workspace = givenStepSync('親 PR の開いたスタックがある', () => openStacked({ lower: 'OPEN' }))
        const outcome = await whenStep('continue を指定して pr_restack を呼ぶ', () => callTool(workspace, { continue: true }))
        thenStepSync('失敗の kind と detail が期待どおりになっている', () => {
          expect(outcome.structured).toStrictEqual({ kind: 'invalid-input', detail: 'no restack in progress\n  to restack the branch, call pr_restack' })
        })
      })

      it('途中の記録の形が誤っていると、continue を指定しても kind が content-invalid の失敗を返す', async () => {
        await explains('途中の記録の形が誤っている場合の、MCP の `pr_restack` の `continue` のテストです。記録の内容を `detail` に含めて、種別 `content-invalid` の失敗を返すことを確認します。')
        const workspace = givenStepSync('親 PR の開いたスタックがある', () => openStacked({ lower: 'OPEN' }))
        givenStepSync('途中の記録に、項目の足りない行が書かれている', () => {
          writeFileSync(path.join(workspace.directory, PROGRESS_FILE), 'origin\n')
        })
        const outcome = await whenStep('continue を指定して pr_restack を呼ぶ', () => callTool(workspace, { continue: true }))
        thenStepSync('失敗の kind と detail が期待どおりになっている', () => {
          expect(outcome.structured).toStrictEqual({ kind: 'content-invalid', detail: '.pecot-restack is malformed: origin' })
        })
      })

      it('未コミットの変更があると、スタックし直さずに kind が preflight-failed の失敗を返す', async () => {
        await explains('未コミットの変更がある場合の、MCP の `pr_restack` のテストです。スタックし直さず、種別 `preflight-failed` の失敗を返すことを確認します。')
        const workspace = givenStepSync('親 PR の開いたスタックがある', () => openStacked({ lower: 'OPEN' }))
        givenStepSync('未コミットの変更がある', () => {
          writeFileSync(path.join(workspace.directory, 'upper.txt'), 'edited\n')
        })
        const outcome = await whenStep('pr_restack を呼ぶ', () => callTool(workspace, {}))
        thenStepSync('失敗の kind と detail が期待どおりになっている', () => {
          expect(outcome.structured).toStrictEqual({ kind: 'preflight-failed', detail: 'working tree has uncommitted changes' })
        })
      })

      it.for<{ readonly name: string, readonly state: 'CLOSED' | undefined, readonly detail: string }>([
        { name: 'PR が閉じている', state: 'CLOSED', detail: `base branch ${LOWER} is gone and PR #20 was not merged` },
        { name: 'PR が無い', state: undefined, detail: `base branch ${LOWER} is gone and it has no merged PR` },
      ])('親ブランチが消えていて、$name と、kind が pr-state の失敗を返す', async (row) => {
        await explains('親ブランチが消えている場合の、MCP の `pr_restack` のテストです。親 PR が閉じている場合と存在しない場合のどちらも、種別 `pr-state` の失敗を返すことを確認します。')
        const workspace = givenStepSync('行ごとの親 PR の状態のスタックがある', () => openStacked({ lower: row.state }))
        givenStepSync('親ブランチが remote から消えている', () => {
          workspace.remoteGit(['update-ref', '-d', `refs/heads/${LOWER}`])
        })
        const outcome = await whenStep('pr_restack を呼ぶ', () => callTool(workspace, {}))
        thenStepSync('失敗の kind と detail が期待どおりになっている', () => {
          expect(outcome.structured).toStrictEqual({ kind: 'pr-state', detail: row.detail })
        })
      })

      it('開発ブランチから着手した記録があると、fetch とスタックし直しをせずに、outcome を up-to-date にする', async () => {
        await explains('開発ブランチから着手した記録がある場合の、MCP の `pr_restack` のテストです。fetch とスタックし直しをせず、`outcome` を `up-to-date` にすることを確認します。')
        const workspace = givenStepSync('開発ブランチから着手した記録のあるリポジトリがある', () => openWorkspace({ branch: UPPER, branches: [{ name: UPPER }] }))
        givenStepSync('親ブランチが進んでいる', () => {
          workspace.advanceRemote('main')
        })
        const tracked = givenStepSync('main の remote の位置を控えている', () => head(workspace, 'origin/main'))
        const restacked = await whenStep('pr_restack を呼ぶ', () => callTool(workspace, {}))
        thenStepSync('structuredContent とブランチの位置が期待どおりになっている', () => {
          expect(restacked.structured).toStrictEqual({ branch: UPPER, base: 'main', outcome: 'up-to-date' })
          expect(head(workspace, 'origin/main')).toBe(tracked)
        })
      })

      it('スタック先の Issue の無い記録のブランチが進んでいると、親 PR を読み取らずに、そのブランチへスタックし直し、記録に Issue を書かない', async () => {
        await explains('スタック先の Issue を含まずに `feat/demo/11` を記録した場合の、MCP の `pr_restack` のテストです。`reads.pull_requests` が無くても `feat/demo/11` の新しい先頭へスタックし直し、記録に Issue を書かないことを確認します。')
        const workspace = givenStepSync('親ブランチの上の子ブランチと、Issue の無い記録がある', () => openStacked())
        givenStepSync('記録のブランチが進んでいる', () => {
          recordWithoutIssue(workspace)
          pushTo(workspace, `origin/${LOWER}`, LOWER, 'lower-fix.txt', 'fix\n')
        })
        const outcome = await whenStep('pr_restack を呼ぶ', () => callTool(workspace, {}))
        thenStepSync('記録のブランチの新しい先頭へスタックし直されている', () => {
          expect(outcome.structured).toStrictEqual({ branch: UPPER, base: LOWER, outcome: 'restacked', pushed: true })
          expect(subjectsBetween(workspace, `origin/${LOWER}`, 'HEAD')).toStrictEqual(['upper'])
          expect(workspace.remoteGit(['rev-parse', UPPER]).trim()).toBe(head(workspace))
          expect(workspace.read(BASE_FILE)).toBe(`${LOWER} ${head(workspace, `origin/${LOWER}`)}`)
        })
      })

      it('スタック先の Issue の無い記録のブランチが remote から削除され、commit していない変更があると、ブランチを変更せずに preflight-failed の失敗を返す', async () => {
        await explains('スタック先の Issue を含まずに記録した `feat/demo/11` が、remote に存在せず、commit していない変更がある場合の、MCP の `pr_restack` のテストです。ブランチを変更せずに、種別 `preflight-failed` の失敗を返すことを確認します。')
        const workspace = givenStepSync('親ブランチの上の子ブランチと、Issue の無い記録がある', () => openStacked())
        const before = givenStepSync('記録のブランチが remote から削除され、commit していない変更がある', () => {
          recordWithoutIssue(workspace)
          workspace.remoteGit(['update-ref', '-d', `refs/heads/${LOWER}`])
          writeFileSync(path.join(workspace.directory, 'upper.txt'), 'uncommitted\n')
          return head(workspace)
        })
        const outcome = await whenStep('pr_restack を呼ぶ', () => callTool(workspace, {}))
        thenStepSync('preflight-failed の失敗が返り、ブランチが変化していない', () => {
          expect(outcome.structured).toStrictEqual({ kind: 'preflight-failed', detail: 'working tree has uncommitted changes' })
          expect(head(workspace)).toBe(before)
        })
      })

      it('スタック先の Issue の無い記録のブランチがマージされて削除され、マージ先も削除されていると、remote にあるマージ先までたどってスタックし直す', async () => {
        await explains('スタック先の Issue を含まずに記録した `feat/demo/11` と、そのマージ先の `feat/demo/10` が、順にマージされて削除された場合のテストです。`main` へスタックし直し、base の記録も `main` に書き直すことを確認します。')
        const workspace = givenStepSync('親ブランチの上の子ブランチと、Issue の無い記録がある', () => openStacked())
        const merged = givenStepSync('記録のブランチと feat/demo/10 が squash で順にマージされ、remote と追跡参照から削除されている', () => {
          recordWithoutIssue(workspace)
          mergeLower(workspace)
          workspace.git(['fetch', '-q', '--prune', 'origin'])
          const [lower] = lowerPullRequests('MERGED')
          return [{ ...lower, base: branchEnd(BOTTOM) }, { ...lower, number: 19, html_url: 'https://ghes.example.com/acme/demo/pull/19', head: branchEnd(BOTTOM), base: branchEnd('main') }]
        })
        const outcome = await whenStep('2 つの PR を渡して pr_restack を呼ぶ', () => callTool(workspace, { reads: { pull_requests: merged, pull_request: upperPullRequest({ body: 'upper' }) } }))
        thenStepSync('structuredContent と base の記録が期待どおりになっている', () => {
          expect(outcome.structured).toStrictEqual({ branch: UPPER, base: 'main', outcome: 'restacked', pushed: true })
          expect(workspace.read(BASE_FILE)).toBe(`main ${head(workspace, 'origin/main')}`)
          expect(subjectsBetween(workspace, 'origin/main', `origin/${UPPER}`)).toStrictEqual(['upper'])
        })
      })

      it.for([
        { name: 'PR を読み取っていない', reads: {}, kind: 'invalid-input', detail: `.pecot-base records ${LOWER}, which is deleted: read its PRs with list_pull_requests (owner acme, repo demo, head acme:${LOWER}, state all) and add them to the PRs in reads.pull_requests\n  if it returns no PR, ask the user which branch to use as the base` },
        { name: 'PR がマージされていない', reads: { pull_requests: lowerPullRequests('CLOSED') }, kind: 'pr-state', detail: `.pecot-base records ${LOWER}, which is deleted although its PR #20 was not merged\n  ask the user how to handle the changes of ${LOWER}, and which branch to use as the base` },
      ])('スタック先の Issue の無い記録のブランチが remote から削除され、$name と、ブランチを変更せずに $kind の失敗を返す', async (row) => {
        await explains(`スタック先の Issue を含まずに記録した \`feat/demo/11\` が remote から削除された場合の、MCP の \`pr_restack\` のテストです。${row.name}と、ブランチを変更せずに、次の操作を案内する失敗を返すことを確認します。`)
        const workspace = givenStepSync('親ブランチの上の子ブランチと、Issue の無い記録がある', () => openStacked())
        const before = givenStepSync('記録のブランチが remote から削除されている', () => {
          recordWithoutIssue(workspace)
          workspace.remoteGit(['update-ref', '-d', `refs/heads/${LOWER}`])
          return head(workspace)
        })
        const outcome = await whenStep('pr_restack を呼ぶ', () => callTool(workspace, { reads: row.reads }))
        thenStepSync('失敗の kind と detail が期待どおりになり、ブランチが変化していない', () => {
          expect(outcome.structured).toStrictEqual({ kind: row.kind, detail: row.detail })
          expect(head(workspace)).toBe(before)
        })
      })

      it('スタック先の Issue の無い記録のブランチが fetch の直後に remote から削除されると、読み取った先頭へスタックし直す', async () => {
        await explains('スタック先の Issue を含まずに記録した `feat/demo/11` が、`git fetch` の直後に remote から削除された場合の、MCP の `pr_restack` のテストです。失敗を返さずに、`fetch` で読み取った先頭へスタックし直すことを確認します。')
        const workspace = givenStepSync('親ブランチの上の子ブランチと、Issue の無い記録がある', () => openStacked())
        const advanced = givenStepSync('記録のブランチが進み、fetch の直後に remote から削除される', () => {
          recordWithoutIssue(workspace)
          const recorded = head(workspace, `origin/${LOWER}`)
          pushTo(workspace, `origin/${LOWER}`, LOWER, 'lower-fix.txt', 'fix\n')
          const sha = head(workspace, `origin/${LOWER}`)
          deleteLowerAfterFetch(workspace, recorded)
          return sha
        })
        const outcome = await whenStep('pr_restack を呼ぶ', () => callTool(workspace, {}))
        thenStepSync('読み取った先頭へスタックし直されている', () => {
          expect(outcome.structured).toStrictEqual({ branch: UPPER, base: LOWER, outcome: 'restacked', pushed: true })
          expect(subjectsBetween(workspace, advanced, 'HEAD')).toStrictEqual(['upper'])
          expect(workspace.remoteGit(['branch', '--list', LOWER])).toBe('')
        })
      })

      it('スタック先の Issue の無い記録があり、remote に接続できないと、kind が git-unresolved の失敗を返す', async () => {
        await explains('スタック先の Issue を含まずに `feat/demo/11` を記録していて、remote に接続できない場合の、MCP の `pr_restack` のテストです。`main` を base とせずに、種別 `git-unresolved` の失敗を返すことを確認します。')
        const workspace = givenStepSync('親ブランチの上の子ブランチと、Issue の無い記録がある', () => openStacked())
        givenStepSync('remote に接続できない', () => {
          recordWithoutIssue(workspace)
          rmSync(workspace.remoteGit(['rev-parse', '--absolute-git-dir']).trim(), { recursive: true })
        })
        const outcome = await whenStep('pr_restack を呼ぶ', () => callTool(workspace, {}))
        thenStepSync('git-unresolved の失敗が返る', () => {
          expect(outcome.isError).toBe(true)
          expect(outcome.structured).toMatchObject({ kind: 'git-unresolved', detail: `cannot reach origin to read the base branch ${LOWER}` })
        })
      })

      it('末尾に番号の無いブランチに base の記録が無いと、開発ブランチから開始したものとして outcome を up-to-date にする', async () => {
        await explains('base の記録が存在せず、ブランチの名前の末尾に Issue の番号も無い場合の、MCP の `pr_restack` のテストです。スタックし直さずに `outcome` を `up-to-date` にすることを確認します。')
        const workspace = givenStepSync('番号の無いブランチがある', () => openWorkspace({ branch: 'topic', branches: [{ name: 'topic' }], baseRecord: false }))
        givenStepSync('開発ブランチが進んでいる', () => {
          workspace.advanceRemote('main')
        })
        const outcome = await whenStep('pr_restack を呼ぶ', () => callTool(workspace, {}))
        thenStepSync('up-to-date の結果が返る', () => {
          expect(outcome.structured).toStrictEqual({ branch: 'topic', base: 'main', outcome: 'up-to-date' })
        })
      })

      it('末尾に番号のあるブランチに base の記録が無いと、ブランチを変更せずに、作業を開始したブランチの記録を案内する', async () => {
        await explains('base の記録が存在せず、ブランチの名前の末尾に Issue の番号がある場合の、MCP の `pr_restack` のテストです。`main` を base とせずに、`session_start` の入力を案内して失敗することを確認します。')
        const workspace = givenStepSync('base の記録の無い子ブランチがある', () => openWorkspace({ branch: UPPER, branches: [{ name: UPPER }], baseRecord: false }))
        const before = givenStepSync('HEAD を控えている', () => head(workspace))
        const outcome = await whenStep('pr_restack を呼ぶ', () => callTool(workspace, {}))
        thenStepSync('記録の案内が返り、ブランチの位置は変わらない', () => {
          expect(outcome.structured).toStrictEqual({
            kind: 'not-ready',
            detail: `cannot confirm the branch that the work on ${UPPER} started from: .pecot-base has no record\n  to record the branch the work started from, call session_start with issue_ref: "acme/demo/12", base: <BRANCH>, sha: <COMMIT>, title: <TITLE>`,
          })
          expect(head(workspace)).toBe(before)
        })
      })

      it('作業の記録の Issue が今のブランチの番号と同じだと、親ブランチの新しい先頭へスタックし直す', async () => {
        await explains('`.pecot-session-title` に今のブランチの Issue が記録されている場合の、MCP の `pr_restack` のテストです。記録を今の作業のものと判断し、親ブランチへスタックし直すことを確認します。')
        const workspace = givenStepSync('親 PR の開いたスタックがある', () => openStacked())
        givenStepSync('作業の記録があり、親ブランチが進んでいる', () => {
          writeFileSync(path.join(workspace.directory, stateFile('.pecot-session-title')), '#12 upper\n')
          workspace.advanceRemote(LOWER)
        })
        const outcome = await whenStep('pr_restack を呼ぶ', () => callTool(workspace, {}))
        thenStepSync('親ブランチへスタックし直されている', () => {
          expect(outcome.structured).toStrictEqual({ branch: UPPER, base: LOWER, outcome: 'restacked', pushed: true })
        })
      })

      it('remote に今のブランチが無いと、スタックし直すだけで push せず、pushed を false にする', async () => {
        await explains('remote に今のブランチが存在しない場合の、MCP の `pr_restack` のテストです。スタックし直すだけで push は行わず、`pushed` を `false` にして返すことを確認します。')
        const workspace = givenStepSync('子ブランチを push していないスタックがある', () => openStacked({ lower: 'OPEN', isPushed: false }))
        givenStepSync('親ブランチが進んでいる', () => {
          workspace.advanceRemote(LOWER)
        })
        const outcome = await whenStep('pr_restack を呼ぶ', () => callTool(workspace, {}))
        thenStepSync('structuredContent が期待どおりになっている', () => {
          expect(outcome.structured).toStrictEqual({ branch: UPPER, base: LOWER, outcome: 'restacked', pushed: false })
          expect(workspace.remoteGit(['branch', '--list', UPPER]).trim()).toBe('')
        })
      })

      it('abort を付けると、スタックし直す前の位置に戻し、途中の記録を消して、outcome を aborted にする', async () => {
        await explains('MCP の `pr_restack` の `abort` のテストです。`abort` を指定した場合に、スタックし直す前の位置へ戻し、途中の記録を削除して、`outcome` を `aborted` にすることを確認します。')
        const workspace = givenStepSync('親 PR の開いたスタックがある', () => openStacked({ lower: 'OPEN' }))
        const { before, record } = givenStepSync('HEAD と base の記録を控えている', () => {
          const before = head(workspace)
          const record = workspace.read(BASE_FILE)
          return { before, record }
        })
        givenStepSync('スタックし直しが衝突する形になっている', () => {
          makeConflict(workspace)
        })
        await givenStep('衝突でスタックし直しが止まっている', async () => {
          await callTool(workspace, {})
        })
        const outcome = await whenStep('abort を付けて pr_restack を呼ぶ', () => callTool(workspace, { abort: true }))
        thenStepSync('ブランチの位置・状態ファイルが期待どおりになっている', () => {
          expect(outcome.structured).toStrictEqual({ branch: UPPER, base: LOWER, outcome: 'aborted' })
          expect(head(workspace)).toBe(before)
          expect(workspace.read(BASE_FILE)).toBe(record)
          expect(workspace.exists(PROGRESS_FILE)).toBe(false)
        })
      })

      it('衝突を解いてから continue を付けると、スタックし直しを終えて push し、記録を書き直す', async () => {
        await explains('`pr_restack` の `continue` のテストです。衝突を解決してから `continue` を指定した場合は、スタックし直しを終えて push し、base の記録を書き直すことを確認します。')
        const workspace = givenStepSync('親 PR の開いたスタックがある', () => openStacked({ lower: 'OPEN' }))
        givenStepSync('スタックし直しが衝突する形になっている', () => {
          makeConflict(workspace)
        })
        await givenStep('衝突でスタックし直しが止まっている', async () => {
          await callTool(workspace, {})
        })
        givenStepSync('衝突が解消されて add されている', () => {
          writeFileSync(path.join(workspace.directory, 'upper.txt'), 'resolved\n')
          workspace.git(['add', 'upper.txt'])
        })
        const outcome = await whenStep('continue を付けて pr_restack を呼ぶ', () => callTool(workspace, { continue: true }))
        thenStepSync('ブランチの位置・状態ファイルが期待どおりになっている', () => {
          expect(outcome.structured).toStrictEqual({ branch: UPPER, base: LOWER, outcome: 'restacked', pushed: true })
          expect(workspace.read(BASE_FILE)).toBe(`${LOWER} ${head(workspace, `origin/${LOWER}`)} acme/demo#11`)
          expect(workspace.exists(PROGRESS_FILE)).toBe(false)
        })
      })

      it('衝突を解かずに continue を付けると、もう一度 kind が git-conflict の失敗を返す', async () => {
        await explains('衝突を解決せずに実行した場合の、MCP の `pr_restack` の `continue` のテストです。もう一度、種別 `git-conflict` の失敗を返し、途中の記録を残すことを確認します。')
        const workspace = givenStepSync('親 PR の開いたスタックがある', () => openStacked({ lower: 'OPEN' }))
        givenStepSync('スタックし直しが衝突する形になっている', () => {
          makeConflict(workspace)
        })
        await givenStep('衝突でスタックし直しが止まっている', async () => {
          await callTool(workspace, {})
        })
        const outcome = await whenStep('continue を付けて pr_restack を呼ぶ', () => callTool(workspace, { continue: true }))
        thenStepSync('失敗の kind と detail・状態ファイルが期待どおりになっている', () => {
          expect(outcome.structured).toMatchObject({ kind: 'git-conflict', conflicts: ['upper.txt'] })
          expect(workspace.exists(PROGRESS_FILE)).toBe(true)
        })
      })

      it('利用者が自分で rebase を終えた後に continue を付けると、push と記録の書き直しだけを進める', async () => {
        await explains('利用者が自分で rebase を終えた後の、MCP の `pr_restack` の `continue` のテストです。push と base の記録の書き直しだけを進めることを確認します。')
        const workspace = givenStepSync('親 PR の開いたスタックがある', () => openStacked({ lower: 'OPEN' }))
        givenStepSync('スタックし直しが衝突する形になっている', () => {
          makeConflict(workspace)
        })
        await givenStep('衝突でスタックし直しが止まっている', async () => {
          await callTool(workspace, {})
        })
        givenStepSync('衝突が解消されて rebase が終わっている', () => {
          writeFileSync(path.join(workspace.directory, 'upper.txt'), 'resolved\n')
          workspace.git(['add', 'upper.txt'])
          workspace.git(['-c', 'core.editor=true', 'rebase', '--continue'])
        })
        const outcome = await whenStep('continue を付けて pr_restack を呼ぶ', () => callTool(workspace, { continue: true }))
        thenStepSync('ブランチの位置・状態ファイルが期待どおりになっている', () => {
          expect(outcome.structured).toStrictEqual({ branch: UPPER, base: LOWER, outcome: 'restacked', pushed: true })
          expect(workspace.remoteGit(['rev-parse', UPPER]).trim()).toBe(head(workspace))
          expect(workspace.exists(PROGRESS_FILE)).toBe(false)
        })
      })

      it.for([{ flag: 'continue' }, { flag: 'abort' }, { flag: 'project' }])('利用者が開始した rebase の途中で $flag を指定すると、rebase を変更せずに、git のコマンドでの終了を案内する', async (row) => {
        await explains('利用者が開始した rebase の途中での、MCP の `pr_restack` のテストです。`continue`・`abort` を指定した場合と指定しない場合のどれも、rebase を変更せず、種別 `invalid-input` の失敗を返すことを確認します。')
        const workspace = givenStepSync('親 PR の開いたスタックがある', () => openStacked())
        givenStepSync('スタックし直しが衝突する形になっている', () => {
          makeConflict(workspace)
        })
        givenStepSync('remote を fetch してある', () => {
          workspace.git(['fetch', 'origin'])
        })
        const stopped = whenStepSync('利用者が rebase を始めて衝突で止める', () => {
          try {
            workspace.git(['rebase', `origin/${LOWER}`])
          }
          catch (error: unknown) {
            return { error, head: head(workspace) }
          }
          return { error: undefined, head: head(workspace) }
        })
        const outcome = await whenStep('行の入力を指定して pr_restack を呼ぶ', () => callTool(workspace, row.flag === 'project' ? {} : { [row.flag]: true }))
        thenStepSync('rebase が失敗し、失敗の kind と detail・ブランチの位置が期待どおりになっている', () => {
          expect(stopped.error).toBeInstanceOf(Error)
          expect(outcome.structured).toStrictEqual({ kind: 'invalid-input', detail: FOREIGN_REBASE })
          expect(head(workspace)).toBe(stopped.head)
          expect(workspace.exists(path.join('.git', 'rebase-merge'))).toBe(true)
        })
      })

      it('continue と abort を同時に指定すると、kind が invalid-input の失敗を返す', async () => {
        await explains('MCP の `pr_restack` に、`continue` と `abort` を同時に指定した場合のテストです。種別 `invalid-input` の失敗を返すことを確認します。')
        const workspace = givenStepSync('親 PR の開いたスタックがある', () => openStacked())
        const outcome = await whenStep('continue と abort を指定して pr_restack を呼ぶ', () => callTool(workspace, { continue: true, abort: true }))
        thenStepSync('失敗の kind と detail が期待どおりになっている', () => {
          expect(outcome.structured).toStrictEqual({ kind: 'invalid-input', detail: 'give only one of continue and abort' })
        })
      })

      it('remote のブランチにだけあるコミットがあると、スタックし直す前の位置へ戻し、push をせずに kind が git-unresolved の失敗を返す', async () => {
        await explains('remote の子ブランチだけに存在するコミットがある場合の、MCP の `pr_restack` のテストです。スタックし直す前の位置へ戻し、push せずに、種別 `git-unresolved` の失敗を返すことを確認します。')
        const workspace = givenStepSync('親 PR の開いたスタックがある', () => openStacked({ lower: 'OPEN' }))
        givenStepSync('remote に別の内容が push されている', () => {
          pushTo(workspace, `origin/${UPPER}`, UPPER, 'suggestion.txt', 's\n')
        })
        givenStepSync('親ブランチが進んでいる', () => {
          workspace.advanceRemote(LOWER)
        })
        const { before, remote } = givenStepSync('HEAD と子ブランチの remote の位置を控えている', () => {
          const before = head(workspace)
          const remote = workspace.remoteGit(['rev-parse', UPPER]).trim()
          return { before, remote }
        })
        const outcome = await whenStep('pr_restack を呼ぶ', () => callTool(workspace, {}))
        thenStepSync('失敗の kind と detail・ブランチの位置が期待どおりになっている', () => {
          expect(outcome.structured).toStrictEqual({
            kind: 'git-unresolved',
            detail: `origin/${UPPER} has commits that are not in ${UPPER}\n  ${UPPER} is back at the position before the restack\n  rebase or merge them into ${UPPER} first, then call pr_restack again`,
          })
          expect(head(workspace)).toBe(before)
          expect(workspace.remoteGit(['rev-parse', UPPER]).trim()).toBe(remote)
        })
      })

      it('push が拒まれると、base の記録を書き直さずに kind が git-unresolved の失敗を返す', async () => {
        await explains('push が拒否された場合の、MCP の `pr_restack` のテストです。base の記録を書き直さず、種別 `git-unresolved` の失敗を返すことを確認します。')
        const workspace = givenStepSync('親 PR の開いたスタックがある', () => openStacked({ lower: 'OPEN' }))
        givenStepSync('親ブランチが進んでいる', () => {
          workspace.advanceRemote(LOWER)
        })
        const record = givenStepSync('base の記録を控えている', () => workspace.read(BASE_FILE))
        givenStepSync('remote が push を拒む', () => {
          rejectPushes(workspace)
        })
        const outcome = await whenStep('pr_restack を呼ぶ', () => callTool(workspace, {}))
        thenStepSync('失敗の kind と detail・状態ファイルが期待どおりになっている', () => {
          expect(outcome.structured['kind']).toBe('git-unresolved')
          expect(String(outcome.structured['detail'])).toMatch(/^push was rejected: /u)
          expect(workspace.read(BASE_FILE)).toBe(record)
        })
      })

      it('push が 10 分で終わらないと、git を止め、手で push してから pr_restack を呼ぶ案内を detail に入れ、記録を書き直さない', async () => {
        await explains('push が 10 分で完了しない場合の、MCP の `pr_restack` のテストです。git を停止し、手で push してから `pr_restack` を呼ぶ案内を `detail` に含め、記録は書き直さないことを確認します。')
        const workspace = givenStepSync('親 PR の開いたスタックがある', () => openStacked({ lower: 'OPEN' }))
        givenStepSync('親ブランチが進んでいる', () => {
          workspace.advanceRemote(LOWER)
        })
        const record = givenStepSync('base の記録を控えている', () => workspace.read(BASE_FILE))
        givenStepSync('遅い pre-push が置かれている', () => {
          installSlowPrePush(workspace)
        })
        const shortened = givenStepSync('push の時間切れの時計が縮められている', () => {
          const timeout = AbortSignal.timeout.bind(AbortSignal)
          const shortened = vi.spyOn(AbortSignal, 'timeout').mockImplementation(milliseconds => timeout(milliseconds === PUSH_TIMEOUT_MILLISECONDS ? 1000 : milliseconds))
          return shortened
        })
        const outcome = await whenStep('push が時間切れになる状態で pr_restack を呼ぶ', async () => {
          try {
            return await callTool(workspace, {})
          }
          finally {
            shortened.mockRestore()
          }
        })
        thenStepSync('失敗の kind と detail・状態ファイルが期待どおりになっている', () => {
          expect(outcome.structured).toStrictEqual({
            kind: 'git-unresolved',
            detail: `push timed out after 600 seconds\n  ${UPPER} is restacked locally and the base record is unchanged\n  push the branch yourself: git push --force-with-lease origin ${UPPER}\n  then call pr_restack`,
          })
          expect(workspace.read(BASE_FILE)).toBe(record)
        })
      })

      it('git fetch が失敗すると、kind が git-unresolved の失敗を返す', async () => {
        await explains('`git fetch` が失敗した場合の、MCP の `pr_restack` のテストです。remote が参照できないときに、種別 `git-unresolved` の失敗を返すことを確認します。')
        const workspace = givenStepSync('親 PR の開いたスタックがある', () => openStacked())
        givenStepSync('remote に接続できない', () => {
          const bare = workspace.remoteGit(['rev-parse', '--absolute-git-dir']).trim()
          renameSync(bare, `${bare}.moved`)
        })
        const outcome = await whenStep('pr_restack を呼ぶ', () => callTool(workspace, {}))
        thenStepSync('失敗の kind と detail が期待どおりになっている', () => {
          expect(outcome.structured['kind']).toBe('git-unresolved')
          expect(String(outcome.structured['detail'])).toMatch(/^cannot fetch origin: /u)
        })
      })

      it('スタックした base の記録の形が誤っていると、kind が content-invalid の失敗を返す', async () => {
        await explains('`.pecot-base` の書式が誤っている場合の、MCP の `pr_restack` のテストです。記録の内容を解析できないときに、種別 `content-invalid` の失敗を返すことを確認します。')
        const workspace = givenStepSync('リポジトリがある', () => openWorkspace({ branch: UPPER, branches: [{ name: UPPER }], files: { [BASE_FILE]: 'garbage\n' } }))
        const outcome = await whenStep('pr_restack を呼ぶ', () => callTool(workspace, {}))
        thenStepSync('失敗の kind と detail が期待どおりになっている', () => {
          expect(outcome.structured).toStrictEqual({ kind: 'content-invalid', detail: '.pecot-base is malformed: garbage' })
        })
      })

      it('対象のリポを含む設定が 2 つあり .active も選べないと、候補と project の案内を入れて kind が no-active-project の失敗を返す', async () => {
        await explains('対象のリポジトリを含むプロジェクトの設定が複数ある場合の、MCP の `pr_restack` のテストです。設定が 2 つあり、`.active` でも選べないときに、候補と `project` の案内を含む種別 `no-active-project` の失敗を返すことを確認します。')
        const workspace = givenStepSync('設定の曖昧なスタックがある', () => openStacked({ files: ambiguousWorkspaceFiles() }))
        const outcome = await whenStep('pr_restack を呼ぶ', () => callTool(workspace, {}))
        thenStepSync('失敗の kind と detail が期待どおりになっている', () => {
          expect(outcome.structured).toStrictEqual({ kind: 'no-active-project', detail: `acme/demo is in 2 project configs\n  choose one with project: <NAME>\n  available: ${AMBIGUOUS_MESSAGE}` })
        })
      })

      it('対象のリポを含む設定が無いと、kind が repo-not-in-project の失敗を返す', async () => {
        await explains('対象のリポジトリを含むプロジェクトの設定が存在しない場合の、MCP の `pr_restack` のテストです。該当する設定がないときに、種別 `repo-not-in-project` の失敗を返すことを確認します。')
        const workspace = givenStepSync('プロジェクトの設定の無いスタックがある', () => openStacked({ config: false }))
        const outcome = await whenStep('pr_restack を呼ぶ', () => callTool(workspace, {}))
        thenStepSync('失敗の kind と detail が期待どおりになっている', () => {
          expect(outcome.structured).toStrictEqual({ kind: 'repo-not-in-project', detail: 'acme/demo is not in any project config\n  available: (none)' })
        })
      })

      it('project を渡すと、対象のリポを含む設定が 2 つあってもその設定で確かめる', async () => {
        await explains('`pr_restack` の `project` オプションのテストです。対象のリポジトリを含む設定が 2 つある場合でも、`project` で設定を指定したときに、その設定を使って確認できることを確認します。')
        const workspace = givenStepSync('設定の曖昧なスタックがある', () => openStacked({ lower: 'OPEN', files: ambiguousWorkspaceFiles() }))
        const outcome = await whenStep('project を指定して pr_restack を呼ぶ', () => callTool(workspace, { project: SECOND_PROJECT }))
        thenStepSync('structuredContent が期待どおりになっている', () => {
          expect(outcome.structured).toStrictEqual({ branch: UPPER, base: LOWER, outcome: 'up-to-date' })
        })
      })

      it('親 PR がマージ済みで push が拒まれた後に呼び直すと、rebase をせずに push し、outcome を restacked にする', async () => {
        await explains('親 PR がマージ済みで push が拒否された後の、MCP の `pr_restack` のテストです。再度呼び出すと、rebase せずに push し、`outcome` を `restacked` にすることを確認します。')
        const workspace = givenStepSync('親 PR がマージ済みのスタックがある', () => openStacked({ lower: 'MERGED' }))
        givenStepSync('親ブランチがマージされている', () => {
          mergeLower(workspace)
        })
        await givenStep('手元だけスタックし直された形になっている', async () => {
          await restackLocallyOnly(workspace)
        })
        const { restacked, rebases } = givenStepSync('スタックし直した後の HEAD と rebase の回数を控えている', () => {
          const restacked = head(workspace)
          const rebases = rebaseEntries(workspace)
          return { restacked, rebases }
        })
        const outcome = await whenStep('本文が Issue を閉じない子 PR を渡して pr_restack を呼ぶ', () => callTool(workspace, NO_RELINK))
        thenStepSync('ブランチの位置・状態ファイルが期待どおりになっている', () => {
          expect(outcome.structured).toStrictEqual({ branch: UPPER, base: 'main', outcome: 'restacked', pushed: true })
          expect(rebaseEntries(workspace)).toBe(rebases)
          expect(workspace.remoteGit(['rev-parse', UPPER]).trim()).toBe(restacked)
          expect(workspace.read(BASE_FILE)).toBe(`main ${head(workspace, 'origin/main')}`)
        })
      })

      it('手でスタックし直して push した後に呼ぶと、rebase と push をせずに remote へ合わせ、outcome を synced にする', async () => {
        await explains('手でスタックし直して push した後の、MCP の `pr_restack` のテストです。rebase と push をせず、remote の内容へ合わせ、`outcome` を `synced` にすることを確認します。')
        const workspace = givenStepSync('親 PR がマージ済みのスタックがある', () => openStacked({ lower: 'MERGED' }))
        givenStepSync('親ブランチがマージされている', () => {
          mergeLower(workspace)
        })
        givenStepSync('手で main の上に rebase して push してある', () => {
          const recorded = workspace.read(BASE_FILE).split(' ', 2)[1] ?? ''
          workspace.git(['fetch', 'origin'])
          workspace.git(['rebase', '--onto', 'origin/main', recorded])
          workspace.git(['push', '--force', 'origin', UPPER])
        })
        givenStepSync('remote が push を拒む', () => {
          rejectPushes(workspace)
        })
        const rebases = givenStepSync('rebase の回数を控えている', () => rebaseEntries(workspace))
        const outcome = await whenStep('本文が Issue を閉じない子 PR を渡して pr_restack を呼ぶ', () => callTool(workspace, NO_RELINK))
        thenStepSync('ブランチの位置・状態ファイルが期待どおりになっている', () => {
          expect(outcome.structured).toStrictEqual({ branch: UPPER, base: 'main', outcome: 'synced' })
          expect(rebaseEntries(workspace)).toBe(rebases)
          expect(workspace.read(BASE_FILE)).toBe(`main ${head(workspace, 'origin/main')}`)
        })
      })

      it('push が拒まれた後に開発ブランチが進んでから呼び直すと、開発ブランチのコミットを当て直さずにスタックし直す', async () => {
        await explains('push が拒否された後に開発ブランチが進んだ場合の、MCP の `pr_restack` のテストです。呼び直したときに、開発ブランチの commit を移動せず、子の commit だけをスタックし直すことを確認します。')
        const workspace = givenStepSync('親 PR がマージ済みのスタックがある', () => openStacked({ lower: 'MERGED' }))
        givenStepSync('親ブランチがマージされている', () => {
          mergeLower(workspace)
        })
        await givenStep('手元だけスタックし直された形になっている', async () => {
          await restackLocallyOnly(workspace)
        })
        givenStepSync('remote に別の内容が push されている', () => {
          pushLowerFileOnMain(workspace, 'main', 'changed\n')
        })
        const outcome = await whenStep('本文が Issue を閉じない子 PR を渡して pr_restack を呼ぶ', () => callTool(workspace, NO_RELINK))
        thenStepSync('structuredContent が期待どおりになっている', () => {
          expect(outcome.structured).toStrictEqual({ branch: UPPER, base: 'main', outcome: 'restacked', pushed: true })
          expect(subjectsBetween(workspace, 'origin/main', `origin/${UPPER}`)).toStrictEqual(['upper'])
        })
      })

      it.for([
        { name: '開発ブランチを merge で取り込んだ', scene: 'merged', expected: { branch: UPPER, base: 'main', outcome: 'restacked' } },
        { name: '親ブランチが古い位置へ戻された', scene: 'rewound', expected: { branch: UPPER, base: LOWER, outcome: 'restacked' } },
      ])('$name 後に呼び出すと、スタックし直し済みと判断せずに、スタックし直す', async (row) => {
        await explains('スタックし直し済みかを判断する、MCP の `pr_restack` のテストです。開発ブランチを merge で取り込んだ場合と、親ブランチが古い位置へ戻された場合のどちらでも、スタックし直すことを確認します。')
        const workspace = givenStepSync('行ごとの親 PR の状態のスタックがある', () => openStacked({ lower: row.scene === 'merged' ? 'MERGED' : 'OPEN' }))
        givenStepSync('親ブランチがマージされている', () => {
          if (row.scene === 'merged') {
            mergeLower(workspace)
            workspace.git(['fetch', 'origin'])
            workspace.git(['merge', '--no-edit', 'origin/main'])
          }
          else {
            workspace.remoteGit(['update-ref', `refs/heads/${LOWER}`, workspace.remoteGit(['rev-parse', 'main']).trim()])
          }
        })
        const outcome = await whenStep('pr_restack を呼ぶ', () => callTool(workspace, {}))
        thenStepSync('structuredContent が期待どおりになっている', () => {
          expect(outcome.structured).toMatchObject(row.expected)
        })
      })
    })

    describe('マージの後のスタックし直しで失われる変更', () => {
      it('親ブランチに追加した commit が 2 件目の PR でマージ済みだと、警告せずにスタックし直す', async () => {
        await explains('親ブランチから 2 件の PR がマージされた場合の、MCP の `pr_restack` のテストです。2 件目の PR の commit をマージ済みと判断し、警告せずにスタックし直すことを確認します。')
        const workspace = givenStepSync('親ブランチに commit が 2 件あるスタックがある', () => openTwoCommitStack())
        const pullRequests = givenStepSync('親ブランチの 2 件の PR が、順に squash でマージされている', () => {
          squashOnMain(workspace, { 'first.txt': '1\n2\n' })
          squashOnMain(workspace, { 'second.txt': '1\n2\n' })
          return [mergedPullRequest({ number: 20, sha: head(workspace, `${LOWER_TIP}~2`) }), mergedPullRequest({ number: 22, sha: head(workspace, LOWER_TIP), mergedAt: '2026-11-02T00:00:00Z' })]
        })
        const outcome = await whenStep('2 件の PR の読み取りを渡して pr_restack を呼ぶ', () => callTool(workspace, withPullRequests(...pullRequests)))
        thenStepSync('子の commit だけがスタックし直され、失われる commit の警告は出ない', () => {
          expect(outcome.structured).toStrictEqual({ branch: UPPER, base: 'main', outcome: 'restacked', pushed: true })
          expect(subjectsBetween(workspace, 'origin/main', 'HEAD')).toStrictEqual(['upper'])
          expect(JSON.stringify(outcome)).not.toContain('removed from')
        })
      })

      it('PR のマージより後の commit が cherry-pick で開発ブランチへ追加されていると、スタックし直す', async () => {
        await explains('親の PR のマージの後に追加された commit が、cherry-pick で `main` に入っている場合の、MCP の `pr_restack` のテストです。未マージと判断せずにスタックし直すことを確認します。')
        const workspace = givenStepSync('親ブランチに commit が 2 件あるスタックがある', () => openTwoCommitStack())
        givenStepSync('1 件目までが PR でマージされ、残りは cherry-pick で main にある', () => {
          squashOnMain(workspace, { 'first.txt': '1\n2\n' })
          workspace.git(['checkout', '--detach', 'origin/main'])
          workspace.git(['cherry-pick', `${LOWER_TIP}~2..${LOWER_TIP}`])
          workspace.git(['push', 'origin', 'HEAD:refs/heads/main'])
          workspace.git(['checkout', UPPER])
        })
        const reads = givenStepSync('マージ済みの PR の読み取りがある', () => withPullRequests(mergedPullRequest({ number: 20, sha: head(workspace, `${LOWER_TIP}~2`) })))
        const outcome = await whenStep('マージ済みの PR の読み取りを渡して pr_restack を呼ぶ', () => callTool(workspace, reads))
        thenStepSync('子の commit だけがスタックし直されている', () => {
          expect(outcome.structured).toStrictEqual({ branch: UPPER, base: 'main', outcome: 'restacked', pushed: true })
          expect(subjectsBetween(workspace, 'origin/main', 'HEAD')).toStrictEqual(['upper'])
        })
      })

      it('3 段のスタックの下の 2 つの PR が順に開発ブランチへマージされていると、スタックし直す', async () => {
        await explains('`feat/demo/10`・`feat/demo/11` の PR が順に `main` へマージされた場合の、MCP の `pr_restack` のテストです。どちらの PR の commit もマージ済みと判断し、スタックし直すことを確認します。')
        const workspace = givenStepSync('親ブランチに commit が 2 件あるスタックがある', () => openTwoCommitStack())
        const pullRequests = givenStepSync('下の 2 つのブランチの PR が、順に squash で main へマージされている', () => {
          squashOnMain(workspace, { 'first.txt': '1\n2\n' })
          squashOnMain(workspace, { 'second.txt': '1\n2\n' })
          return [mergedPullRequest({ number: 19, branch: BOTTOM, sha: head(workspace, `${LOWER_TIP}~2`) }), mergedPullRequest({ number: 20, sha: head(workspace, LOWER_TIP), mergedAt: '2026-11-02T00:00:00Z' })]
        })
        const outcome = await whenStep('2 件の PR の読み取りを渡して pr_restack を呼ぶ', () => callTool(workspace, withPullRequests(...pullRequests)))
        thenStepSync('子の commit だけがスタックし直されている', () => {
          expect(outcome.structured).toStrictEqual({ branch: UPPER, base: 'main', outcome: 'restacked', pushed: true })
          expect(subjectsBetween(workspace, 'origin/main', 'HEAD')).toStrictEqual(['upper'])
        })
      })

      it.for([
        { name: '残す', answer: 'keep', subjects: ['upper', 'second 2', 'second 1'] },
        { name: '削除する', answer: 'remove', subjects: ['upper'] },
      ])('未マージの commit を$name 案内のとおりに rebase すると、次の呼び出しは push だけをする', async ({ answer, subjects }) => {
        await explains('未マージの commit の扱いの案内に従って rebase した後の、MCP の `pr_restack` のテストです。commit を残す場合と削除する場合のどちらも、停止せずに rebase の結果を push することを確認します。')
        const workspace = givenStepSync('親ブランチに commit が 2 件あるスタックがある', () => openTwoCommitStack())
        givenStepSync('1 件目までが PR でマージされている', () => {
          squashOnMain(workspace, { 'first.txt': '1\n2\n' })
        })
        const reads = givenStepSync('マージ済みの PR の読み取りがある', () => withPullRequests(mergedPullRequest({ number: 20, sha: head(workspace, `${LOWER_TIP}~2`) })))
        await givenStep('案内された rebase を実行している', async () => {
          const stopped = await callTool(workspace, reads)
          const detail = detailOf(stopped)
          const prefix = `to ${answer} them: git `
          const command = lines(detail).map(line => line.trim()).find(line => line.startsWith(prefix)) ?? ''
          workspace.git(command.slice(prefix.length).split(' '))
        })
        const outcome = await whenStep('もう一度 pr_restack を呼ぶ', () => callTool(workspace, reads))
        thenStepSync('rebase の結果が push されている', () => {
          expect(outcome.structured).toMatchObject({ branch: UPPER, base: 'main', pushed: true })
          expect(subjectsBetween(workspace, 'origin/main', `origin/${UPPER}`)).toStrictEqual(subjects)
        })
      })

      it('手元に無い PR の head を取得してから、マージ済みの commit と比べる', async () => {
        await explains('マージされた PR の head が手元に存在しない場合の、MCP の `pr_restack` のテストです。`refs/pull/20/head` を取得し、親の commit をマージ済みと判断してスタックし直すことを確認します。')
        const workspace = givenStepSync('親ブランチに commit が 2 件あるスタックがある', () => openTwoCommitStack())
        const sha = givenStepSync('親の PR に、手元に無い commit が追加されてマージされている', () => {
          const tree = workspace.remoteGit(['rev-parse', `${head(workspace, LOWER_TIP)}:`]).trim()
          const added = workspace.remoteGit(['commit-tree', tree, '-p', head(workspace, LOWER_TIP), '-m', 'added']).trim()
          workspace.remoteGit(['update-ref', 'refs/pull/20/head', added])
          squashOnMain(workspace, { 'first.txt': '1\n2\n', 'second.txt': '1\n2\n' })
          return added
        })
        const outcome = await whenStep('PR の読み取りを渡して pr_restack を呼ぶ', () => callTool(workspace, withPullRequests(mergedPullRequest({ number: 20, sha }))))
        thenStepSync('警告せずにスタックし直されている', () => {
          expect(outcome.structured).toStrictEqual({ branch: UPPER, base: 'main', outcome: 'restacked', pushed: true })
          expect(head(workspace, sha)).toBe(sha)
        })
      })

      it.for([
        { name: '手元と remote のどちらにも無い', sha: 'a'.repeat(40), kind: 'git-unresolved', detail: 'cannot fetch the heads of the merged PRs from origin' },
        { name: '読み取りの結果に無い', sha: undefined, kind: 'invalid-input', detail: 'reads.pull_requests has no head.sha for the merged PRs #20' },
      ])('マージ済みの PR の head が$name 場合は、ブランチを変更せずに失敗する', async ({ sha, kind, detail }) => {
        await explains('マージされた PR の head を特定できない場合の、MCP の `pr_restack` のテストです。未マージの commit が無いことを確認できないので、ブランチを変更せずに失敗することを確認します。')
        const workspace = givenStepSync('親ブランチに commit が 2 件あるスタックがある', () => openTwoCommitStack())
        const before = givenStepSync('親の PR がマージされ、HEAD を控えている', () => {
          squashOnMain(workspace, { 'first.txt': '1\n2\n', 'second.txt': '1\n2\n' })
          return head(workspace)
        })
        const outcome = await whenStep('PR の読み取りを渡して pr_restack を呼ぶ', () => callTool(workspace, withPullRequests(mergedPullRequest({ number: 20, sha }))))
        thenStepSync('失敗が返り、ブランチの位置は変わらない', () => {
          expect(outcome.structured).toMatchObject({ kind })
          expect(detailOf(outcome)).toContain(detail)
          expect(head(workspace)).toBe(before)
        })
      })

      it('マージ済みかを確認できない commit があるときにコンフリクトすると、削除する commit を停止の案内に含める', async () => {
        await explains('親の PR のマージの前に commit が書き換えられていて、スタックし直しがコンフリクトする場合の、MCP の `pr_restack` のテストです。削除する commit を、警告ではなく停止の案内に表示することを確認します。')
        const workspace = givenStepSync('親ブランチに commit が 2 件あるスタックがある', () => openTwoCommitStack())
        const sha = givenStepSync('書き換えた親の PR がマージされ、main の upper.txt が子の変更とコンフリクトする', () => {
          const rewritten = workspace.remoteGit(['commit-tree', `${head(workspace, LOWER_TIP)}:`, '-p', head(workspace, 'origin/main'), '-m', 'rewritten']).trim()
          workspace.remoteGit(['update-ref', 'refs/pull/20/head', rewritten])
          squashOnMain(workspace, { 'first.txt': '1\n2\n3\n', 'upper.txt': 'main\n' })
          return rewritten
        })
        const outcome = await whenStep('PR の読み取りを渡して pr_restack を呼ぶ', () => callTool(workspace, withPullRequests(mergedPullRequest({ number: 20, sha }))))
        thenStepSync('停止の案内に commit があり、削除した commit の警告は無い', () => {
          expect(outcome.structured).toMatchObject({ kind: 'git-conflict', conflicts: ['upper.txt'] })
          expect(detailOf(outcome)).toContain(`the restack removes these commits from ${UPPER}, and they cannot be confirmed as merged into main:`)
          expect(detailOf(outcome)).toContain(`${head(workspace, LOWER_TIP).slice(0, 7)} second 2`)
          expect(JSON.stringify(outcome)).not.toContain('removed from')
        })
      })

      it('remote の子ブランチに、開発ブランチをマージしただけのコミットがあると、スタックし直して push する', async () => {
        await explains('remote の子ブランチに、`main` を取り込んだだけのマージコミットがある場合の、MCP の `pr_restack` のテストです。手元に無い変更とは判断せず、スタックし直して push することを確認します。')
        const workspace = givenStepSync('親 PR がマージ済みのスタックがある', () => openStacked({ lower: 'MERGED' }))
        givenStepSync('親の PR のマージの前に、remote の子ブランチへ main を取り込んだマージコミットがある', () => {
          workspace.advanceRemote('main')
          workspace.git(['fetch', 'origin'])
          workspace.git(['checkout', '--detach', UPPER])
          workspace.git(['merge', '--no-edit', 'origin/main'])
          workspace.git(['push', 'origin', `HEAD:refs/heads/${UPPER}`])
          workspace.git(['checkout', UPPER])
          mergeLower(workspace)
        })
        const outcome = await whenStep('本文が Issue を閉じない子 PR を渡して pr_restack を呼ぶ', () => callTool(workspace, NO_RELINK))
        thenStepSync('スタックし直して push されている', () => {
          expect(outcome.structured).toStrictEqual({ branch: UPPER, base: 'main', outcome: 'restacked', pushed: true })
          expect(subjectsBetween(workspace, 'origin/main', `origin/${UPPER}`)).toStrictEqual(['upper'])
        })
      })
    })
  })
})
