// pr_attachment_render と pr_attachment_create のテストが共通で使う、GitHub のテストダブルと一時のリポ。
// 一時ブランチの ID は、各テストのファイルが newOpsId を差し替えて OPS_ID に固定する。
import { readFileSync } from 'node:fs'

import { afterEach } from 'vitest'

import { JSON_NULL } from '@pecot/workflow-core/domain/json-null.js'
import { getEnvironmentVariableName } from '@pecot/workflow-core/infra/github/auth.js'
import { setEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { startFakeGithub } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import type { FakeGithub, ResponseRule } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { HOST, openWorkspace } from './workspace.js'
import type { Workspace } from './workspace.js'

const OPS_ID = 'abc12345'
export const BASE = '/repos/acme/demo'
export const WORKFLOW = `${BASE}/actions/workflows/pecot-github-ops.yml`
export const RUN_URL = `https://${HOST}/acme/demo/actions/runs/5`

export function rule(method: string, path_: string, status: number, body: unknown): ResponseRule {
  return { match: { method, path: path_ }, respond: typeof body === 'string' ? { status, text: body } : { status, body }, times: 100 }
}

// 起動を受け、完了した実行を返し、job のログに結果の行を出す
export function finishedRun(operation: string, resultLine: string): readonly ResponseRule[] {
  const run = { id: 5, name: `pecot github-ops ${operation} ${OPS_ID}`, status: 'completed', html_url: RUN_URL }
  return [
    rule('GET', BASE, 200, { full_name: 'acme/demo', default_branch: 'main' }),
    rule('POST', `${WORKFLOW}/dispatches`, 204, {}),
    rule('GET', `${WORKFLOW}/runs`, 200, { workflow_runs: [run] }),
    rule('GET', `${BASE}/actions/runs/5`, 200, run),
    rule('GET', `${BASE}/actions/runs/5/jobs`, 200, { jobs: [{ id: 9, conclusion: 'success' }] }),
    rule('GET', `${BASE}/actions/jobs/9/logs`, 200, `2026-01-01T00:00:01Z ${resultLine}\n`),
  ]
}

export const DISPATCH = `${WORKFLOW}/dispatches`

// eslint-disable-next-line security/detect-non-literal-fs-filename -- リポにあるワークフローのパスだけを読む
const CURRENT_WORKFLOW = readFileSync(new URL('../../workflows/pecot-github-ops.yml', import.meta.url)).toString('base64')

/**
画像を送る前に読む、PR 7 の本文と、既定のブランチの pecot-github-ops.yml。本文が空の PR では、GitHub は body を null にする
*/
export function attachable(body?: string): readonly ResponseRule[] {
  return [
    rule('GET', `${BASE}/pulls/7`, 200, { number: 7, body: body ?? JSON_NULL }),
    rule('GET', `${BASE}/contents/.github/workflows/pecot-github-ops.yml`, 200, { type: 'file', encoding: 'base64', content: CURRENT_WORKFLOW }),
  ]
}

/**
一時ブランチの一覧。names のブランチが remote に残っている
*/
export function remaining(names: readonly string[]): ResponseRule {
  return rule('GET', `${BASE}/git/matching-refs/heads/pecot-attach/`, 200, names.map(name => ({ ref: `refs/heads/${name}`, object: { sha: 'a'.repeat(40) } })))
}

// 既定のブランチに pecot-github-ops.yml が無いリポ
export const WITHOUT_WORKFLOW: readonly ResponseRule[] = [
  { match: { method: 'GET', path: '/repos/acme/demo' }, respond: { status: 200, body: { full_name: 'acme/demo', default_branch: 'main' } }, times: 10 },
  { match: { method: 'POST', path: DISPATCH }, respond: { status: 404, body: { message: 'Not Found' } }, times: 10 },
]

export type SetUp = (rules: readonly ResponseRule[]) => Promise<{ readonly workspace: Workspace, readonly github: FakeGithub }>

/**
GitHub のテストダブルと一時のリポを用意する関数を返す。テストダブルは、テストごとに閉じる
*/
export function useAttachmentWorkspace(): SetUp {
  const opened: FakeGithub[] = []
  afterEach(async () => {
    await Promise.all(opened.splice(0).map(async (github) => {
      await github.close()
    }))
  })
  return async (rules) => {
    const github = await startFakeGithub(rules)
    opened.push(github)
    const workspace = openWorkspace()
    setEnvironment({ PECOT_GITHUB_API_URL: github.url, [getEnvironmentVariableName(HOST)]: 'ghs_faketoken' })
    return { workspace, github }
  }
}

export function temporaryBranches(workspace: Readonly<Workspace>, prefix: string): readonly string[] {
  return workspace.remoteGit(['for-each-ref', '--format=%(refname:short)', `refs/heads/${prefix}/`]).split('\n').filter(line => line !== '')
}
