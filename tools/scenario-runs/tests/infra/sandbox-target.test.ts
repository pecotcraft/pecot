/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { requireSandboxGhCall, requireSandboxToolCall, sandboxTarget, secondEnvironment } from '../../src/infra/sandbox-target.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'
import { thrownMessage } from '../_helpers/thrown.js'

testFeature('SCENARIO_RUNS-COMMAND-COMMON')

describe('sandboxTarget', () => {
  it('作業ブランチの末尾に Issue の番号があると、検証用のリポとボードと名前の接頭辞を返す', async () => {
    await explains('検証用の場所を決める関数のテストです。作業ブランチが `/<数字>` で終わり、環境変数 `PECOT_CUJ_ISSUE` が無い場合に、検証用のリポとボードと、sweep の正規表現に合う名前の接頭辞を返すことを確認します。')
    const input = givenStepSync('作業ブランチが claude/project-thread-5k872b/1097 で、環境変数 PECOT_CUJ_ISSUE が無い', () => ({ branch: 'claude/project-thread-5k872b/1097', environment: {} }))
    const target = whenStepSync('sandboxTarget を呼び出す', () => sandboxTarget(input))
    thenStepSync('リポが pecotcraft/pecot-sandbox、ボードが pecotcraft の 3 番になる', () => {
      expect(target).toMatchObject({ owner: 'pecotcraft', repo: 'pecotcraft/pecot-sandbox', projectNumber: 3, issue: 1097 })
    })
    thenStepSync('題の接頭辞が [cuj 1097-<4 文字>]、ブランチの接頭辞が cuj/1097-<4 文字> になる', () => {
      expect(target.titlePrefix).toMatch(/^\[cuj 1097-[\da-z]{4}\]$/)
      expect(target.branchPrefix).toBe(`cuj/1097-${target.titlePrefix.slice(-5, -1)}`)
    })
  })

  it('環境変数 PECOT_CUJ_ISSUE があると、作業ブランチより先にその番号を使う', async () => {
    await explains('検証用の場所を決める関数のテストです。Issue の番号の無いブランチから再実行する場合に、環境変数 `PECOT_CUJ_ISSUE` の番号を名前に使うことを確認します。')
    const input = givenStepSync('作業ブランチが main で、PECOT_CUJ_ISSUE に 1200 を設定している', () => ({ branch: 'main', environment: { PECOT_CUJ_ISSUE: '1200' } }))
    const target = whenStepSync('sandboxTarget を呼び出す', () => sandboxTarget(input))
    thenStepSync('題の接頭辞が [cuj 1200-<4 文字>] になる', () => {
      expect(target.titlePrefix).toMatch(/^\[cuj 1200-[\da-z]{4}\]$/)
    })
  })

  it('PECOT_SANDBOX_REPOSITORY と PECOT_SANDBOX_PROJECT_NUMBER があると、そのリポとボードを返す', async () => {
    await explains('検証用の場所を決める関数のテストです。CI が CI 専用のリポとボードを環境変数で渡した場合に、既定の pecot-sandbox とボード 3 に替えて、そのリポとボードを返すことを確認します。')
    const input = givenStepSync('PECOT_SANDBOX_REPOSITORY に pecotcraft/pecot-ci-sandbox、PECOT_SANDBOX_PROJECT_NUMBER に 33 を設定している', () => ({ branch: 'claude/x/1422', environment: { PECOT_SANDBOX_REPOSITORY: 'pecotcraft/pecot-ci-sandbox', PECOT_SANDBOX_PROJECT_NUMBER: '33' } }))
    const target = whenStepSync('sandboxTarget を呼び出す', () => sandboxTarget(input))
    thenStepSync('リポが pecotcraft/pecot-ci-sandbox、ボードが 33 番になる', () => {
      expect(target).toMatchObject({ owner: 'pecotcraft', repo: 'pecotcraft/pecot-ci-sandbox', projectNumber: 33, issue: 1422 })
    })
  })

  it.each([
    { case: 'pecotcraft 以外の owner のリポ', environment: { PECOT_SANDBOX_REPOSITORY: 'someone/pecot-ci-sandbox' }, expected: 'PECOT_SANDBOX_REPOSITORY' },
    { case: '数字でないボードの番号', environment: { PECOT_SANDBOX_PROJECT_NUMBER: 'x' }, expected: 'PECOT_SANDBOX_PROJECT_NUMBER' },
  ])('環境変数が $case なら、書き込みの前に中止する', async ({ environment, expected }) => {
    await explains('検証用の場所を決める関数のテストです。環境変数のリポかボードの値が形式に合わない場合は、書き先を決めずに例外を送出することを確認します。')
    const input = givenStepSync('形に合わない環境変数を設定している', () => ({ branch: 'claude/x/1422', environment }))
    const message = whenStepSync('sandboxTarget を呼び出す', () => thrownMessage(() => sandboxTarget(input)))
    thenStepSync('環境変数の名前を示す例外を送出する', () => {
      expect(message).toContain(expected)
    })
  })

  it('Issue の番号を決められないと、書き込みの前に中止する', async () => {
    await explains('検証用の場所を決める関数のテストです。作業ブランチが Issue の番号で終わらず、環境変数も無い場合に、名前を返さずに例外を送出することを確認します（FR-019）。')
    const input = givenStepSync('作業ブランチが main で、PECOT_CUJ_ISSUE が無い', () => ({ branch: 'main', environment: {} }))
    const message = whenStepSync('sandboxTarget を呼び出す', () => thrownMessage(() => sandboxTarget(input)))
    thenStepSync('検証用の名前に使う Issue の番号を決められないことを示す例外を送出する', () => {
      expect(message).toContain('cannot determine the Issue number')
      expect(message).toContain('PECOT_CUJ_ISSUE')
    })
  })
})

