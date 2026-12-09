/* eslint-disable unicorn/no-null -- 公式の結果の JSON にある null を再現する */
// 公式の GitHub MCP の読み取りの結果を、確かめて domain の型へ写す関数の振る舞い。
import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import { CommandExit } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import type { Output } from '@pecot/workflow-core/commands-shared/output.js'
import { createIssueReference } from '@pecot/workflow-core/domain/reference-parser.js'
import { createRepositoryReference } from '@pecot/workflow-core/domain/repository-resolver.js'
import {
  blockedByOf,
  cardsOf,
  collaboratorLoginsOf,
  ISSUE_DEPENDENCY_READ,
  ISSUE_READ_COMMENTS,
  ISSUE_READ_GET,
  ISSUE_READ_SUB_ISSUES,
  LIST_ISSUE_FIELDS,
  PROJECTS_LIST_FIELDS,
  PROJECTS_LIST_ITEMS,
  issueFactsOf,
  issueFieldDefinitionsOf,
  issueTypeNamesOf,
  parseOfficial,
  projectDefinitionsOf,
  projectFieldsOf,
  PULL_REQUEST_READ_GET,
  readIssueOf,
  readPullRequestOf,
  referenceFromUrl,
  referenceOf,
  subIssueTitlesOf,
} from '../official-reads.js'
import type { ProjectsListItems, ReadIssue } from '../official-reads.js'
import type { IssueFacts } from '@pecot/workflow-core/domain/readiness.js'
import { capture } from './support.js'

const HOME = createRepositoryReference('acme', 'app')
const ISSUE_URL = 'https://github.com/acme/app/issues/5'

const readPull = (overrides: Readonly<Record<string, unknown>> = {}) => PULL_REQUEST_READ_GET.parse({
  number: 7,
  state: 'open',
  draft: false,
  merged: false,
  html_url: 'https://github.com/acme/app/pull/7',
  head: { ref: 'feat', repo: { full_name: 'Acme/App' } },
  base: { ref: 'main', repo: { full_name: 'acme/app' } },
  ...overrides,
})

const readIssue = (issue: Readonly<Record<string, unknown>>) => ISSUE_READ_GET.parse({ issue: { number: 5, title: 'T', state: 'OPEN', html_url: ISSUE_URL, ...issue } })

const items = (value: readonly unknown[]): ProjectsListItems => PROJECTS_LIST_ITEMS.parse({ items: { items: value } })

function stopOf(run: () => unknown): CommandExit {
  try {
    run()
  }
  catch (error: unknown) {
    if (error instanceof CommandExit) return error
    throw error
  }
  throw new Error('止まらなかった')
}

// read が github-mcp-shape で止まったときの、終了と表示
function shapeStopOf(read: (output: Readonly<Output>) => unknown): { readonly stop: CommandExit, readonly text: string } {
  const io = capture()
  const stop = stopOf(() => read(createOutput(false, io)))
  return { stop, text: io.err.join('') }
}

describe('parseOfficial', () => {
  it('形が合えば、確かめた値をそのまま返す', async () => {
    await explains('`parseOfficial` のテストです。Issue の結果が schema に合うときは、止まらず、確かめた値を返すことを確認します。')
    const io = capture()
    const value = givenStepSync('schema に合う Issue の結果がある', () => ({ issue: { number: 5, title: 'T', state: 'open', html_url: ISSUE_URL } }))
    const parsed = whenStepSync('結果を公式の MCP の形と照合する', () => parseOfficial(createOutput(false, io), 'issue_read', ISSUE_READ_GET, value))
    thenStepSync('確かめた値が返り、何も表示されない', () => {
      expect(parsed.issue.number).toBe(5)
      expect(io.err).toEqual([])
    })
  })

  it('形が合わなければ、項目の path を添えて github-mcp-shape で止める', async () => {
    await explains('`parseOfficial` のテストです。入れ子の項目の型が違う場合に、ツール名・入力の置き場所・項目の path を表示し、`github-mcp-shape` で終了コード 1 になることを確認します。')
    const io = capture()
    const value = givenStepSync('入れ子の項目の型が違う Issue の結果がある', () => ({ issue: { number: 'x' } }))
    const stop = whenStepSync('結果を公式の MCP の形と照合する', () => stopOf(() => parseOfficial(createOutput(false, io), 'issue_read', ISSUE_READ_GET, value, 'reads.issues[0]')))
    thenStepSync('終了コード 1・種別 github-mcp-shape で止まり、ツール名・置き場所・項目の path が表示される', () => {
      expect(stop.exitCode).toBe(1)
      expect(stop.kind).toBe('github-mcp-shape')
      const text = io.err.join('')
      expect(text).toContain('the result of issue_read in reads.issues[0] is not in the shape of the official GitHub MCP server')
      expect(text).toContain('issue.number: ')
      expect(text).toContain('issue.title: ')
    })
  })

  it('値の根が合わず置き場所も無ければ、(root) を示してツール名だけを表示する', async () => {
    await explains('`parseOfficial` のテストです。値が配列で、入力の置き場所を渡さない場合に、項目の path を `(root)` と表示し、置き場所を含まない文で止めることを確認します。')
    const io = capture()
    const value = givenStepSync('値が配列の結果があり、入力の置き場所は無い', () => [])
    const stop = whenStepSync('結果を公式の MCP の形と照合する', () => stopOf(() => parseOfficial(createOutput(false, io), 'issue_read', ISSUE_READ_GET, value)))
    thenStepSync('種別が github-mcp-shape で、(root) とツール名だけが表示される', () => {
      expect(stop.kind).toBe('github-mcp-shape')
      expect(io.err.join('')).toContain('the result of issue_read is not in the shape of the official GitHub MCP server\n  (root): ')
    })
  })
})

