// github-ops の repo-settings・workflow-doctor を確かめる。
import { generateKeyPairSync } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import { useIsolatedEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { useFakeDelay } from '../../../../../libs/workflow-core/tests/_helpers/fake-delay.js'
import { makeTemporaryDirectory, writeTree } from '../../../../../libs/workflow-core/tests/_helpers/temporary.js'
import type { ResponseRule } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { explains } from '../../_helpers/explains.js'
import { givenStep, givenStepSync, thenStep, whenStep } from '../../_helpers/step.js'
import { verifies } from '../../_helpers/verifies.js'
import { requestLabels, restRule } from '../../_helpers/github-rules.js'
import { callOperation, startOperation } from '../../_helpers/github-ops-case.js'

// 変更の要求の間隔の待機を、待たずに終える
vi.mock('node:timers/promises', async () => await import('../../../../../libs/workflow-core/tests/_helpers/fake-delay.js'))

useIsolatedEnvironment()
useFakeDelay()

const REPO = '/repos/acme/demo'
const TEMPLATES = path.join(import.meta.dirname, '../../../../../packages/pecot-actions/workflows')
// ワークフローの版はリリースで上がるので、packages/pecot-actions/package.json の版から求める
const RELEASE_TAG = `pecot-actions/v${/"version": "([^"]+)"/u.exec(readFileSync(path.join(import.meta.dirname, '../../../package.json'), 'utf8'))?.[1] ?? ''}`
const absent = (name: string): Record<string, unknown> => ({ path: `.github/workflows/${name}`, present: false })

const settingRules = (secrets: readonly string[], variables: readonly string[]): ResponseRule[] => [
  restRule('GET', REPO, 200, { default_branch: 'main', owner: { type: 'User' } }),
  restRule('GET', `${REPO}/actions/secrets`, 200, { total_count: secrets.length, secrets: secrets.map(name => ({ name })) }),
  restRule('GET', `${REPO}/actions/variables`, 200, { total_count: variables.length, variables: variables.map(name => ({ name, value: `${name}-value` })) }),
]

const INSTALLATION = `${REPO}/installation`
const TOKENS = '/app/installations/7/access_tokens'
const ISSUED_TOKEN = 'ghs_issuedInstallationToken'
const ANY_TEXT: unknown = expect.any(String)
const PERMISSIONS = { contents: 'write', metadata: 'read', secrets: 'read' }
const REGISTERED = { secrets: { PECOT_AGENT_APP_PRIVATE_KEY: true, PECOT_WORKFLOW_APP_PRIVATE_KEY: false }, variables: { PECOT_AGENT_APP_CLIENT_ID: true, PECOT_WORKFLOW_APP_CLIENT_ID: false } }

function appInputs(): Record<string, string> {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs1', format: 'pem' } })
  return { 'client-id': 'Iv23li0000000000', 'private-key': privateKey }
}

function emptyWorkspace(): { environment: { GITHUB_WORKSPACE: string } } {
  return { environment: { GITHUB_WORKSPACE: makeTemporaryDirectory('github-ops-') } }
}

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

  it('workflow-doctor に client-id と private-key を渡すと、App の JWT でインストールの権限を読んで返す', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-26')
    await explains('`workflow-doctor` の、App のインストールの権限の読み取りのテストです。`client-id` と `private-key` がある場合に、`GET /repos/{owner}/{repo}/installation` を Bearer の認証で呼ぶことを確認します。応答の `permissions` は結果に入れ、秘密鍵は出力しません。')
    const setup = givenStepSync('空の作業ディレクトリと、App の Client ID と秘密鍵がある', () => ({ ...emptyWorkspace(), inputs: appInputs() }))
    const github = await givenStep('名前の一覧とインストールを返す GitHub のテストダブルを起動する', async () => await startOperation([...settingRules([], []), restRule('GET', INSTALLATION, 200, { id: 1, permissions: PERMISSIONS })], setup))
    const result = await whenStep('workflow-doctor を呼び出す', async () => await callOperation('workflow-doctor', {}, github, setup))
    await thenStep('インストールの権限を返し、秘密鍵を出力しない', () => {
      expect(result.code).toBe(0)
      expect(result.result).toMatchObject({ secrets: { complete: true }, installation: { permissions: PERMISSIONS } })
      expect(result.github.requests()).toContainEqual(expect.objectContaining({ type: 'rest', path: INSTALLATION, auth: 'Bearer' }))
      expect(result.stdout.replaceAll(/^::add-mask::.*$/gmu, '')).not.toContain('PRIVATE KEY')
      expect(result.stderr).not.toContain('PRIVATE KEY')
    })
  })

  it('workflow-doctor は、GitHub Enterprise Server でも App の JWT を Bearer で送る', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-26')
    await explains('`workflow-doctor` の、GitHub Enterprise Server での認証の形のテストです。host が github.com でない場合も、インストールの取得を Bearer の認証で呼ぶことを確認します。')
    const setup = givenStepSync('host が GitHub Enterprise Server で、App の Client ID と秘密鍵がある', () => ({ environment: { ...emptyWorkspace().environment, GITHUB_SERVER_URL: 'https://ghe.example.com' }, inputs: appInputs() }))
    const github = await givenStep('名前の一覧とインストールを返す GitHub のテストダブルを起動する', async () => await startOperation([...settingRules([], []), restRule('GET', INSTALLATION, 200, { id: 1, permissions: PERMISSIONS })], setup))
    const result = await whenStep('workflow-doctor を呼び出す', async () => await callOperation('workflow-doctor', {}, github, setup))
    await thenStep('インストールの取得を Bearer で送り、権限を返す', () => {
      expect(result.result).toMatchObject({ installation: { permissions: PERMISSIONS } })
      expect(result.github.requests()).toContainEqual(expect.objectContaining({ type: 'rest', path: INSTALLATION, auth: 'Bearer' }))
    })
  })

  it('workflow-doctor でインストールの取得だけが失敗すると、名前の一覧と installation_error を返す', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-27')
    await explains('`workflow-doctor` の、インストールの取得の失敗のテストです。インストールの取得だけが 404 になっても、成功のまま、secret と variable の名前と `installation_error` を返すことを確認します。')
    const setup = givenStepSync('空の作業ディレクトリと、App の Client ID と秘密鍵がある', () => ({ ...emptyWorkspace(), inputs: appInputs() }))
    const github = await givenStep('インストールの取得だけ 404 を返す GitHub のテストダブルを起動する', async () => await startOperation([...settingRules(['ALPHA'], []), restRule('GET', INSTALLATION, 404, { message: 'Not Found' })], setup))
    const result = await whenStep('workflow-doctor を呼び出す', async () => await callOperation('workflow-doctor', {}, github, setup))
    await thenStep('終了コード 0 で、名前の一覧と installation_error を返し、installation を返さない', () => {
      expect(result.code).toBe(0)
      expect(result.result).toMatchObject({ secrets: { names: ['ALPHA'], complete: true }, installation_error: ANY_TEXT })
      expect(result.result).not.toHaveProperty('installation')
    })
  })

  it('workflow-doctor に空の token と App の鍵を渡すと、発行したトークンで名前の一覧を読み、トークンを失効させる', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-30')
    await explains('`workflow-doctor` の、トークンの発行のテストです。`token` が空で App の鍵がある場合に、トークンを発行することを確認します。トークンが届く範囲は、このリポと `secrets`・`actions_variables` の `read` だけです。名前の一覧は発行したトークンで読み、読んだ後にトークンを失効させ、トークンの値は出力しません。')
    const setup = givenStepSync('空の作業ディレクトリと、空の token と App の鍵がある', () => ({ ...emptyWorkspace(), inputs: { token: '', ...appInputs() } }))
    const github = await givenStep('インストール・トークン・名前の一覧を返す GitHub のテストダブルを起動する', async () => await startOperation([
      ...settingRules(['ALPHA'], ['BETA']),
      restRule('GET', INSTALLATION, 200, { id: 7, permissions: PERMISSIONS }),
      restRule('POST', TOKENS, 201, { token: ISSUED_TOKEN, expires_at: '2030-01-01T00:00:00Z' }),
      restRule('DELETE', '/installation/token', 204),
    ], setup))
    const result = await whenStep('workflow-doctor を呼び出す', async () => await callOperation('workflow-doctor', {}, github, setup))
    await thenStep('名前の一覧を返し、トークンをこのリポと 2 つの権限に絞って発行し、失効させ、値を出力しない', () => {
      expect(result.code).toBe(0)
      expect(result.result).toMatchObject({ secrets: { names: ['ALPHA'], complete: true }, variables: { names: ['BETA'], complete: true }, installation: { permissions: PERMISSIONS } })
      expect(result.github.requests()).toContainEqual(expect.objectContaining({ method: 'POST', path: TOKENS, auth: 'Bearer', body: { repositories: ['demo'], permissions: { secrets: 'read', actions_variables: 'read' } } }))
      expect(requestLabels(result.github.requests()).at(-1)).toBe('DELETE /installation/token')
      expect(`${result.stdout.replaceAll(/^::add-mask::.*$/gmu, '')}${result.stderr}`).not.toContain(ISSUED_TOKEN)
    })
  })

  it('もし空の token の workflow-doctor でインストールの取得が 3 回とも 500 なら、名前の一覧を返さず、理由を 1 行で出力する', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-31')
    await explains('`workflow-doctor` の、インストールの取得の失敗のテストです。`token` が空で、インストールの取得が 3 回とも 500 の場合に、成功のまま、secret と variable を `complete: false` で返すことを確認します。トークンは発行せず、理由を標準エラーに 1 行で出力します。')
    const setup = givenStepSync('空の作業ディレクトリと、空の token・App の鍵・registered がある', () => ({ ...emptyWorkspace(), inputs: { token: '', registered: JSON.stringify(REGISTERED), ...appInputs() } }))
    const github = await givenStep('インストールの取得に 500 を返す GitHub のテストダブルを起動する', async () => await startOperation([{ ...restRule('GET', INSTALLATION, 500, { message: 'Server Error' }), times: 3 }], setup))
    const result = await whenStep('workflow-doctor を呼び出す', async () => await callOperation('workflow-doctor', {}, github, setup))
    await thenStep('終了コード 0 で、名前の一覧を complete: false にし、取得を 3 回だけ要求して、理由を 1 行で出力する', () => {
      expect(result.code).toBe(0)
      expect(result.result).toMatchObject({ secrets: { names: [], complete: false }, variables: { names: [], complete: false }, registered: REGISTERED, installation_error: ANY_TEXT })
      expect(requestLabels(result.github.requests())).toEqual([`GET ${INSTALLATION}`, `GET ${INSTALLATION}`, `GET ${INSTALLATION}`])
      expect(result.stderr.split('\n').filter(line => line.startsWith('workflow-doctor: the names of the secrets and variables were not read:'))).toEqual([expect.stringContaining('500')])
    })
  })

  it('もし空の token の workflow-doctor でトークンの発行が 3 回とも 500 なら、名前の一覧を返さず、理由を 1 行で出力する', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-32')
    await explains('`workflow-doctor` の、トークンの発行の失敗のテストです。`token` が空で、トークンの発行が 3 回とも 500 の場合に、成功のまま、secret と variable を `complete: false` で返すことを確認します。発行は 3 回だけ要求し、理由を標準エラーに 1 行で出力します。')
    const setup = givenStepSync('空の作業ディレクトリと、空の token・App の鍵・registered がある', () => ({ ...emptyWorkspace(), inputs: { token: '', registered: JSON.stringify(REGISTERED), ...appInputs() } }))
    const github = await givenStep('トークンの発行に 500 を返す GitHub のテストダブルを起動する', async () => await startOperation([
      restRule('GET', INSTALLATION, 200, { id: 7, permissions: PERMISSIONS }),
      { ...restRule('POST', TOKENS, 500, { message: 'Server Error' }), times: 3 },
    ], setup))
    const result = await whenStep('workflow-doctor を呼び出す', async () => await callOperation('workflow-doctor', {}, github, setup))
    await thenStep('終了コード 0 で、名前の一覧を complete: false にし、発行を 3 回だけ要求して、理由を 1 行で出力する', () => {
      expect(result.code).toBe(0)
      expect(result.result).toMatchObject({ secrets: { names: [], complete: false }, variables: { names: [], complete: false }, installation: { permissions: PERMISSIONS } })
      expect(requestLabels(result.github.requests())).toEqual([`GET ${INSTALLATION}`, `POST ${TOKENS}`, `POST ${TOKENS}`, `POST ${TOKENS}`])
      expect(result.stderr.split('\n').filter(line => line.startsWith('workflow-doctor: the names of the secrets and variables were not read:'))).toEqual([expect.stringContaining('500')])
    })
  })

  it('もし workflow-doctor が発行したトークンの失効に失敗するなら、結果を変えずに warning を 1 行出力する', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-33')
    await explains('`workflow-doctor` の、トークンの失効の失敗のテストです。失効の要求が 500 になっても、成功のまま、読んだ名前の一覧を返すことを確認します。失効できなかったことは、warning の 1 行で出力し、トークンの値は出力しません。')
    const setup = givenStepSync('空の作業ディレクトリと、空の token と App の鍵がある', () => ({ ...emptyWorkspace(), inputs: { token: '', ...appInputs() } }))
    const github = await givenStep('トークンの失効にだけ 500 を返す GitHub のテストダブルを起動する', async () => await startOperation([
      ...settingRules(['ALPHA'], ['BETA']),
      restRule('GET', INSTALLATION, 200, { id: 7, permissions: PERMISSIONS }),
      restRule('POST', TOKENS, 201, { token: ISSUED_TOKEN, expires_at: '2030-01-01T00:00:00Z' }),
      restRule('DELETE', '/installation/token', 500, { message: 'Server Error' }),
    ], setup))
    const result = await whenStep('workflow-doctor を呼び出す', async () => await callOperation('workflow-doctor', {}, github, setup))
    await thenStep('終了コード 0 で名前の一覧を返し、warning を 1 行出力して、トークンの値を出力しない', () => {
      expect(result.code).toBe(0)
      expect(result.result).toMatchObject({ secrets: { names: ['ALPHA'], complete: true }, variables: { names: ['BETA'], complete: true } })
      expect(result.stderr.split('\n').filter(line => line.startsWith('warning: the token that read the names of the secrets and variables was not revoked:'))).toEqual([expect.stringContaining('500')])
      expect(`${result.stdout.replaceAll(/^::add-mask::.*$/gmu, '')}${result.stderr}`).not.toContain(ISSUED_TOKEN)
    })
  })

  it('workflow-doctor に registered を渡すと、token が空でも registered を結果に入れて返す', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-28')
    await explains('`workflow-doctor` の、登録の有無の受け渡しのテストです。`token` が空で `registered` がある場合に、GitHub を呼ばずに `registered` を結果に入れることを確認します。secret と variable は `complete: false` になります。')
    const setup = givenStepSync('空の作業ディレクトリと、空の token と registered がある', () => ({ ...emptyWorkspace(), inputs: { token: '', registered: JSON.stringify(REGISTERED) } }))
    const github = await givenStep('応答の無い GitHub のテストダブルを起動する', async () => await startOperation([], setup))
    const result = await whenStep('workflow-doctor を呼び出す', async () => await callOperation('workflow-doctor', {}, github, setup))
    await thenStep('終了コード 0 で registered を返し、GitHub を呼ばない', () => {
      expect(result.code).toBe(0)
      expect(result.result).toMatchObject({ secrets: { names: [], complete: false }, variables: { names: [], complete: false }, registered: REGISTERED })
      expect(result.github.requests()).toEqual([])
    })
  })

  it('もし workflow-doctor の registered が登録の有無の JSON でないなら、GitHub を呼ばずに invalid-input を返す', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-29')
    await explains('`workflow-doctor` の、`registered` の形の誤りのテストです。`registered` が登録の有無の JSON の形でない場合に、GitHub を呼ばずに `invalid-input` を返すことを確認します。')
    const setup = givenStepSync('空の作業ディレクトリと、形の違う registered がある', () => ({ ...emptyWorkspace(), inputs: { registered: '{"secrets": ["ALPHA"]}' } }))
    const github = await givenStep('応答の無い GitHub のテストダブルを起動する', async () => await startOperation([], setup))
    const result = await whenStep('workflow-doctor を呼び出す', async () => await callOperation('workflow-doctor', {}, github, setup))
    await thenStep('終了コード 1 と invalid-input の結果の行を返す', () => {
      expect(result.code).toBe(1)
      expect(result.line).toMatchObject({ ok: false, error: { kind: 'invalid-input' } })
      expect(result.github.requests()).toEqual([])
    })
  })
})
