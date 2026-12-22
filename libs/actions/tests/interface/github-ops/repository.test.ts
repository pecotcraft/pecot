// github-ops の repo-settings・workflow-doctor を確かめる。
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { useIsolatedEnvironment } from '../../../../workflow-core/tests/_helpers/environment.js'
import { makeTemporaryDirectory, writeTree } from '../../../../workflow-core/tests/_helpers/temporary.js'
import type { ResponseRule } from '../../../../workflow-core/tests/_helpers/fake-github/server.js'
import { explains } from '../../_helpers/explains.js'
import { givenStep, givenStepSync, thenStep, whenStep } from '../../_helpers/step.js'
import { verifies } from '../../_helpers/verifies.js'
import { restRule } from '../../_helpers/github-rules.js'
import { callOperation, startOperation } from '../../_helpers/github-ops-case.js'

useIsolatedEnvironment()

const REPO = '/repos/acme/demo'
const TEMPLATES = path.join(import.meta.dirname, '../../../../../actions/workflows')
// ワークフローの版はリリースで上がるので、libs/actions/package.json の版から求める
const RELEASE_TAG = `pecot-actions/v${/"version": "([^"]+)"/u.exec(readFileSync(path.join(import.meta.dirname, '../../../package.json'), 'utf8'))?.[1] ?? ''}`
const absent = (name: string): Record<string, unknown> => ({ path: `.github/workflows/${name}`, present: false })

const settingRules = (secrets: readonly string[], variables: readonly string[]): ResponseRule[] => [
  restRule('GET', REPO, 200, { default_branch: 'main', owner: { type: 'User' } }),
  restRule('GET', `${REPO}/actions/secrets`, 200, { total_count: secrets.length, secrets: secrets.map(name => ({ name })) }),
  restRule('GET', `${REPO}/actions/variables`, 200, { total_count: variables.length, variables: variables.map(name => ({ name, value: `${name}-value` })) }),
]

describe('github ops', () => {
  it('repo-settings は、マージ後にブランチを消す設定・既定のブランチ・持ち主の種類を返す', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-12')
    await explains('`repo-settings` のテストです。リポの設定を読み、`delete_branch_on_merge`・既定のブランチ・持ち主の種類を、GitHub が返した値のまま返すことを確認します。')
    const github = await givenStep('リポの設定を返す GitHub のテストダブルを起動する', async () => await startOperation([restRule('GET', REPO, 200, { default_branch: 'trunk', delete_branch_on_merge: false, owner: { type: 'User' } })]))
    const result = await whenStep('repo-settings を呼び出す', async () => await callOperation('repo-settings', {}, github))
    await thenStep('終了コード 0 と、GitHub が返した値のままの result を返す', () => {
      expect(result.code).toBe(0)
      expect(result.result).toEqual({ delete_branch_on_merge: false, default_branch: 'trunk', owner_type: 'User' })
    })
  })

  it('repo-settings で delete_branch_on_merge が返らないと、値の無い成功にせず github-auth を返す', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-12')
    await explains('`repo-settings` の権限の不足のテストです。token に `contents: write` が無く、応答が `delete_branch_on_merge` を含まない場合に、成功にせず `github-auth` を返すことを確認します。')
    const github = await givenStep('delete_branch_on_merge を含まない設定を返す GitHub のテストダブルを起動する', async () => await startOperation([restRule('GET', REPO, 200, { default_branch: 'main', owner: { type: 'User' } })]))
    const result = await whenStep('repo-settings を呼び出す', async () => await callOperation('repo-settings', {}, github))
    await thenStep('終了コード 1 と github-auth の結果の行を返す', () => {
      expect(result.code).toBe(1)
      expect(result.line).toMatchObject({ ok: false, error: { kind: 'github-auth' } })
    })
  })

  it('workflow-doctor は、secret と variable の名前と、置いた pecot-actions のワークフローの目印を返し、値を返さない', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-13')
    await explains('`workflow-doctor` のテストです。secret と variable の名前を名前順で返し、checkout した pecot-actions のワークフローの名前と action の参照を返すことを確認します。variable の値は返しません。')
    const workspace = givenStepSync('pecot-board-sync.yml を置いた作業ディレクトリを作成する', () => {
      const directory = makeTemporaryDirectory('github-ops-')
      writeTree(directory, { '.github/workflows/pecot-board-sync.yml': readFileSync(path.join(TEMPLATES, 'pecot-board-sync.yml'), 'utf8') })
      return directory
    })
    const setup = { environment: { GITHUB_WORKSPACE: workspace } }
    const github = await givenStep('secret と variable の一覧を返す GitHub のテストダブルを起動する', async () => await startOperation(settingRules(['ZED', 'ALPHA'], ['PECOT_PROJECT']), setup))
    const result = await whenStep('workflow-doctor を呼び出す', async () => await callOperation('workflow-doctor', {}, github, setup))
    await thenStep('名前とワークフローの目印だけを返し、variable の値と GraphQL の要求を含まない', () => {
      expect(result.code).toBe(0)
      expect(result.result).toEqual({
        secrets: { names: ['ALPHA', 'ZED'], complete: true },
        variables: { names: ['PECOT_PROJECT'], complete: true },
        workflows: [
          {
            path: '.github/workflows/pecot-board-sync.yml',
            present: true,
            template: 'board-sync',
            version: expect.any(Number),
            has_pecot_action_step: true,
            pecot_actions: [{ action: 'session-finish', tag: RELEASE_TAG }, { action: 'board-sync', tag: RELEASE_TAG }],
            npx_lines: [],
          },
          absent('pecot-review.yml'),
          absent('pecot-handoff.yml'),
          absent('pecot-github-ops.yml'),
        ],
      })
      expect(result.stdout).not.toContain('PECOT_PROJECT-value')
      expect(result.github.requests()).not.toContainEqual(expect.objectContaining({ type: 'graphql' }))
    })
  })

  it('workflow-doctor で secret の一覧が読めないと、読めた名前を返し、complete を false にする', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-13')
    await explains('`workflow-doctor` の権限の不足のテストです。secret の一覧が 403 で読めない場合に、失敗にせず、secret の `complete` を false にして返すことを確認します。')
    const rules = [
      restRule('GET', REPO, 200, { default_branch: 'main', owner: { type: 'User' } }),
      restRule('GET', `${REPO}/actions/secrets`, 403, { message: 'Resource not accessible by integration' }),
      restRule('GET', `${REPO}/actions/variables`, 200, { total_count: 0, variables: [] }),
    ]
    const workspace = givenStepSync('空の作業ディレクトリを作成する', () => makeTemporaryDirectory('github-ops-'))
    const setup = { environment: { GITHUB_WORKSPACE: workspace } }
    const github = await givenStep('secret の一覧だけ 403 を返す GitHub のテストダブルを起動する', async () => await startOperation(rules, setup))
    const result = await whenStep('workflow-doctor を呼び出す', async () => await callOperation('workflow-doctor', {}, github, setup))
    await thenStep('終了コード 0 で、secret の complete だけが false の result を返す', () => {
      expect(result.code).toBe(0)
      expect(result.result).toMatchObject({ secrets: { names: [], complete: false }, variables: { names: [], complete: true } })
    })
  })
})