describe('referenceFromUrl', () => {
  it.for([
    { name: 'Issue の URL', url: ISSUE_URL, expected: 'acme/app#5' },
    { name: 'PR の URL（後ろにパスが付く）', url: 'https://github.com/acme/app/pull/7/files', expected: 'acme/app#7' },
    { name: '末尾に fragment が付く URL', url: 'https://github.com/acme/app/issues/9#issuecomment-1', expected: 'acme/app#9' },
  ])('$name を渡すと、$expected の参照を返す', async (row) => {
    await explains(`\`referenceFromUrl\` のテストです。URL \`${row.url}\` から、\`${row.expected}\` の参照を取り出すことを確認します。`)
    const url = givenStepSync(`${row.name}がある`, () => row.url)
    const reference = whenStepSync('URL から参照を取り出す', () => referenceFromUrl(url))
    thenStepSync('参照が期待どおりの owner/repo#番号 になっている', () => {
      expect(reference === undefined ? undefined : `${reference.repository.owner}/${reference.repository.repository}#${String(reference.number)}`).toBe(row.expected)
    })
  })

  it.for([
    { name: 'Issue でも PR でもない URL', url: 'https://github.com/acme/app/discussions/5' },
    { name: '番号が 0 の URL', url: 'https://github.com/acme/app/issues/0' },
    { name: 'URL でない文字列', url: 'acme/app#5' },
  ])('$name を渡すと、undefined を返す', async (row) => {
    await explains(`\`referenceFromUrl\` のテストです。\`${row.url}\` は参照として読めないので、undefined を返すことを確認します。`)
    const url = givenStepSync(`${row.name}がある`, () => row.url)
    const reference = whenStepSync('URL から参照を取り出す', () => referenceFromUrl(url))
    thenStepSync('参照が undefined になっている', () => {
      expect(reference).toBeUndefined()
    })
  })
})

describe('referenceOf', () => {
  it('owner/name の形と番号から、参照を返す', async () => {
    await explains('`referenceOf` のテストです。`acme/app` と番号 3 から、同じ repository と番号の参照を返すことを確認します。')
    const input = givenStepSync('repository acme/app と番号 3 がある', () => ({ repository: 'acme/app', number: 3 }))
    const reference = whenStepSync('参照を作る', () => referenceOf(input.repository, input.number))
    thenStepSync('参照が同じ repository と番号を持つ', () => {
      expect(reference).toEqual(createIssueReference(HOME, 3))
    })
  })

  it.for([
    { name: 'スラッシュが無い repository', repository: 'acme', number: 3 },
    { name: 'スラッシュが 2 つある repository', repository: 'a/b/c', number: 3 },
    { name: '番号が 0 の参照', repository: 'acme/app', number: 0 },
  ])('$name を渡すと、undefined を返す', async (row) => {
    await explains(`\`referenceOf\` のテストです。repository \`${row.repository}\` と番号 ${String(row.number)} は参照にならないので、undefined を返すことを確認します。`)
    const input = givenStepSync(`${row.name}がある`, () => ({ repository: row.repository, number: row.number }))
    const reference = whenStepSync('参照を作る', () => referenceOf(input.repository, input.number))
    thenStepSync('参照が undefined になっている', () => {
      expect(reference).toBeUndefined()
    })
  })
})

describe('readPullRequestOf', () => {
  it('同じ repository の PR は、fork でない PR として返す', async () => {
    await explains('`readPullRequestOf` のテストです。head と base の repository が大文字小文字を除いて同じ場合に、fork でない open の PR にすることを確認します。')
    const read = givenStepSync('head と base が同じ repository の PR の結果がある', () => readPull())
    const pullRequest = whenStepSync('PR を写す', () => readPullRequestOf(createOutput(false, capture()), read, 'reads.pull_requests[0]'))
    thenStepSync('fork でない open の PR になる', () => {
      expect(pullRequest).toEqual({ repository: HOME, number: 7, state: 'open', headRefName: 'feat', baseRefName: 'main', isDraft: false, isCrossRepository: false })
    })
  })

  it('head の repository が違えば fork の PR にし、マージ済みなら merged にする', async () => {
    await explains('`readPullRequestOf` のテストです。head の repository が base と違い、merged が true の場合に、fork の PR で状態が merged になることを確認します。')
    const read = givenStepSync('head の repository が違うマージ済みの PR の結果がある', () => readPull({ merged: true, state: 'closed', head: { ref: 'f', repo: { full_name: 'fork/app' } } }))
    const pullRequest = whenStepSync('PR を写す', () => readPullRequestOf(createOutput(false, capture()), read, 'w'))
    thenStepSync('状態が merged で、fork の PR になっている', () => {
      expect(pullRequest.state).toBe('merged')
      expect(pullRequest.isCrossRepository).toBe(true)
    })
  })

  it('repo が null なら、fork かを決めず、fork でない PR にする', async () => {
    await explains('`readPullRequestOf` のテストです。head の repo が null（削除された fork）の場合に、fork とみなさないことを確認します。')
    const read = givenStepSync('head の repo が null の PR の結果がある', () => readPull({ head: { ref: 'f', repo: null } }))
    const pullRequest = whenStepSync('PR を写す', () => readPullRequestOf(createOutput(false, capture()), read, 'w'))
    thenStepSync('fork でない PR になっている', () => {
      expect(pullRequest.isCrossRepository).toBe(false)
    })
  })

  it('html_url が PR の URL でなければ、github-mcp-shape で止める', async () => {
    await explains('`readPullRequestOf` のテストです。html_url が PR の URL でない場合に、その値を表示し、`github-mcp-shape` で止めることを確認します。')
    const io = capture()
    const read = givenStepSync('html_url が PR の URL でない PR の結果がある', () => readPull({ html_url: 'https://example.com/x' }))
    const stop = whenStepSync('PR を写す', () => stopOf(() => readPullRequestOf(createOutput(false, io), read, 'reads.pull_requests[2]')))
    thenStepSync('種別 github-mcp-shape で止まり、html_url の値が表示される', () => {
      expect(stop.kind).toBe('github-mcp-shape')
      expect(io.err.join('')).toContain('the result of pull_request_read in reads.pull_requests[2] is not in the shape of the official GitHub MCP server\n  html_url: not a pull request URL: https://example.com/x')
    })
  })
})

