/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時ディレクトリ配下のみ */
// session_show の振る舞いを、ツールをプロセス内で呼んで確かめる。GitHub は読まない。remote は ssh のテストダブルで一時の bare リポにつなぐ
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { installFakeExecutable } from '../../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import { setEnvironment, useIsolatedEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { gitForTest } from '../../../../../libs/workflow-core/tests/_helpers/git-repository.js'
import { makeTemporaryDirectory } from '../../../../../libs/workflow-core/tests/_helpers/temporary.js'
import { givenStepSync, thenStep, whenStep } from '../_helpers/step.js'
import { tool } from '../../src/commands/session-show.js'
import { callToolOnce } from '../_helpers/mcp-client.js'
import type { ToolOutcome } from '../_helpers/mcp-client.js'
import { containing } from '../hooks/_helpers/text.js'
import { prepareSession } from '../_helpers/session-case.js'
import { projectConfig } from '../_helpers/command-harness.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'

testFeature('PW-MCP-SESSION_SHOW')

useIsolatedEnvironment()

const STATE_DIRECTORY = '.pecot/state'
const CONFIG_FILE = '.pecot/config/projects/ghes.example.com_acme_board_acme.json'
const SSH_ORIGIN = 'git@ghes.example.com:acme/demo.git'

/**
origin の `git@ghes.example.com:acme/demo.git` を、ssh のテストダブルで一時の bare リポにつなぐ。bare のパスを返す
*/
function sshOrigin(): string {
  const remotes = makeTemporaryDirectory('pecot-remotes-')
  const bare = path.join(remotes, 'acme', 'demo.git')
  mkdirSync(bare, { recursive: true })
  gitForTest(bare, ['init', '-q', '--bare'])
  const bin = makeTemporaryDirectory('pecot-ssh-')
  // git が ssh として呼ぶ形は `fake-ssh <host> <git-upload-pack 'acme/demo.git'>`。host は見ず、bare に向ける
  const body = `cmd="$(eval "printf '%s\\n' $(printf '%s' "$2" | sed 's/^[^ ]* //')")"\nprog="\${2%% *}"\nexec git "\${prog#git-}" '${remotes}'/"$cmd"\n`
  setEnvironment({ GIT_SSH: installFakeExecutable(bin, 'fake-ssh', body), GIT_SSH_VARIANT: 'simple' })
  return bare
}

interface Scene {
  readonly branch?: string
  /**
  .pecot-base に、開発ブランチでなく、前提の Issue のブランチ feat/3（acme/demo#3）を書くか
  */
  readonly isStacked?: boolean
  readonly files?: Readonly<Record<string, string>>
}

function prepare({ branch = 'feat/demo/7', isStacked = false, files = {} }: Readonly<Scene> = {}): string {
  const bare = sshOrigin()
  const { project, repository } = prepareSession({ branch, remotes: { origin: SSH_ORIGIN }, baseRecord: !isStacked, files })
  const head = gitForTest(repository, ['rev-parse', 'HEAD']).trim()
  gitForTest(repository, ['update-ref', 'refs/remotes/origin/main', head])
  if (!isStacked) return repository
  gitForTest(repository, ['push', '-q', bare, 'HEAD:refs/heads/feat/3'])
  gitForTest(repository, ['update-ref', 'refs/remotes/origin/feat/3', head])
  mkdirSync(path.join(project.root, STATE_DIRECTORY), { recursive: true })
  writeFileSync(path.join(project.root, STATE_DIRECTORY, '.pecot-base'), `feat/3 ${head} acme/demo#3\n`)
  return repository
}

async function show(): Promise<ToolOutcome> {
  return await callToolOnce([tool], 'session_show', {})
}

