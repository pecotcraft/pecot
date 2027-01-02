/**
@module-tag component-integration
*/
import { describe, expect, it } from 'vitest'

import { githubRequests } from '../../src/infra/github-requests.js'
import { readRepositorySettings, requireSameSettings } from '../../src/infra/repository-settings.js'
import type { RepositorySettings } from '../../src/infra/repository-settings.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { fakeGithub } from '../_helpers/fake-github.js'
import type { FakeGithub } from '../_helpers/fake-github.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'
import { thrownMessage } from '../_helpers/thrown.js'

testFeature('SCENARIO_RUNS-COMMAND-SCENARIO_RUN')

const REPOSITORY = 'pecotcraft/pecot-ci-tmp-1-1-1'
const BASE = `repos/${REPOSITORY}`
const RULESETS = `${BASE}/rulesets?includes_parents=false&per_page=100`
const WORKFLOWS = `${BASE}/contents/.github/workflows?ref=main`
const PECOT_WORKFLOWS = 'repos/pecotcraft/pecot/contents/.github/workflows?ref=main'

const SETTINGS = {
  default_branch: 'main',
  visibility: 'public',
  archived: false,
  has_issues: true,
  has_projects: true,
  has_wiki: true,
  has_discussions: false,
  has_pages: false,
  allow_squash_merge: true,
  allow_merge_commit: false,
  allow_rebase_merge: false,
  allow_auto_merge: true,
  allow_update_branch: false,
  delete_branch_on_merge: true,
  squash_merge_commit_title: 'COMMIT_OR_PR_TITLE',
  squash_merge_commit_message: 'COMMIT_MESSAGES',
  merge_commit_title: 'MERGE_MESSAGE',
  merge_commit_message: 'PR_TITLE',
  updated_at: '2026-12-31T14:47:46Z',
  open_issues_count: 0,
}

const RULESET = {
  id: 7,
  name: 'main',
  target: 'branch',
  enforcement: 'active',
  bypass_actors: [{ actor_id: 1, actor_type: 'Integration', bypass_mode: 'always' }],
  conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } },
  rules: [{ type: 'deletion' }],
  updated_at: '2026-12-31T14:47:46Z',
}

function repositoryOnGithub(): FakeGithub {
  const github = fakeGithub(new Map())
  github.change(BASE, SETTINGS)
  github.change(RULESETS, [{ id: 7, name: 'main' }])
  github.change(`${BASE}/rulesets/7`, RULESET)
  github.change(WORKFLOWS, [{ path: '.github/workflows/pecot-review.yml', sha: 'review-14' }])
  github.change(`${BASE}/contents/.pecot/config/projects?ref=main`, [{ path: '.pecot/config/projects/github.com_pecotcraft_33.json', sha: 'config-1' }])
  github.change(PECOT_WORKFLOWS, [{ path: '.github/workflows/pecot-review.yml', sha: 'review-14' }])
  return github
}

function read(github: FakeGithub): RepositorySettings {
  return readRepositorySettings(githubRequests({ run: github.run }), REPOSITORY)
}

interface Compared {
  readonly before: RepositorySettings
  readonly after: RepositorySettings
  readonly github: FakeGithub
}

function readAround(change: (github: FakeGithub) => void): Compared {
  const github = givenStepSync('設定のあるリポジトリを返す GitHub のテストダブルがある', repositoryOnGithub)
  return whenStepSync('設定を読み取り、GitHub の値を変更してから、もう一度読み取る', () => {
    const before = read(github)
    change(github)
    return { before, after: read(github), github }
  })
}

interface Change {
  readonly name: string
  readonly change: (github: FakeGithub) => void
  readonly expected: readonly string[]
}

const CHANGES: readonly Change[] = [
  {
    name: 'マージの設定',
    change: (github) => { github.change(BASE, { ...SETTINGS, delete_branch_on_merge: false }) },
    expected: ['delete_branch_on_merge', 'true', 'false'],
  },
  {
    name: 'ruleset の内容',
    change: (github) => { github.change(`${BASE}/rulesets/7`, { ...RULESET, enforcement: 'disabled' }) },
    expected: ['ruleset main', '"active"', '"disabled"'],
  },
  {
    name: 'ruleset の削除',
    change: (github) => { github.change(RULESETS, []) },
    expected: ['ruleset main', '"active"', '無し'],
  },
  {
    name: 'ワークフローのファイル',
    change: (github) => { github.change(WORKFLOWS, [{ path: '.github/workflows/pecot-review.yml', sha: 'review-15' }]) },
    expected: ['.github/workflows/pecot-review.yml', '"review-14"', '"review-15"'],
  },
  {
    name: 'ワークフローのファイルの追加',
    change: (github) => { github.change(WORKFLOWS, [{ path: '.github/workflows/pecot-review.yml', sha: 'review-14' }, { path: '.github/workflows/new.yml', sha: 'new-1' }]) },
    expected: ['.github/workflows/new.yml', '無し', '"new-1"'],
  },
]