describe('readIssueOf', () => {
  it('参照・題・状態・本文を写し、本文が無ければ空にする', async () => {
    await explains('`readIssueOf` のテストです。state が大文字の OPEN で本文が無い Issue から、小文字の open と空の本文を持つ Issue を作ることを確認します。')
    const read = givenStepSync('state が OPEN で本文が無い Issue の結果がある', () => readIssue({}))
    const issue = whenStepSync('Issue を写す', () => readIssueOf(createOutput(false, capture()), read, 'w'))
    thenStepSync('state が open で本文が空の Issue になる', () => {
      expect(issue).toEqual({ ref: createIssueReference(HOME, 5), title: 'T', state: 'open', body: '', pullRequests: [] })
    })
  })

  it('state が closed の Issue は closed にし、本文をそのまま写す', async () => {
    await explains('`readIssueOf` のテストです。state が CLOSED で本文がある場合に、closed の Issue になり本文が変わらないことを確認します。')
    const read = givenStepSync('state が CLOSED で本文がある Issue の結果がある', () => readIssue({ state: 'CLOSED', body: 'text' }))
    const issue = whenStepSync('Issue を写す', () => readIssueOf(createOutput(false, capture()), read, 'w'))
    thenStepSync('state が closed で、本文が変わらない', () => {
      expect(issue.state).toBe('closed')
      expect(issue.body).toBe('text')
    })
  })

  it('閉じる PR を、状態を読み替え、置き場所の取り方を変えて写し、状態が読めない PR は飛ばす', async () => {
    await explains('`readIssueOf` のテストです。閉じる PR の状態を読み替え、不明な状態の PR は飛ばします。repository が読めない PR は、Issue と同じ repository にすることを確認します。')
    const read = givenStepSync('状態の違う閉じる PR を持つ Issue の結果がある', () => readIssue({
      closed_by_pull_requests: {
        references: [
          { number: 1, state: 'MERGED', url: 'https://github.com/x/y/pull/1', repository: 'other/repo' },
          { number: 2, state: 'closed', url: 'https://github.com/x/y/pull/2' },
          { number: 3, state: 'OPEN', url: 'not a url' },
          { number: 4, state: 'DRAFT', url: 'https://github.com/x/y/pull/4' },
          { number: 5, state: 'OPEN', url: 'https://github.com/x/y/pull/5', repository: 'broken' },
        ],
      },
    }))
    const issue = whenStepSync('Issue を写す', () => readIssueOf(createOutput(false, capture()), read, 'w'))
    thenStepSync('閉じる PR の状態が読み替えられ、状態が読めない PR は飛ばされる', () => {
      expect(issue.pullRequests.map(pullRequest => [pullRequest.number, pullRequest.state, `${pullRequest.repository.owner}/${pullRequest.repository.repository}`])).toEqual([
        [1, 'merged', 'other/repo'],
        [2, 'closed', 'x/y'],
        [3, 'open', 'acme/app'],
        [5, 'open', 'x/y'],
      ])
      expect(issue.pullRequests[0]).toMatchObject({ headRefName: '', baseRefName: '', isDraft: false, isCrossRepository: false })
    })
  })

  it('html_url が Issue の URL でなければ、github-mcp-shape で止める', async () => {
    await explains('`readIssueOf` のテストです。html_url が Issue の URL でない場合に、その値を表示し、`github-mcp-shape` で止めることを確認します。')
    const io = capture()
    const read = givenStepSync('html_url が Issue の URL でない Issue の結果がある', () => ({ issue: { number: 5, title: 'T', state: 'OPEN', html_url: 'https://example.com/x' } }))
    const stop = whenStepSync('Issue を写す', () => stopOf(() => readIssueOf(createOutput(false, io), read, 'reads.issues[1]')))
    thenStepSync('種別 github-mcp-shape で止まり、html_url の値が表示される', () => {
      expect(stop.kind).toBe('github-mcp-shape')
      expect(io.err.join('')).toContain('issue.html_url: not an Issue URL: https://example.com/x')
    })
  })
})

