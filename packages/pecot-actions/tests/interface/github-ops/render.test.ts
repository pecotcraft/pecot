// github-ops の markdown-render を確かめる。一時ブランチの md を POST /markdown で描き、html を足した commit を同じブランチに積む。
import { describe, expect, it, vi } from 'vitest'

import { useIsolatedEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { useFakeDelay } from '../../../../../libs/workflow-core/tests/_helpers/fake-delay.js'
import type { RecordedRequest, ResponseRule } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { explains } from '../../_helpers/explains.js'
import { givenStep, thenStep, whenStep } from '../../_helpers/step.js'
import { verifies } from '../../_helpers/verifies.js'
import { restRule } from '../../_helpers/github-rules.js'
import { callOperation, startOperation, writesOf } from '../../_helpers/github-ops-case.js'
import type { OpsResult } from '../../_helpers/github-ops-case.js'
import { blob, commitAt, deleted, file, OPS_REPO as REPO, opsBranches, treeOf } from '../../_helpers/ops-branch-rules.js'

// 変更の要求の間隔の待機を、待たずに終える
vi.mock('node:timers/promises', async () => await import('../../../../../libs/workflow-core/tests/_helpers/fake-delay.js'))

useIsolatedEnvironment()
useFakeDelay()

const BRANCH = 'pecot-render/k3v9q2xa'
const HEAD = 'c'.repeat(40)
const NEW_COMMIT = 'n'.repeat(40)
const REF = `${REPO}/git/refs/heads/${BRANCH}`

// POST /markdown の応答。text の合う要求にだけ当てる
function rendered(text: string, html: string): ResponseRule {
  return { match: { method: 'POST', path: '/markdown', body: { text } }, respond: { status: 200, text: html, headers: { 'Content-Type': 'text/html;charset=utf-8' } }, times: 1 }
}

// parent の tree を読み、tree・commit を作って ref を進める 4 つの応答
function committed(referenceStatus = 200): readonly ResponseRule[] {
  return [
    commitAt(HEAD, 0),
    restRule('POST', `${REPO}/git/trees`, 201, { sha: 'u'.repeat(40), tree: [] }),
    restRule('POST', `${REPO}/git/commits`, 201, { sha: NEW_COMMIT }),
    referenceStatus === 200 ? restRule('PATCH', REF, 200, { ref: `refs/heads/${BRANCH}`, object: { sha: NEW_COMMIT } }) : restRule('PATCH', REF, referenceStatus, { message: 'Update is not a fast forward' }),
  ]
}

function bodyOf(requests: readonly RecordedRequest[], method: string, requestPath: string): unknown {
  const found = requests.find(request => request.type === 'rest' && request.method === method && request.path === requestPath)
  return found?.type === 'rest' ? found.body : undefined
}

async function render(rules: readonly ResponseRule[], branch = BRANCH): Promise<OpsResult> {
  const github = await givenStep('一時ブランチの応答を返す GitHub のテストダブルを起動する', async () => await startOperation(rules))
  return await whenStep('markdown-render を呼び出す', async () => await callOperation('markdown-render', { branch }, github))
}

describe('github ops', () => {
  it('markdown-render を呼ぶと、ブランチの md を gfm で描いた html を足した commit を積み、ブランチを消さずにその SHA を返す', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-21')
    await explains('`markdown-render` のテストです。一時ブランチの 2 つの `.md` を `POST /markdown` で描き、拡張子を `.html` に替えたファイルを足した commit をブランチの先頭に積みます。ブランチを消さずに、commit の SHA とファイルの組を返すことを確認します。')
    const rules = [
      ...opsBranches([], [[BRANCH, HEAD]]),
      treeOf(HEAD, [file('cuj915.md', 'b1'), file('notes.md', 'b2')]),
      blob('b1', '# 見出し\n\n- [x] 済み\n'),
      blob('b2', 'See #1\n'),
      rendered('# 見出し\n\n- [x] 済み\n', '<h1>見出し</h1>\n'),
      rendered('See #1\n', '<p>See #1</p>\n'),
      ...committed(),
    ]
    const result = await render(rules)
    await thenStep('終了コード 0 で、描いた html を足した commit の SHA を返し、ブランチを消さない', () => {
      expect(result.code).toBe(0)
      expect(result.result).toEqual({ branch: BRANCH, sha: NEW_COMMIT, files: [{ markdown: 'cuj915.md', html: 'cuj915.html' }, { markdown: 'notes.md', html: 'notes.html' }], deleted_branches: [] })
      const requests = result.github.requests()
      expect(writesOf(requests)).toEqual(['POST /markdown', 'POST /markdown', `POST ${REPO}/git/trees`, `POST ${REPO}/git/commits`, `PATCH ${REF}`])
      expect(bodyOf(requests, 'POST', '/markdown')).toEqual({ text: '# 見出し\n\n- [x] 済み\n', mode: 'gfm', context: 'acme/demo' })
      expect(bodyOf(requests, 'POST', `${REPO}/git/trees`)).toEqual({
        base_tree: `tree-${HEAD.slice(0, 4)}`,
        tree: [
          { path: 'cuj915.html', mode: '100644', type: 'blob', content: '<h1>見出し</h1>\n' },
          { path: 'notes.html', mode: '100644', type: 'blob', content: '<p>See #1</p>\n' },
        ],
      })
      expect(bodyOf(requests, 'POST', `${REPO}/git/commits`)).toEqual({ message: 'markdown-render k3v9q2xa [skip ci]', tree: 'u'.repeat(40), parents: [HEAD] })
      expect(bodyOf(requests, 'PATCH', REF)).toEqual({ sha: NEW_COMMIT, force: false })
    })
  })

  it('markdown-render を呼ぶと、渡したブランチのほかの pecot-attach と pecot-render のブランチのうち、24 時間より古いものだけを消す', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-22')
    await explains('`markdown-render` の後片付けのテストです。2 つの接頭辞に commit が 25 時間前と 1 時間前のブランチがある場合に、25 時間前の 2 つだけを消し、渡したブランチは残すことを確認します。')
    const oldAttach = 'pecot-attach/old00001'
    const freshAttach = 'pecot-attach/new00001'
    const oldRender = 'pecot-render/old00002'
    const freshRender = 'pecot-render/new00002'
    const rules = [
      ...opsBranches([[oldAttach, 'd'.repeat(40)], [freshAttach, 'e'.repeat(40)]], [[oldRender, 'f'.repeat(40)], [BRANCH, HEAD], [freshRender, '0'.repeat(40)]]),
      commitAt('d'.repeat(40), 25),
      commitAt('e'.repeat(40), 1),
      commitAt('f'.repeat(40), 30),
      commitAt('0'.repeat(40), 23),
      deleted(oldAttach),
      deleted(oldRender),
      treeOf(HEAD, [file('cuj915.md', 'b1')]),
      blob('b1', 'text'),
      rendered('text', '<p>text</p>\n'),
      ...committed(),
    ]
    const result = await render(rules)
    await thenStep('終了コード 0 で、古い 2 つのブランチだけを消す', () => {
      expect(result.code).toBe(0)
      expect(result.result).toMatchObject({ deleted_branches: [oldAttach, oldRender] })
      expect(writesOf(result.github.requests()).filter(label => label.startsWith('DELETE'))).toEqual([`DELETE ${REPO}/git/refs/heads/${oldAttach}`, `DELETE ${REPO}/git/refs/heads/${oldRender}`])
    })
  })

  it('markdown-render で古いブランチをほかの実行が先に消していると、消した一覧から外して続ける', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-22')
    await explains('`markdown-render` の後片付けのテストです。24 時間より古いブランチの削除が 422 で断られた場合は、消した一覧から外し、描いた commit を積んで成功を返すことを確認します。')
    const old = 'pecot-render/old00001'
    const rules = [
      ...opsBranches([], [[old, 'd'.repeat(40)], [BRANCH, HEAD]]),
      commitAt('d'.repeat(40), 25),
      restRule('DELETE', `${REPO}/git/refs/heads/${old}`, 422, { message: 'Reference does not exist' }),
      treeOf(HEAD, [file('cuj915.md', 'b1')]),
      blob('b1', 'text'),
      rendered('text', '<p>text</p>\n'),
      ...committed(),
    ]
    const result = await render(rules)
    await thenStep('終了コード 0 で、消した一覧から外し、commit の SHA を返す', () => {
      expect(result.code).toBe(0)
      expect(result.result).toMatchObject({ sha: NEW_COMMIT, deleted_branches: [] })
    })
  })

  it.for([
    { name: '直下にファイルが無い', entries: [], reason: 'has no file' },
    { name: 'サブツリーがある', entries: [file('cuj915.md', 'b1'), { path: 'nested', type: 'tree', mode: '040000', sha: 'f'.repeat(40) }], reason: 'nested is not a file' },
    { name: 'symlink がある', entries: [file('cuj915.md', 'b1'), { path: 'link.md', type: 'blob', mode: '120000', sha: 'f'.repeat(40) }], reason: 'link.md is not a file' },
    { name: '.md でないファイルがある', entries: [file('cuj915.md', 'b1'), file('shot.png', 'b3')], reason: 'shot.png is not a .md file' },
    { name: '拡張子が大文字の .MD がある', entries: [file('README.MD', 'b1')], reason: 'README.MD is not a .md file' },
    { name: '受けない名前がある', entries: [file('my notes.md', 'b1')], reason: 'my notes.md has a name other than' },
    { name: '51 個の md がある', entries: Array.from({ length: 51 }, (_, index) => file(`page${String(index)}.md`, `b${String(index)}`)), reason: 'renders at most 50' },
  ])('markdown-render のブランチに $name と、描かずに invalid-input を返し、ブランチを消さない', async ({ entries, reason }, context) => {
    await verifies(context, 'PA-GITHUB-OPS-23')
    await explains('`markdown-render` のファイルの形のテストです。一時ブランチの直下に描けないものがある場合に、描画と commit をせずに `invalid-input` を返し、ブランチを残すことを確認します。')
    const result = await render([...opsBranches([], [[BRANCH, HEAD]]), treeOf(HEAD, entries)])
    await thenStep('終了コード 1 で、invalid-input を返し、書き込まない', () => {
      expect(result.code).toBe(1)
      expect(result.line).toMatchObject({ ok: false, error: { kind: 'invalid-input' } })
      expect(result.message).toContain(reason)
      expect(writesOf(result.github.requests())).toEqual([])
    })
  })

  it('markdown-render のブランチの md が UTF-8 でないと、描かずに invalid-input を返す', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-23')
    await explains('`markdown-render` の文字コードのテストです。`.md` の中身が UTF-8 として読めない場合に、`POST /markdown` を呼ばず、commit もせずに `invalid-input` を返すことを確認します。')
    const result = await render([...opsBranches([], [[BRANCH, HEAD]]), treeOf(HEAD, [file('cuj915.md', 'b1')]), blob('b1', [0x82, 0xA0, 0xFF])])
    await thenStep('終了コード 1 で、UTF-8 でないと伝える invalid-input を返し、書き込まない', () => {
      expect(result.code).toBe(1)
      expect(result.line).toMatchObject({ ok: false, error: { kind: 'invalid-input' } })
      expect(result.message).toBe('cuj915.md is not UTF-8')
      expect(writesOf(result.github.requests())).toEqual([])
    })
  })

  it.for([
    { name: 'pecot-render/ で始まらない', branch: 'feat/demo/7' },
    { name: 'pecot-attach/ で始まる', branch: 'pecot-attach/k3v9q2xa' },
    { name: '.. を含む', branch: 'pecot-render/../main' },
  ])('markdown-render の branch が $name と、GitHub を呼ばずに invalid-input を返す', async ({ branch }, context) => {
    await verifies(context, 'PA-GITHUB-OPS-24')
    await explains('`markdown-render` の入力のテストです。`pecot-render/` の一時ブランチの名前でないものを渡した場合に、GitHub を呼ばずに `invalid-input` を返すことを確認します。')
    const result = await render([], branch)
    await thenStep('終了コード 1 で、invalid-input を返し、GitHub へ要求を送らない', () => {
      expect(result.code).toBe(1)
      expect(result.line).toMatchObject({ ok: false, error: { kind: 'invalid-input' } })
      expect(result.message).toContain('a branch name that starts with pecot-render/')
      expect(result.github.requests()).toEqual([])
    })
  })

  it('markdown-render で渡したブランチが無いと、描かずに github-not-found を返す', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-25')
    await explains('`markdown-render` のブランチの不在のテストです。渡した `pecot-render/` のブランチが存在しない場合に、何も描かずに `github-not-found` を返すことを確認します。')
    const result = await render(opsBranches([], []))
    await thenStep('終了コード 1 で、github-not-found を返し、書き込まない', () => {
      expect(result.code).toBe(1)
      expect(result.line).toMatchObject({ ok: false, error: { kind: 'github-not-found' } })
      expect(result.message).toContain(`branch not found: ${BRANCH}`)
      expect(writesOf(result.github.requests())).toEqual([])
    })
  })

  it('markdown-render でブランチの更新を GitHub が断ると、github-api を返し、ブランチを消さない', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-25')
    await explains('`markdown-render` のブランチの更新の失敗のテストです。ブランチの先頭が動いていて ref の更新が 422 で断られた場合に、`github-api` を返し、ブランチを消さないことを確認します。')
    const rules = [
      ...opsBranches([], [[BRANCH, HEAD]]),
      treeOf(HEAD, [file('cuj915.md', 'b1')]),
      blob('b1', 'text'),
      rendered('text', '<p>text</p>\n'),
      ...committed(422),
    ]
    const result = await render(rules)
    await thenStep('終了コード 1 で、github-api を返し、ブランチを消さない', () => {
      expect(result.code).toBe(1)
      expect(result.line).toMatchObject({ ok: false, error: { kind: 'github-api' } })
      expect(writesOf(result.github.requests()).at(-1)).toBe(`PATCH ${REF}`)
      expect(writesOf(result.github.requests())).not.toContain(`DELETE ${REF}`)
    })
  })

  it('markdown-render で POST /markdown を GitHub が断ると、commit せずに失敗を返す', async (context) => {
    await verifies(context, 'PA-GITHUB-OPS-25')
    await explains('`markdown-render` の描画の失敗のテストです。`POST /markdown` が 403 で断られた場合に、tree と commit を作らずに `ok: false` を返すことを確認します。')
    const rules = [
      ...opsBranches([], [[BRANCH, HEAD]]),
      treeOf(HEAD, [file('cuj915.md', 'b1')]),
      blob('b1', 'text'),
      { match: { method: 'POST', path: '/markdown' }, respond: { status: 403, body: { message: 'Resource not accessible by integration' } }, times: 1 },
    ]
    const result = await render(rules)
    await thenStep('終了コード 1 で、ok: false を返し、描画の要求だけを書き込む', () => {
      expect(result.code).toBe(1)
      expect(result.line).toMatchObject({ ok: false })
      expect(writesOf(result.github.requests())).toEqual(['POST /markdown'])
    })
  })
})