describe('requireSameSettings', () => {
  it('操作の前後で設定が同じだと、例外を送出しない', async () => {
    await explains('操作の前後のリポジトリの設定を比較する関数のテストです。更新日時と Issue の件数だけが変わった場合に、設定の変更と判定しないことを確認します。')
    const { before, after } = readAround((github) => {
      github.change(BASE, { ...SETTINGS, updated_at: '2026-12-31T14:57:49Z', open_issues_count: 3 })
      github.change(`${BASE}/rulesets/7`, { ...RULESET, updated_at: '2026-12-31T14:57:49Z' })
    })
    thenStepSync('例外を送出しない', () => {
      expect(before.get('delete_branch_on_merge')).toBe(true)
      expect(() => {
        requireSameSettings(before, after)
      }).not.toThrow()
    })
  })

  it('操作の間に pecot の main のワークフローが変更されても、例外を送出しない', async () => {
    await explains('操作の前後のリポジトリの設定を比較する関数のテストです。テストの実行中に pecot の別の PR がマージされても、シナリオが失敗しないことを確認します。')
    const { before, after, github } = readAround((fake) => {
      fake.change(PECOT_WORKFLOWS, [{ path: '.github/workflows/pecot-review.yml', sha: 'review-15' }])
    })
    thenStepSync('例外を送出せず、pecot に要求を送信しない', () => {
      expect(before.get('.github/workflows/pecot-review.yml')).toBe('review-14')
      expect(() => {
        requireSameSettings(before, after)
      }).not.toThrow()
      expect(github.requests().filter(request => !request.startsWith(`GET ${BASE}`))).toEqual([])
    })
  })

  it.each(CHANGES)('$name が変わると、項目の名前と前後の値を含む例外を送出する', async ({ change, expected }) => {
    await explains('操作の前後のリポジトリの設定を比較する関数のテストです。操作が設定を変更した場合に、シナリオが失敗し、変更された項目が分かることを確認します。')
    const { before, after } = readAround(change)
    thenStepSync('項目の名前と前後の値を含む例外を送出する', () => {
      const message = thrownMessage(() => {
        requireSameSettings(before, after)
      })
      for (const part of expected) expect(message).toContain(part)
    })
  })

  it('操作の前の設定が無いと、例外を送出する', async () => {
    await explains('操作の前後のリポジトリの設定を比較する関数のテストです。操作の前に設定を読み取っていない場合に、変更が無いと判定しないことを確認します。')
    const github = givenStepSync('設定のあるリポジトリを返す GitHub のテストダブルがある', repositoryOnGithub)
    const message = whenStepSync('操作の前の設定を指定せずに比較する', () => thrownMessage(() => {
      requireSameSettings(undefined, read(github))
    }))
    thenStepSync('操作の前の設定が無いことを含む例外を送出する', () => {
      expect(message).toContain('操作の前の設定')
    })
  })
})

describe('readRepositorySettings', () => {
  it.each([
    { name: 'マージの設定', endpoint: BASE, value: { ...SETTINGS, allow_squash_merge: undefined }, item: 'allow_squash_merge' },
    { name: 'ruleset の bypass_actors', endpoint: `${BASE}/rulesets/7`, value: { ...RULESET, bypass_actors: undefined }, item: 'bypass_actors' },
  ])('$name が応答に無いと、例外を送出する', async ({ endpoint, value, item }) => {
    await explains('リポジトリの設定を読み取る関数のテストです。トークンの権限が不足して項目が返らない場合に、変更が無いと判定しないことを確認します。')
    const github = givenStepSync('項目を返さない GitHub のテストダブルがある', () => {
      const fake = repositoryOnGithub()
      fake.change(endpoint, value)
      return fake
    })
    const message = whenStepSync('設定を読み取る', () => thrownMessage(() => read(github)))
    thenStepSync('項目の名前と、権限の不足の可能性を含む例外を送出する', () => {
      expect(message).toContain(item)
      expect(message).toContain('権限')
    })
  })

  it('ruleset に適用先の条件が無いと、条件が無いものとして読み取る', async () => {
    await explains('リポジトリの設定を読み取る関数のテストです。push の ruleset のように conditions の無い ruleset があっても、権限の不足と判定しないことを確認します。')
    const github = givenStepSync('conditions の無い ruleset を返す GitHub のテストダブルがある', () => {
      const fake = repositoryOnGithub()
      fake.change(`${BASE}/rulesets/7`, { ...RULESET, target: 'push', conditions: undefined })
      return fake
    })
    const settings = whenStepSync('設定を読み取る', () => read(github))
    thenStepSync('conditions の値が無い ruleset を返す', () => {
      expect(settings.get('ruleset main')).toEqual({ name: 'main', target: 'push', enforcement: 'active', bypass_actors: RULESET.bypass_actors, rules: RULESET.rules })
    })
  })

  it('設定のファイルのディレクトリが無いと、ファイルが無いものとして読み取る', async () => {
    await explains('リポジトリの設定を読み取る関数のテストです。pecot の設定ファイルが無いリポジトリでも、設定を読み取れることを確認します。')
    const github = givenStepSync('ワークフローのディレクトリだけがある GitHub のテストダブルがある', () => {
      const fake = repositoryOnGithub()
      fake.change(`${BASE}/contents/.pecot/config/projects?ref=main`, undefined)
      return fake
    })
    const settings = whenStepSync('設定を読み取る', () => read(github))
    thenStepSync('ワークフローのファイルだけを返す', () => {
      const names = [...settings].map(([name]) => name)
      expect(names.filter(name => name.startsWith('.'))).toEqual(['.github/workflows/pecot-review.yml'])
    })
  })
})