describe('cardsOf', () => {
  it('欄の値を、文字列・数・name・title の形から取り、欄の名前は小文字にする', async () => {
    await explains('`cardsOf` のテストです。欄の値が文字列・数・name を持つ object・title を持つ object の場合に、値の名前を取り、欄の名前を小文字にしてカードに入れることを確認します。')
    const read = givenStepSync('値が文字列・数・name・title の形の欄を持つアイテムがある', () => items([{
      content: { number: 5, repository: 'acme/app' },
      fields: [
        { id: 1, name: 'Workflow', value: { name: 'Ready' } },
        { id: 2, name: 'Status', value: 'Todo' },
        { id: 3, name: 'Size', value: 3 },
        { id: 4, name: 'Sprint', value: { title: 'S1' } },
      ],
    }]))
    const cards = whenStepSync('カードを作る', () => cardsOf([read]))
    thenStepSync('値の名前がカードの欄に入り、欄の名前が小文字となっている', () => {
      expect(cards.get('acme/app#5')?.fields).toEqual(new Map([['workflow', 'Ready'], ['status', 'Todo'], ['size', '3'], ['sprint', 'S1']]))
    })
  })

  it('名前を取れない値の欄は、カードに入れない', async () => {
    await explains('`cardsOf` のテストです。null・真偽値の値と、name と title を持たない object の値と、値の無い欄は、カードに入れないことを確認します。')
    const read = givenStepSync('名前を取れない値の欄を持つアイテムがある', () => items([{
      content: { number: 5, repository: 'acme/app' },
      fields: [
        { id: 1, name: 'A', value: null },
        { id: 2, name: 'B', value: true },
        { id: 3, name: 'C', value: { other: 1 } },
        { id: 4, name: 'D' },
      ],
    }]))
    const cards = whenStepSync('カードを作る', () => cardsOf([read]))
    thenStepSync('カードの欄が 0 件になっている', () => {
      expect(cards.get('acme/app#5')?.fields.size).toBe(0)
    })
  })

  it('content が無いか repository が読めないカードは飛ばし、欄が無くても空の欄でカードにする', async () => {
    await explains('`cardsOf` のテストです。content が null か無い項目と repository が読めない項目は飛ばし、fields が null の項目は空の欄を持つカードにすることを確認します。')
    const reads = givenStepSync('content か repository が欠けた項目と、fields が null の項目がある', () => [
      items([
        { content: null, fields: [] },
        { fields: [] },
        { content: { number: 1, repository: 'broken' }, fields: [] },
        { content: { number: 2, repository: 'acme/app' }, fields: null },
      ]),
      { items: {} },
    ])
    const cards = whenStepSync('カードを作る', () => cardsOf(reads))
    thenStepSync('欠けた項目は飛ばされ、fields が null の項目は空の欄のカードになる', () => {
      expect(cards.size).toBe(1)
      expect(cards.has('acme/app#2')).toBe(true)
      expect(cards.get('acme/app#2')?.fields.size).toBe(0)
    })
  })
})

describe('issueFactsOf', () => {
  const issue: ReadIssue = { ref: createIssueReference(HOME, 5), title: 'T', state: 'open', body: '', pullRequests: [] }
  const names = { column: 'Workflow', label: 'Status' }

  it('カードがあれば、欄の名前（小文字）で列と札を引く', async () => {
    await explains('`issueFactsOf` のテストです。カードが Workflow と Status の欄を持つ場合に、列と札の値を事実に入れ、種類の既定が task になることを確認します。')
    const card = givenStepSync('Workflow と Status の欄を持つカードがある', () => ({ ref: issue.ref, fields: new Map([['workflow', 'Ready'], ['status', 'Todo']]) }))
    const facts = whenStepSync('Issue の事実を作る', () => issueFactsOf(issue, card, names))
    thenStepSync('列と札の値が入り、種類が task になっている', () => {
      expect(facts).toEqual({ ref: issue.ref, state: 'open', column: 'Ready', label: 'Todo', kind: 'task', branches: [], pullRequests: [] })
    })
  })

  it('カードが無ければ列と札を空にし、渡した種類を使う', async () => {
    await explains('`issueFactsOf` のテストです。カードが無い場合に、列と札が undefined になり、渡した種類 epic が事実に入ることを確認します。')
    const kind: IssueFacts['kind'] = givenStepSync('カードが無く、種類 epic がある', () => 'epic')
    const facts = whenStepSync('Issue の事実を作る', () => issueFactsOf(issue, undefined, names, kind))
    thenStepSync('列と札が undefined で、種類が epic になっている', () => {
      expect(facts.column).toBeUndefined()
      expect(facts.label).toBeUndefined()
      expect(facts.kind).toBe('epic')
    })
  })
})

describe('subIssueTitlesOf', () => {
  it('番号か題の無い子は飛ばし、状態は大文字にする', async () => {
    await explains('`subIssueTitlesOf` のテストです。null の子・番号が null の子・題が無い子は飛ばし、状態を大文字にし、状態が無ければ空の文字にすることを確認します。')
    const read = givenStepSync('番号か題の無い子を含む sub_issues の結果がある', () => ISSUE_READ_SUB_ISSUES.parse({
      sub_issues: [null, { number: null, title: 't' }, { number: 2 }, { number: 3, title: null }, { number: 4, title: 'Four', state: 'open' }, { number: 5, title: 'Five' }],
    }))
    const titles = whenStepSync('子の題を取り出す', () => subIssueTitlesOf(read))
    thenStepSync('番号か題の無い子が飛ばされ、状態が大文字か空の文字になる', () => {
      expect(titles).toEqual([{ number: 4, state: 'OPEN', title: 'Four' }, { number: 5, state: '', title: 'Five' }])
    })
  })

  it('sub_issues が無ければ、空の配列を返す', async () => {
    await explains('`subIssueTitlesOf` のテストです。sub_issues が無い結果から、空の配列を返すことを確認します。')
    const read = givenStepSync('sub_issues の無い結果がある', () => ({}))
    const titles = whenStepSync('子の題を取り出す', () => subIssueTitlesOf(read))
    thenStepSync('子の題が空の配列になっている', () => {
      expect(titles).toEqual([])
    })
  })
})