describe('session_show', () => {
  it('ブランチ・リポジトリ・作業中の Issue・前提の Issue・比較するブランチだけを返す', async () => {
    await explains('前提の Issue のブランチ `feat/3` から開始した `feat/demo/7` で呼び出した場合のテストです。結果に、ブランチ・リポジトリ・作業中の Issue・前提の Issue・比較するブランチのほかの項目が無いことを確認します。')
    givenStepSync('前提の Issue のブランチから開始した作業がある', () => prepare({ isStacked: true }))
    const outcome = await whenStep('session_show を呼ぶ', show)
    await thenStep('5 つの項目だけが返る', () => {
      expect(outcome.isError).toBe(false)
      expect(outcome.structured).toEqual({
        branch: 'feat/demo/7',
        repository: 'acme/demo',
        activeIssue: { reference: 'acme/demo/7' },
        stack: { branch: 'feat/3', stackedOn: 'acme/demo/3' },
        baseBranch: 'origin/feat/3',
      })
      expect(outcome.text).toBe('# Session status')
    })
  })

  it.for([
    { name: '作業中の Issue がある', branch: 'feat/demo/7', issue: '"acme/demo/7"' },
    { name: '作業中の Issue が無い', branch: 'topic', issue: '<ISSUE>' },
  ])('開始したブランチの記録が無く、$name と、記録する方法を warnings で案内する', async ({ branch, issue, name }) => {
    await explains(`\`.pecot-base\` が存在せず、${name}場合のテストです。確認できない理由と、\`session_start\` に \`${issue}\` を渡して記録する方法を、\`warnings\` に入れることを確認します。`)
    const repository = givenStepSync('開始したブランチの記録の無い作業がある', () => prepare({ branch }))
    rmSync(path.join(repository, STATE_DIRECTORY, '.pecot-base'))
    const outcome = await whenStep('session_show を呼ぶ', show)
    await thenStep('理由と記録する方法が warnings に入る', () => {
      expect(outcome.structured['warnings']).toEqual([`cannot confirm the branch that the work on ${branch} started from: .pecot-base has no record\n  baseBranch is the develop branch; to record the branch the work started from, call session_start with issue_ref: ${issue}, base: <BRANCH>, sha: <COMMIT>, title: <TITLE>`])
    })
  })

  it('remote に接続できず、開始したブランチの追跡参照も無いと、取得する方法を案内する', async () => {
    await explains('remote の bare リポが無く、`origin/feat/3` の追跡参照も存在しない場合のテストです。`baseBranch` を省き、追跡参照を作成する `git fetch` を `warnings` で案内することを確認します。')
    const repository = givenStepSync('前提の Issue のブランチから開始した作業がある', () => prepare({ isStacked: true }))
    gitForTest(repository, ['update-ref', '-d', 'refs/remotes/origin/feat/3'])
    setEnvironment({ GIT_SSH: '/bin/false' })
    const outcome = await whenStep('session_show を呼ぶ', show)
    await thenStep('baseBranch が無く、取得する方法が warnings に入る', () => {
      expect(outcome.structured).not.toHaveProperty('baseBranch')
      expect(outcome.structured['warnings']).toEqual(['baseBranch is not decided: origin/feat/3, the branch the work started from, is not fetched\n  run: git fetch origin +refs/heads/feat/3:refs/remotes/origin/feat/3'])
    })
  })

  it('設定に develop_branch が無いと、baseBranch を省き、設定する方法を案内する', async () => {
    await explains('プロジェクトの設定にリポジトリがあり、`develop_branch` が無い場合のテストです。失敗を返さずに `baseBranch` を省き、`develop_branch` を追加する方法を `warnings` に入れることを確認します。')
    const config = projectConfig({ repositories: [{ owner: 'acme', name: 'demo' }] })
    givenStepSync('develop_branch の無い設定がある', () => prepare({ files: { [CONFIG_FILE]: JSON.stringify(config) } }))
    const outcome = await whenStep('session_show を呼ぶ', show)
    await thenStep('baseBranch が無く、設定する方法が warnings に入る', () => {
      expect(outcome.structured).not.toHaveProperty('baseBranch')
      expect(outcome.structured['warnings']).toEqual([containing('baseBranch is not decided: develop_branch is not set for acme/demo')])
    })
  })

  it('rebase の途中でない detached HEAD では、branch を HEAD にし、activeIssue を入れない', async () => {
    await explains('commit を直接チェックアウトした場合のテストです。rebase の途中ではないので、ブランチの名前を推定せずに `HEAD` を返し、`activeIssue` を省くことを確認します。')
    const repository = givenStepSync('作業のリポジトリがある', () => prepare())
    gitForTest(repository, ['checkout', '-q', '--detach'])
    const outcome = await whenStep('session_show を呼ぶ', show)
    await thenStep('branch が HEAD で、activeIssue が無い', () => {
      expect(outcome.structured).toMatchObject({ branch: 'HEAD', repository: 'acme/demo' })
      expect(outcome.structured).not.toHaveProperty('activeIssue')
    })
  })

  it('remote が無いと、ブランチだけを返す', async () => {
    await explains('git の remote が 1 つも無いリポジトリの場合のテストです。失敗と警告を返さずに、ブランチだけを返すことを確認します。')
    givenStepSync('remote の無いリポジトリがある', () => prepareSession({ remotes: {} }))
    const outcome = await whenStep('session_show を呼ぶ', show)
    await thenStep('ブランチだけが返る', () => {
      expect(outcome.structured).toEqual({ branch: 'feat/demo/7' })
    })
  })
})