// 処理が投げた例外のメッセージ。投げなければ undefined
function errorMessage(action: () => void): string | undefined {
  try {
    action()
    return undefined
  }
  catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

describe('requireSandboxToolCall', () => {
  it.each([
    { case: '読むだけのツール', name: 'issue_read', arguments_: { owner: 'pecotcraft', repo: 'pecot', issue_number: 1 } },
    { case: '検証用のリポへの書き込み', name: 'issue_write', arguments_: { method: 'create', owner: 'pecotcraft', repo: 'pecot-sandbox', title: 't' } },
    { case: '検証用のボードへの書き込み', name: 'projects_write', arguments_: { method: 'add_project_item', owner: 'pecotcraft', project_number: 3, item_owner: 'pecotcraft', item_repo: 'pecot-sandbox' } },
    { case: '作った project への書き込み', name: 'projects_write', arguments_: { method: 'update_project_item', owner: 'pecotcraft', project_number: 42 } },
  ])('$case は通す', async ({ name, arguments_ }) => {
    await explains('公式の MCP の書き先を確かめる関数のテストです。読むだけのツールと、検証用のリポ・ボード・このテストが作った project への書き込みの場合に、例外を送出しないことを確認します。')
    const allowed = givenStepSync('このテストが 42 番の project を作った', () => new Set([42]))
    const message = whenStepSync('requireSandboxToolCall を呼び出す', () => errorMessage(() => {
      requireSandboxToolCall(name, arguments_, allowed)
    }))
    thenStepSync('例外を送出しない', () => {
      expect(message).toBeUndefined()
    })
  })

  it.each([
    { case: 'ほかのリポ', name: 'issue_write', arguments_: { method: 'create', owner: 'pecotcraft', repo: 'pecot' }, reason: 'issue_write の repo が pecot です' },
    { case: 'ほかの owner', name: 'create_branch', arguments_: { owner: 'someone', repo: 'pecot-sandbox' }, reason: 'create_branch の owner が someone です' },
    { case: 'owner が無い', name: 'add_issue_comment', arguments_: { repo: 'pecot-sandbox' }, reason: 'add_issue_comment の owner がありません' },
    { case: 'ほかのボード', name: 'projects_write', arguments_: { method: 'update_project_item', owner: 'pecotcraft', project_number: 1 }, reason: 'projects_write の project_number が 1 です' },
    { case: 'ほかのリポの item', name: 'projects_write', arguments_: { method: 'add_project_item', owner: 'pecotcraft', project_number: 3, item_owner: 'pecotcraft', item_repo: 'pecot' }, reason: 'projects_write の item_repo が pecot です' },
  ])('$case への書き込みは、呼ぶ前に例外を投げる', async ({ name, arguments_, reason }) => {
    await explains('公式の MCP の書き先を確かめる関数のテストです。検証用のリポとボードの外へ書き込む場合は、書き先を含む例外を送出することを確認します。')
    const call = givenStepSync('検証用の外を指す引数がある', () => arguments_)
    const message = whenStepSync('requireSandboxToolCall を呼び出す', () => thrownMessage(() => {
      requireSandboxToolCall(name, call)
    }))
    thenStepSync('止めた理由の例外を送出する', () => {
      expect(message).toBe(`検証用のリポとボード（pecotcraft/pecot-sandbox・pecotcraft の 3 番）の外へ書き込もうとしたので止めました: ${reason}`)
    })
  })
})

describe('requireSandboxGhCall', () => {
  it.each([
    { case: '読むだけの api', arguments_: ['api', 'repos/pecotcraft/pecot/contents/README.md'] },
    { case: '読むだけのサブコマンド', arguments_: ['run', 'view', '1', '-R', 'pecotcraft/pecot'] },
    { case: '検証用のリポへの api の書き込み', arguments_: ['api', '-X', 'PUT', 'repos/pecotcraft/pecot-sandbox/actions/variables/A'] },
    { case: '検証用のリポへのサブコマンドの書き込み', arguments_: ['pr', 'merge', '1', '--repo', 'pecotcraft/pecot-sandbox', '--squash'] },
    { case: '-X GET を指定した -f の付いた api', arguments_: ['api', '-X', 'GET', 'repos/pecotcraft/pecot/issues', '-f', 'state=open'] },
    { case: 'ヘッダと jq の値を持つ読むだけの api', arguments_: ['api', '-H', 'Accept: application/vnd.github+json', '-i', '--paginate', '--jq', '.[]', 'repos/pecotcraft/pecot/issues'] },
    { case: '-H の後に書き先を置いた検証用のリポへの書き込み', arguments_: ['api', '-H', 'Accept: application/vnd.github+json', '-XPOST', 'repos/pecotcraft/pecot-sandbox/issues'] },
  ])('$case は通す', async ({ arguments_ }) => {
    await explains('gh の書き先を確かめる関数のテストです。読むだけの呼び出しと、検証用のリポへの書き込みの場合に、例外を送出しないことを確認します。')
    const call = givenStepSync('gh の引数がある', () => arguments_)
    const message = whenStepSync('requireSandboxGhCall を呼び出す', () => errorMessage(() => {
      requireSandboxGhCall(call)
    }))
    thenStepSync('例外を送出しない', () => {
      expect(message).toBeUndefined()
    })
  })

  it.each([
    { case: '-f の付いた api', arguments_: ['api', 'repos/pecotcraft/pecot/issues', '-f', 'title=x'], target: 'pecotcraft/pecot' },
    { case: 'DELETE の api', arguments_: ['api', '--method=DELETE', 'repos/pecotcraft/pecot/git/refs/heads/x'], target: 'pecotcraft/pecot' },
    { case: '--input の付いた api', arguments_: ['api', 'repos/pecotcraft/pecot/issues', '--input', 'body.json'], target: 'pecotcraft/pecot' },
    { case: '--input= の付いた api', arguments_: ['api', 'repos/pecotcraft/pecot/issues', '--input=-'], target: 'pecotcraft/pecot' },
    { case: '値を続けた -f の付いた api', arguments_: ['api', 'repos/pecotcraft/pecot/issues', '-ftitle=x'], target: 'pecotcraft/pecot' },
    { case: '値を続けた -F の付いた api', arguments_: ['api', 'repos/pecotcraft/pecot/issues', '-Fnumber=1'], target: 'pecotcraft/pecot' },
    { case: '-i と続けた -f の付いた api', arguments_: ['api', 'repos/pecotcraft/pecot/issues', '-iftitle=x'], target: 'pecotcraft/pecot' },
    { case: '--field= の付いた api', arguments_: ['api', 'repos/pecotcraft/pecot/issues', '--field=number=1'], target: 'pecotcraft/pecot' },
    { case: '--raw-field= の付いた api', arguments_: ['api', 'repos/pecotcraft/pecot/issues', '--raw-field=title=x'], target: 'pecotcraft/pecot' },
    { case: '-XPOST の api', arguments_: ['api', '-XPOST', 'repos/pecotcraft/pecot/issues'], target: 'pecotcraft/pecot' },
    { case: '-X=PATCH の api', arguments_: ['api', '-X=PATCH', 'repos/pecotcraft/pecot/issues/1'], target: 'pecotcraft/pecot' },
    { case: '--method POST の api', arguments_: ['api', '--method', 'post', 'repos/pecotcraft/pecot/issues'], target: 'pecotcraft/pecot' },
    { case: '書き先がリポでない api の書き込み', arguments_: ['api', 'graphql', '-f', 'query=mutation{}'], target: '不明' },
    { case: 'リポの無いサブコマンド', arguments_: ['workflow', 'run', 'ci.yml'], target: '不明' },
  ])('$case は、実行前に例外を投げる', async ({ arguments_, target }) => {
    await explains('gh の書き先を確かめる関数のテストです。検証用のリポの外か、書き先の分からない書き込みの場合は、書き先を含む例外を送出することを確認します。')
    const call = givenStepSync('検証用の外か書き先の分からない gh の引数がある', () => arguments_)
    const message = whenStepSync('requireSandboxGhCall を呼び出す', () => thrownMessage(() => {
      requireSandboxGhCall(call)
    }))
    thenStepSync('書き先を含む例外を送出する', () => {
      expect(message).toContain('検証用のリポ（pecotcraft/pecot-sandbox）の外へ gh で書き込もうとしたので止めました')
      expect(message).toContain(`（書き先 ${target}）`)
    })
  })
})

describe('secondEnvironment', () => {
  it('2 つ目のリポとボードの環境変数があると、1 つ目と同じ名前の環境変数で返す', async () => {
    await explains('2 つ目のテスト環境の書き先を読む関数のテストです。CI が 2 つ目のリポとボードを環境変数で渡した場合に、1 つ目の書き先と同じ名前の環境変数にして返すことを確認します。')
    const environment = givenStepSync('2 つ目のリポに pecotcraft/pecot-ci-sandbox-2、2 つ目のボードに 34 を設定している', () => ({ PECOT_SANDBOX_SECOND_REPOSITORY: 'pecotcraft/pecot-ci-sandbox-2', PECOT_SANDBOX_SECOND_PROJECT_NUMBER: '34' }))
    const second = whenStepSync('secondEnvironment を呼び出す', () => secondEnvironment(environment))
    thenStepSync('PECOT_SANDBOX_REPOSITORY と PECOT_SANDBOX_PROJECT_NUMBER に、2 つ目の値が入る', () => {
      expect(second).toEqual({ PECOT_SANDBOX_REPOSITORY: 'pecotcraft/pecot-ci-sandbox-2', PECOT_SANDBOX_PROJECT_NUMBER: '34' })
    })
  })

  it('2 つ目のボードの環境変数が無いと、2 つ目のテスト環境は無いと返す', async () => {
    await explains('2 つ目のテスト環境の書き先を読む関数のテストです。リポとボードのどちらかが無い場合に、`undefined` を返すことを確認します。')
    const environment = givenStepSync('PECOT_SANDBOX_SECOND_REPOSITORY だけを設定している', () => ({ PECOT_SANDBOX_SECOND_REPOSITORY: 'pecotcraft/pecot-ci-sandbox-2' }))
    const second = whenStepSync('secondEnvironment を呼び出す', () => secondEnvironment(environment))
    thenStepSync('undefined を返す', () => {
      expect(second).toBeUndefined()
    })
  })

  it('2 つ目のリポが pecotcraft 以外の owner なら、書き込みの前に中止する', async () => {
    await explains('2 つ目のテスト環境の書き先を読む関数のテストです。リポの owner が `pecotcraft` でない場合に、書き先を決めずに例外を送出することを確認します。')
    const environment = givenStepSync('PECOT_SANDBOX_SECOND_REPOSITORY に someone/x を設定している', () => ({ PECOT_SANDBOX_SECOND_REPOSITORY: 'someone/x', PECOT_SANDBOX_SECOND_PROJECT_NUMBER: '34' }))
    const message = whenStepSync('secondEnvironment を呼び出す', () => thrownMessage(() => secondEnvironment(environment)))
    thenStepSync('環境変数の名前を示す例外を送出する', () => {
      expect(message).toContain('PECOT_SANDBOX_REPOSITORY')
    })
  })
})