describe('blockedByOf', () => {
  it('repository か html_url から参照を取り、状態を open と closed にそろえ、取れない前提は飛ばす', async () => {
    await explains('`blockedByOf` のテストです。前提が repository を持つ場合と html_url だけの場合に、参照と状態を取ります。どちらも無い前提は飛ばすことを確認します。')
    const read = givenStepSync('repository を持つ前提・html_url だけの前提・どちらも無い前提がある', () => ISSUE_DEPENDENCY_READ.parse({
      issues: [
        { number: 1, state: 'CLOSED', repository: 'other/repo' },
        { number: 2, state: 'open', html_url: 'https://github.com/x/y/issues/2' },
        { number: 3, state: 'open' },
        { number: 4, state: 'open', repository: 'broken' },
      ],
    }))
    const blockers = whenStepSync('前提を取り出す', () => blockedByOf(read))
    thenStepSync('参照と状態が取れた前提だけが残る', () => {
      expect(blockers.map(entry => [entry.ref.number, `${entry.ref.repository.owner}/${entry.ref.repository.repository}`, entry.state])).toEqual([
        [1, 'other/repo', 'closed'],
        [2, 'x/y', 'open'],
      ])
    })
  })

  it('issues が無ければ、空の配列を返す', async () => {
    await explains('`blockedByOf` のテストです。issues が無い結果から、空の配列を返すことを確認します。')
    const read = givenStepSync('issues の無い結果がある', () => ({}))
    const blockers = whenStepSync('前提を取り出す', () => blockedByOf(read))
    thenStepSync('前提が空の配列になっている', () => {
      expect(blockers).toEqual([])
    })
  })
})

describe('projectFieldsOf と projectDefinitionsOf', () => {
  const read = PROJECTS_LIST_FIELDS.parse({
    fields: {
      fields: [
        { id: 11, node_id: 'PVTSSF_w', name: 'Workflow', data_type: 'single_select', options: [{ id: 'o1', name: { raw: 'Ready' } }] },
        { id: 12, name: 'Sprint', data_type: 'iteration', configuration: { iterations: [{ id: 'i1', title: { raw: 'S1' }, start_date: '2026-01-01' }, { id: 'i2', title: { raw: 'S2' } }] } },
        { id: 13, name: 'Labels', data_type: 'labels' },
      ],
    },
  })

  it('欄の ID を文字にし、data_type を大文字にし、選択肢と反復を options にまとめる', async () => {
    await explains('`projectFieldsOf` のテストです。選択肢を持つ欄と反復を持つ欄から、ID が文字で data_type が大文字の欄を作り、開始日のある反復だけ startDate を持つことを確認します。')
    const input = givenStepSync('選択肢を持つ欄と反復を持つ欄の結果がある', () => read)
    const fields = whenStepSync('欄を作る', () => projectFieldsOf(input))
    thenStepSync('ID が文字で data_type が大文字の欄になり、選択肢と反復が options にまとまる', () => {
      expect(fields).toEqual([
        { id: '11', nodeId: 'PVTSSF_w', name: 'Workflow', dataType: 'SINGLE_SELECT', options: [{ id: 'o1', name: 'Ready' }] },
        { id: '12', nodeId: undefined, name: 'Sprint', dataType: 'ITERATION', options: [{ id: 'i1', name: 'S1', startDate: '2026-01-01' }, { id: 'i2', name: 'S2' }] },
        { id: '13', nodeId: undefined, name: 'Labels', dataType: 'LABELS', options: [] },
      ])
    })
  })

  it('fields が無ければ、空の配列を返す', async () => {
    await explains('`projectFieldsOf` のテストです。fields が null の結果から、空の配列を返すことを確認します。')
    const input = givenStepSync('fields が null の結果がある', () => ({ fields: { fields: null } }))
    const fields = whenStepSync('欄を作る', () => projectFieldsOf(input))
    thenStepSync('欄が空の配列になっている', () => {
      expect(fields).toEqual([])
    })
  })

  it('組み込みの欄を外し、ほかの欄の数の ID を書き込み用の ID へ直した定義を返す', async () => {
    await explains('`projectDefinitionsOf` のテストです。Labels の欄は定義にせず、Workflow と Sprint の欄は定義にして、fieldId を数の ID にすることを確認します。')
    const fields = givenStepSync('組み込みの欄を含む欄がある', () => projectFieldsOf(read))
    const definitions = whenStepSync('欄から定義を作る', () => projectDefinitionsOf(fields, 'PVTSSF_w'))
    thenStepSync('Labels が外れ、Workflow と Sprint の fieldId が数の ID になっている', () => {
      expect(definitions.map(definition => [definition.name, definition.fieldId])).toEqual([['Workflow', '11'], ['Sprint', '12']])
    })
  })
})

describe('PROJECTS_LIST_FIELDS と PROJECTS_LIST_ITEMS', () => {
  const FIELD = { id: 11, node_id: 'PVTSSF_w', name: 'Workflow', data_type: 'single_select', options: [{ id: 'o1', name: { raw: 'Ready' } }] }
  const ITEM = { id: 1, content: { number: 5, repository: 'acme/app' }, fields: [{ id: 11, name: 'Workflow', value: { name: 'Ready' } }] }
  const PAGE_INFO = { hasNextPage: false, nextCursor: '' }

  it('content の text の形の欄とアイテムを、structuredContent の形と同じ欄とカードにする', async () => {
    await explains('`PROJECTS_LIST_FIELDS` と `PROJECTS_LIST_ITEMS` のテストです。`content` の text の平らな形を渡した場合に、`structuredContent` の形と同じ欄とカードになることを確認します。')
    const shapes = givenStepSync('text の平らな形と structuredContent の形の、欄とアイテムの結果がある', () => ({
      text: { fields: { fields: [{ ...FIELD, project_url: 'https://github.com/users/acme/projects/1' }], pageInfo: PAGE_INFO }, items: { items: [ITEM], pageInfo: PAGE_INFO } },
      structured: { fields: { method: 'list_project_fields', fields: { fields: [FIELD], pageInfo: PAGE_INFO } }, items: { method: 'list_project_items', items: { items: [ITEM], pageInfo: PAGE_INFO } } },
    }))
    const fromText = whenStepSync('text の形を読む', () => ({
      fields: projectFieldsOf(PROJECTS_LIST_FIELDS.parse(shapes.text.fields)),
      cards: cardsOf([PROJECTS_LIST_ITEMS.parse(shapes.text.items)]),
    }))
    const fromStructured = whenStepSync('structuredContent の形を読む', () => ({
      fields: projectFieldsOf(PROJECTS_LIST_FIELDS.parse(shapes.structured.fields)),
      cards: cardsOf([PROJECTS_LIST_ITEMS.parse(shapes.structured.items)]),
    }))
    thenStepSync('2 つの形の欄とカードが同じになっている', () => {
      expect(fromText).toEqual(fromStructured)
      expect(fromText.fields).toEqual([{ id: '11', nodeId: 'PVTSSF_w', name: 'Workflow', dataType: 'SINGLE_SELECT', options: [{ id: 'o1', name: 'Ready' }] }])
      expect(fromText.cards.get('acme/app#5')?.fields).toEqual(new Map([['workflow', 'Ready']]))
    })
  })

  it('text の形は、ほかの鍵を残して structuredContent の形に包み直し、欄が null なら空として読む', async () => {
    await explains('`PROJECTS_LIST_FIELDS` と `PROJECTS_LIST_ITEMS` のテストです。text の形の `method` などの鍵を残して包み直し、一覧が `null` の場合は空の欄とカードにすることを確認します。')
    const texts = givenStepSync('一覧が null の text の形の欄とアイテムの結果がある', () => ({ fields: { method: 'list_project_fields', fields: null, pageInfo: PAGE_INFO }, items: { items: null } }))
    const fields = whenStepSync('欄の text の形を読む', () => PROJECTS_LIST_FIELDS.parse(texts.fields))
    const read = whenStepSync('アイテムの text の形を読む', () => PROJECTS_LIST_ITEMS.parse(texts.items))
    thenStepSync('ほかの鍵を残して包み直され、空の欄とカードになる', () => {
      expect(fields).toEqual({ method: 'list_project_fields', fields: { fields: null, pageInfo: PAGE_INFO } })
      expect(read).toEqual({ items: { items: null } })
      expect(projectFieldsOf(fields)).toEqual([])
      expect(cardsOf([read]).size).toBe(0)
    })
  })

  it('text の形の欄が誤った値を持つと、渡した値の path を添えて github-mcp-shape で止める', async () => {
    await explains('`PROJECTS_LIST_FIELDS` のテストです。text の形の欄の ID が数でない場合に、包み直す前の `fields[0].id` を表示して止めることを確認します。')
    const fromText = capture()
    const fromStructured = capture()
    const values = givenStepSync('ID が文字の text の形と structuredContent の形の欄の結果がある', () => ({ text: { fields: [{ ...FIELD, id: 'x' }] }, structured: { fields: { fields: [{ ...FIELD, id: 'x' }] } } }))
    const textStop = whenStepSync('text の形の結果を照合する', () => stopOf(() => parseOfficial(createOutput(false, fromText), 'projects_list', PROJECTS_LIST_FIELDS, values.text, 'reads.fields')))
    const structuredStop = whenStepSync('structuredContent の形の結果を照合する', () => stopOf(() => parseOfficial(createOutput(false, fromStructured), 'projects_list', PROJECTS_LIST_FIELDS, values.structured, 'reads.fields')))
    thenStepSync('どちらも github-mcp-shape で止まり、渡した値の path が表示される', () => {
      expect([textStop.kind, structuredStop.kind]).toEqual(['github-mcp-shape', 'github-mcp-shape'])
      expect(fromText.err.join('')).toContain('\n  fields[0].id: ')
      expect(fromText.err.join('')).not.toContain('fields.fields')
      expect(fromStructured.err.join('')).toContain('\n  fields.fields[0].id: ')
    })
  })
})

describe('ISSUE_READ_GET・ISSUE_READ_COMMENTS・ISSUE_READ_SUB_ISSUES', () => {
  const ISSUE = { number: 5, title: 'T', state: 'OPEN', body: 'b', html_url: ISSUE_URL, closed_by_pull_requests: { references: [{ number: 7, state: 'MERGED', url: 'https://github.com/acme/app/pull/7' }] } }
  const COMMENTS = [{ id: 1, html_url: `${ISSUE_URL}#issuecomment-1`, body: 'c', user: { login: 'octo' } }]
  const SUB_ISSUES = [{ number: 6, title: 'Six', state: 'open' }, { number: 7, title: 'Seven', state: 'closed' }]

  it('get の content の text の形の Issue を、structuredContent の形と同じ Issue にする', async () => {
    await explains('`ISSUE_READ_GET` のテストです。`content` の text の形の Issue の object を渡した場合に、`structuredContent` の形と同じ値と Issue になることを確認します。')
    const shapes = givenStepSync('text の形と structuredContent の形の Issue の結果がある', () => ({ text: ISSUE, structured: { method: 'get', issue: ISSUE } }))
    const fromText = whenStepSync('text の形を読む', () => ISSUE_READ_GET.parse(shapes.text))
    const fromStructured = whenStepSync('structuredContent の形を読む', () => ISSUE_READ_GET.parse(shapes.structured))
    thenStepSync('2 つの形の値と Issue が同じになっている', () => {
      expect(fromText).toEqual({ issue: ISSUE })
      const output = createOutput(false, capture())
      expect(readIssueOf(output, fromText, 'w')).toEqual(readIssueOf(output, fromStructured, 'w'))
    })
  })

  it('get_comments の content の text の形の配列を、structuredContent の形と同じコメントにする', async () => {
    await explains('`ISSUE_READ_COMMENTS` のテストです。`content` の text の形のコメントの配列を渡した場合に、`structuredContent` の形と同じコメントになることを確認します。')
    const shapes = givenStepSync('text の形と structuredContent の形のコメントの結果がある', () => ({ text: COMMENTS, structured: { method: 'get_comments', comments: COMMENTS } }))
    const fromText = whenStepSync('text の形を読む', () => ISSUE_READ_COMMENTS.parse(shapes.text))
    const fromStructured = whenStepSync('structuredContent の形を読む', () => ISSUE_READ_COMMENTS.parse(shapes.structured))
    thenStepSync('2 つの形のコメントが同じになっている', () => {
      expect(fromText).toEqual({ comments: COMMENTS })
      expect(fromText.comments).toEqual(fromStructured.comments)
    })
  })

  it('get_sub_issues の content の text の形の配列を、structuredContent の形と同じ子の題にする', async () => {
    await explains('`ISSUE_READ_SUB_ISSUES` のテストです。`content` の text の形の sub-issue の配列を渡した場合に、`structuredContent` の形と同じ子の題になることを確認します。')
    const shapes = givenStepSync('text の形と structuredContent の形の sub-issue の結果がある', () => ({ text: SUB_ISSUES, structured: { method: 'get_sub_issues', sub_issues: SUB_ISSUES } }))
    const fromText = whenStepSync('text の形を読む', () => ISSUE_READ_SUB_ISSUES.parse(shapes.text))
    const fromStructured = whenStepSync('structuredContent の形を読む', () => ISSUE_READ_SUB_ISSUES.parse(shapes.structured))
    thenStepSync('2 つの形の子の題が同じになっている', () => {
      expect(subIssueTitlesOf(fromText)).toEqual(subIssueTitlesOf(fromStructured))
      expect(subIssueTitlesOf(fromText)).toEqual([{ number: 6, state: 'OPEN', title: 'Six' }, { number: 7, state: 'CLOSED', title: 'Seven' }])
    })
  })

  it('get_sub_issues の content の text の形が null なら、子の無い結果として読む', async () => {
    await explains('`ISSUE_READ_SUB_ISSUES` のテストです。Go の nil の slice を写した `null` を text の形で渡した場合に、子の題が空になることを確認します。')
    const text = givenStepSync('null の text の形の結果がある', () => null)
    const read = whenStepSync('text の形を読む', () => ISSUE_READ_SUB_ISSUES.parse(text))
    thenStepSync('包み直した値になり、子の題が空となっている', () => {
      expect(read).toEqual({ sub_issues: null })
      expect(subIssueTitlesOf(read)).toEqual([])
    })
  })

  it('content の text の形の誤りは、渡した値の path を添えて github-mcp-shape で止める', async () => {
    await explains('`ISSUE_READ_GET` と `ISSUE_READ_COMMENTS` のテストです。text の形で `html_url` が不足している場合に、包み直す前の `html_url` や `[0].html_url` を表示して止めることを確認します。')
    const values = givenStepSync('html_url の無い get と get_comments の text の形と、issue の無い get の structuredContent の形の結果がある', () => ({
      issue: { number: 5, title: 'T', state: 'OPEN' },
      comments: [{ id: 1 }],
      method: { method: 'get' },
    }))
    const issue = whenStepSync('get の text の形の結果を照合する', () => shapeStopOf(output => parseOfficial(output, 'issue_read', ISSUE_READ_GET, values.issue, 'reads.issues[0]')))
    const comments = whenStepSync('get_comments の text の形の結果を照合する', () => shapeStopOf(output => parseOfficial(output, 'issue_read', ISSUE_READ_COMMENTS, values.comments, 'reads.comments')))
    const method = whenStepSync('get の structuredContent の形の結果を照合する', () => shapeStopOf(output => parseOfficial(output, 'issue_read', ISSUE_READ_GET, values.method, 'reads.issues[0]')))
    thenStepSync('どれも github-mcp-shape で止まり、渡した値の path が表示される', () => {
      expect([issue.stop.kind, comments.stop.kind, method.stop.kind]).toEqual(['github-mcp-shape', 'github-mcp-shape', 'github-mcp-shape'])
      expect(issue.text).toContain('\n  html_url: ')
      expect(issue.text).not.toContain('issue.html_url')
      expect(comments.text).toContain('\n  [0].html_url: ')
      expect(comments.text).not.toContain('comments[0]')
      expect(method.text).toContain('\n  issue: ')
    })
  })

  it('html_url が Issue の URL でなければ、text の形と structuredContent の形のそれぞれの path で止める', async () => {
    await explains('`ISSUE_READ_GET` のテストです。`html_url` が Issue の URL でない場合に、2 つの形のそれぞれの path（`html_url` と `issue.html_url`）と誤った URL を表示することを確認します。')
    const values = givenStepSync('html_url が Issue の URL でない text の形と structuredContent の形の結果がある', () => ({
      text: { ...ISSUE, html_url: 'https://example.com/x' },
      structured: { method: 'get', issue: { ...ISSUE, html_url: 'https://example.com/x' } },
    }))
    const fromText = whenStepSync('text の形の結果を照合する', () => shapeStopOf(output => parseOfficial(output, 'issue_read', ISSUE_READ_GET, values.text, 'reads.issues[0]')))
    const fromStructured = whenStepSync('structuredContent の形の結果を照合する', () => shapeStopOf(output => parseOfficial(output, 'issue_read', ISSUE_READ_GET, values.structured, 'reads.issues[0]')))
    thenStepSync('どちらも github-mcp-shape で止まり、それぞれの path と誤った URL が表示される', () => {
      expect([fromText.stop.kind, fromStructured.stop.kind]).toEqual(['github-mcp-shape', 'github-mcp-shape'])
      expect(fromText.text).toContain('\n  html_url: not an Issue URL: https://example.com/x')
      expect(fromText.text).not.toContain('issue.html_url')
      expect(fromStructured.text).toContain('\n  issue.html_url: not an Issue URL: https://example.com/x')
    })
  })
})

describe('issueFieldDefinitionsOf', () => {
  it('full_database_id があればそれを、無ければ id を、書くときの ID にする', async () => {
    await explains('`issueFieldDefinitionsOf` のテストです。full_database_id が数の場合・無い場合に、書くときの ID を文字にした full_database_id か id にすることと、選択肢の id が無くても写すことを確認します。')
    const read = givenStepSync('full_database_id がある欄と無い欄の結果がある', () => LIST_ISSUE_FIELDS.parse([
      { id: 'IF_1', name: 'Priority', data_type: 'single_select', full_database_id: 99, options: [{ id: 'p1', name: 'High' }, { name: 'Low' }] },
      { id: 'IF_2', name: 'Note', data_type: 'text' },
    ]))
    const definitions = whenStepSync('Issue の欄の定義を作る', () => issueFieldDefinitionsOf(read))
    thenStepSync('fieldId は full_database_id か id から写り、選択肢は id が無くても写る', () => {
      expect(definitions.map(definition => [definition.name, definition.fieldId])).toEqual([['Priority', '99'], ['Note', 'IF_2']])
      expect(definitions[0]?.options).toEqual([{ id: 'p1', name: 'High' }, { name: 'Low' }])
    })
  })

  it('結果が null なら、空の配列を返す', async () => {
    await explains('`issueFieldDefinitionsOf` のテストです。結果が null の場合に、空の配列を返すことを確認します。')
    const read = givenStepSync('null の結果がある', () => null)
    const definitions = whenStepSync('Issue の欄の定義を作る', () => issueFieldDefinitionsOf(read))
    thenStepSync('定義が空の配列になっている', () => {
      expect(definitions).toEqual([])
    })
  })
})

describe('issueTypeNamesOf', () => {
  it('名前の無い type と、使えない type は外す', async () => {
    await explains('`issueTypeNamesOf` のテストです。名前が null か無い type と、is_enabled が false の type を外し、使える type の名前だけを返すことを確認します。')
    const types = givenStepSync('名前の無い type と使えない type を含む type の結果がある', () => [{ name: 'Task', is_enabled: true }, { name: 'Bug' }, { name: null }, {}, { name: 'Old', is_enabled: false }])
    const names = whenStepSync('type の名前を取り出す', () => issueTypeNamesOf(types))
    thenStepSync('使える type の名前だけが残る', () => {
      expect(names).toEqual(['Task', 'Bug'])
    })
  })

  it('結果が null なら、空の配列を返す', async () => {
    await explains('`issueTypeNamesOf` のテストです。結果が null の場合に、空の配列を返すことを確認します。')
    const types = givenStepSync('null の結果がある', () => null)
    const names = whenStepSync('type の名前を取り出す', () => issueTypeNamesOf(types))
    thenStepSync('名前が空の配列になっている', () => {
      expect(names).toEqual([])
    })
  })
})

describe('collaboratorLoginsOf', () => {
  it('collaborator の login を並べ、items が無ければ空の配列を返す', async () => {
    await explains('`collaboratorLoginsOf` のテストです。items がある結果からは login を並べ、items が無い結果からは空の配列を返すことを確認します。')
    const reads = givenStepSync('items を持つ結果と持たない結果がある', () => ({ withItems: { items: [{ login: 'a' }, { login: 'b' }] }, withoutItems: {} }))
    const withItems = whenStepSync('items がある結果から login を取り出す', () => collaboratorLoginsOf(reads.withItems))
    const withoutItems = whenStepSync('items が無い結果から login を取り出す', () => collaboratorLoginsOf(reads.withoutItems))
    thenStepSync('items がある結果は login が並び、無い結果は空の配列になっている', () => {
      expect(withItems).toEqual(['a', 'b'])
      expect(withoutItems).toEqual([])
    })
  })
})
