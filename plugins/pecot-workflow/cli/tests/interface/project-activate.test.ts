/**
@module-tag component-integration
*/
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- 読み取りの JSON は readonly にしない */
/* eslint-disable unicorn/consistent-function-scoping -- 補助は、使う describe の近くに置く */
/* eslint-disable unicorn/no-unnecessary-parameters -- 補助の引数を、行ごとにそろえる */

// project_activate の振る舞いを、ツールをプロセス内で呼んで確かめる。
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { useIsolatedEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { DEFAULT_HOST, CONFIG_FILE as LEGACY_CONFIG_FILE, projectConfig } from '../_helpers/command-harness.js'
import type { CommandResult, CommandRun } from '../_helpers/command-harness.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { CONFIG_FILE, CONFIG_NAME, PROJECTS_DIRECTORY, configPathOf, run, tool } from '../_helpers/project-tools.js'
import { givenStepSync, thenStep, whenStep } from '../_helpers/step.js'

testFeature('PW-MCP-PROJECT_ACTIVATE')

useIsolatedEnvironment()

const ACTIVE_FILE = `${PROJECTS_DIRECTORY}/.active`
const WORKFLOW_NAMES = ['Backlog', 'Pending', 'Ready', 'Active', 'In Review', 'Archived']
const WORKFLOW_NAMES_WITH_BLOCKED = ['Backlog', 'Blocked', 'Pending', 'Ready', 'Active', 'In Review', 'Archived']
const STATUS_NAMES = ['Todo', 'In Progress', 'Done']

type Json = Record<string, unknown>

// 公式の GitHub MCP の読み取り（projects_get・projects_list）の形
const readField = (id: number, nodeId: string, name: string, names?: readonly string[]): Json => ({
  id,
  node_id: nodeId,
  name,
  data_type: names === undefined ? 'title' : 'single_select',
  ...names !== undefined && { options: names.map((option, index) => ({ id: `o${String(index + 1)}`, name: { raw: option } })) },
})
const TITLE_READ = readField(1, 'PVTF_title', 'Title')
const workflowRead = (names: readonly string[] = WORKFLOW_NAMES, name = 'pecot-status'): Json => readField(456, 'PVTSSF_workflow', name, names)
const statusRead = (names: readonly string[] = STATUS_NAMES): Json => readField(789, 'PVTSSF_status', 'Status', names)
const fieldsRead = (fields: Json[] = [TITLE_READ, workflowRead(), statusRead()], hasNextPage = false): Json => ({ fields: { fields, pageInfo: { hasNextPage } } })
// list_project_fields の content の text の形。欄に project_url が付き、pageInfo は最上位に並ぶ
const textFieldsRead = (fields: Json[] = [TITLE_READ, workflowRead(), statusRead()], hasNextPage = false): Json => ({ fields: fields.map(field => ({ ...field, project_url: 'https://github.com/users/acme/projects/1' })), pageInfo: { hasNextPage } })
const PROJECT_READ: Json = { id: 1, node_id: 'PVT_1', number: 1, title: 'board', owner: { login: 'acme' } }
const boardReads = (fields: Json = fieldsRead()): Json => ({ project: { project: PROJECT_READ }, fields })
const boardWith = (...fields: Json[]): Json => boardReads(fieldsRead(fields))

function asJson(value: unknown): Json {
  if (typeof value !== 'object' || value === null) throw new TypeError('not an object')
  return Object.fromEntries(Object.entries(value))
}

function savedConfig(result: Readonly<Pick<CommandResult, 'read'>>, file = CONFIG_FILE): Json {
  const text = result.read(file)
  if (text === undefined) throw new Error(`no such file: ${file}`)
  return asJson(JSON.parse(text))
}

function workflowOptions(result: Readonly<CommandResult>): Json {
  const fields = asJson(asJson(savedConfig(result)['project'])['fields'])
  return asJson(asJson(fields['workflow'])['options'])
}

function repositoriesOf(result: Readonly<Pick<CommandResult, 'read'>>, file = CONFIG_FILE): unknown {
  return savedConfig(result, file)['repositories']
}

// 移行の前の形（進行の欄の旧い名前と、旧い名前の設定ファイル）
const LEGACY_FIELD = 'pecot-workflow-acme'
const LEGACY_NAME = path.parse(LEGACY_CONFIG_FILE).name
const legacyConfig: Partial<CommandRun> = { config: projectConfig({ extra: { workflow_suffix: 'acme' } }), configFile: LEGACY_CONFIG_FILE }

// 廃止した fields.priority・fields.size を足した、旧い形の設定
function withOldFields(saved: Json): Json {
  const project = asJson(saved['project'])
  const oldFields = { priority: { id: 'PVTSSF_priority', options: { high: 'p1', medium: 'p2', low: 'p3' } }, size: { id: 'PVTSSF_size', options: { xs: 's1', s: 's2', m: 's3', l: 's4' } } }
  return { ...saved, project: { ...project, fields: { ...asJson(project['fields']), ...oldFields } } }
}

const movedNote = (name: string): string => `warning: the project config is now named ${name}\n  use this name for the project input and the PECOT_REVIEW_PROJECT variable\n`

describe('project_activate', () => {
  const reference = (project: string, reads: Json = boardReads()): Readonly<Record<string, unknown>> => ({ project, host: DEFAULT_HOST, owner: 'acme', reads })
  const activateByNumber = async (extra: Partial<CommandRun> = {}, reads: Json = boardReads()): Promise<CommandResult> =>
    await run('project_activate', reference('1', reads), { config: false, ...extra })
  const existing = (repositories: Json[], extra: Json = {}): Partial<CommandRun> => ({ config: projectConfig({ repositories, extra }) })

  it('欄の一覧を content の text の形で渡すと、structuredContent の形と同じ設定ファイルを作り、続きのページも読み分ける', async () => {
    await explains('`project_activate` の読み取りの形のテストです。欄の一覧を `content` の text の形で渡した場合に、`structuredContent` の形と同じ設定ファイルを作り、続きのページの有無も読むことを確認します。')
    const request = givenStepSync('欄の一覧を content の text の形で渡す場合の入力がある', () => boardReads())
    const structured = await whenStep('project_activate をプロジェクトの番号で呼ぶ', () => activateByNumber({}, request))
    const text = await whenStep('project_activate をプロジェクトの番号で呼ぶ', () => activateByNumber({}, boardReads(textFieldsRead())))
    const nextPageReads = boardReads(textFieldsRead([TITLE_READ, workflowRead()], true))
    const nextPage = await whenStep('project_activate を呼ぶ', () => tool('project_activate', reference('1', nextPageReads), { config: false }))
    await thenStep('2 つの形で作った設定ファイルが期待どおりになっている', () => {
      expect(text.code).toBe(0)
      expect(text.read(CONFIG_FILE)).toBe(structured.read(CONFIG_FILE))
    })
    await thenStep('text の形の続きのページで invalid-input の失敗になる', () => {
      expect(nextPage).toMatchObject({ isError: true, structured: { kind: 'invalid-input' } })
      expect(nextPage.structured['detail']).toMatch(/^list_project_fields in reads\.fields has a next page/u)
    })
  })

  it('設定ファイルに fields.priority・fields.size が残っていると、ボードと同じ内容でも update で書き直し、2 つのキーを消す', async () => {
    await explains('`project_activate` の古い `fields.priority` と `fields.size` のテストです。設定ファイルにこの 2 つのキーが残っている場合は、ボードと同じ内容でも `update` で書き直してキーを削除することを確認します。')
    const request = givenStepSync('設定ファイルに fields.priority・fields.size が残っている場合の入力がある', () => boardReads())
    const first = await whenStep('project_activate をプロジェクトの番号で呼ぶ', () => activateByNumber({}, request))
    const again = await whenStep('project_activate をプロジェクトの番号で呼ぶ', () => activateByNumber({ config: withOldFields(savedConfig(first)) }))
    const data = await whenStep('project_activate を呼ぶ', () => tool('project_activate', reference('1'), { config: withOldFields(savedConfig(first)) }))
    await thenStep('旧い欄を消した同期の結果が期待どおりになっている', () => {
      expect(again.code).toBe(0)
      expect(again.stderr).toBe(`updated: config file ${configPathOf(again)}\nset: active project to ${CONFIG_NAME}\n`)
      expect(again.read(CONFIG_FILE)).toBe(first.read(CONFIG_FILE))
    })
    await thenStep('同期し直した change が update になっている', () => {
      expect(data.structured).toMatchObject({ change: 'update', project: CONFIG_NAME })
    })
  })

  it('pecot-status と旧い名前の進行の欄が両方あるボードでも、pecot-status の欄で同期する', async () => {
    await explains('`project_activate` の進行の欄のテストです。`pecot-status` と旧い名前の進行の欄が両方ある場合でも、`pecot-status` の欄で同期することを確認します。')
    const legacy = readField(455, 'PVTSSF_legacy', LEGACY_FIELD, WORKFLOW_NAMES)
    const request = givenStepSync('project_activate への入力がある', () => ({ project: CONFIG_NAME, reads: boardWith(TITLE_READ, legacy, workflowRead(), statusRead()) }))
    const result = await whenStep('project_activate を呼ぶ', () => run('project_activate', request))
    await thenStep('pecot-status の欄で同期した設定が期待どおりになっている', () => {
      expect(result.code).toBe(0)
      expect(savedConfig(result)).toMatchObject({ project: { fields: { workflow: { id: 'PVTSSF_workflow' } } } })
      expect(result.read(ACTIVE_FILE)?.trim()).toBe(path.basename(CONFIG_FILE))
    })
  })

  it('旧い名前の進行の欄だけがあるボードも、初期化済みとして同期する', async () => {
    await explains('`project_activate` の旧い名前の進行の欄のテストです。旧い名前の進行の欄だけがあるボードの場合は、初期化済みとして同期することを確認します。')
    const request = givenStepSync('project_activate への入力がある', () => boardWith(TITLE_READ, workflowRead(WORKFLOW_NAMES, LEGACY_FIELD), statusRead()))
    const result = await whenStep('project_activate をプロジェクトの番号で呼ぶ', () => activateByNumber({}, request))
    await thenStep('旧い名前の欄で同期した設定が期待どおりになっている', () => {
      expect(result.code).toBe(0)
      expect(savedConfig(result)).toMatchObject({ project: { fields: { workflow: { id: 'PVTSSF_workflow' } } } })
    })
  })

  it('旧い名前の設定ファイルを渡すと、新しい名前に移し、アクティブな設定を新しい名前にする', async () => {
    await explains('`project_activate` の旧い名前の設定ファイルのテストです。旧い名前の設定ファイルを指定した場合は、新しい名前へ移動し、アクティブな設定も新しい名前にすることを確認します。')
    const request = givenStepSync('旧い名前の設定ファイルを渡す場合の入力がある', () => ({ project: LEGACY_NAME, reads: boardReads() }))
    const result = await whenStep('project_activate を呼ぶ', () => run('project_activate', request, legacyConfig))
    await thenStep('設定ファイルの移行の標準エラーが期待どおりになっている', () => {
      expect(result.code).toBe(0)
      expect(result.stderr).toBe(`moved: config file ${path.join(result.directory, LEGACY_CONFIG_FILE)} to ${configPathOf(result)}\n${movedNote(CONFIG_NAME)}updated: config file ${configPathOf(result)}\nset: active project to ${CONFIG_NAME}\n`)
      expect(result.read(LEGACY_CONFIG_FILE)).toBeUndefined()
      expect(result.read(ACTIVE_FILE)?.trim()).toBe(path.basename(CONFIG_FILE))
    })
  })

  it('設定ファイルの名前と中身の所有者が大文字を含むと、読んだボードの表記の名前に移す', async () => {
    await explains('所有者の表記が `Acme` の設定ファイルがある場合の `project_activate` のテストです。同じボードの設定ファイルとして扱い、登録したリポジトリを引き継いで、読み取ったボードの表記の名前へ移動することを確認します。')
    const upperFile = `${PROJECTS_DIRECTORY}/${DEFAULT_HOST}_Acme_1.json`
    const upper = givenStepSync('所有者を Acme と書いた設定ファイルがある', () => ({ config: projectConfig({ repositories: [{ owner: 'acme', name: 'demo' }], extra: { owner: 'Acme' } }), configFile: upperFile }))
    const result = await whenStep('project_activate をプロジェクトの番号で呼ぶ', () => activateByNumber(upper))
    await thenStep('読んだボードの表記の設定ファイルだけが残り、リポジトリを引き継ぐ', () => {
      expect(result.code).toBe(0)
      expect(result.read(upperFile)).toBeUndefined()
      expect(savedConfig(result)).toMatchObject({ owner: 'acme', repositories: [{ owner: 'acme', name: 'demo' }] })
    })
  })

  it('廃止した changelog_file・packages・release_type を持つ設定ファイルのプロジェクトを同期すると、それらの項目を書かない', async () => {
    await explains('`project_activate` の廃止した項目のテストです。既存の設定ファイルのリポジトリに `changelog_file`・`packages`・`release_type` がある場合は、失敗せずに同期し、それらの項目を除いて書き直すことを確認します。')
    const legacy = { owner: 'acme', name: 'demo', develop_branch: 'dev', changelog_file: 'docs/CHANGELOG.md', packages: [{ name: 'a', changelog: 'a/CHANGELOG.md' }], release_type: 'multi' }
    const request = givenStepSync('廃止した changelog_file・packages・release_type を持つ設定ファイルのプロジェクトを同期する場合の入力がある', () => boardReads())
    const result = await whenStep('project_activate をプロジェクトの番号で呼ぶ', () => activateByNumber(existing([legacy]), request))
    await thenStep('書き直したリポジトリの設定が期待どおりになっている', () => {
      expect(result.code).toBe(0)
      expect(repositoriesOf(result)).toEqual([{ owner: 'acme', name: 'demo', develop_branch: 'dev' }])
    })
  })

  it('ボードの値が小文字の blocked でも、設定ファイルに id を書く', async () => {
    await explains('`project_activate` の小文字の `blocked` のテストです。ボードの選択肢が小文字の `blocked` でも、設定ファイルに `blocked` のキーで id を書くことを確認します。')
    const names = WORKFLOW_NAMES_WITH_BLOCKED.map(name => name === 'Blocked' ? 'blocked' : name)
    const request = givenStepSync('project_activate への入力がある', () => boardWith(TITLE_READ, workflowRead(names)))
    const result = await whenStep('project_activate をプロジェクトの番号で呼ぶ', () => activateByNumber({}, request))
    await thenStep('小文字の blocked の id が期待どおりになっている', () => {
      expect(result.code).toBe(0)
      expect(workflowOptions(result)).toHaveProperty('blocked', 'o2')
    })
  })

  it('Status のフィールドが存在しないボードを同期すると、fields.status を書かない', async () => {
    await explains('`project_activate` の Status のフィールドのテストです。Status のフィールドが存在しないボードを同期した場合は、設定ファイルに `fields.status` を書かないことを確認します。')
    const request = givenStepSync('Status のフィールドが存在しないボードを同期する場合の入力がある', () => boardWith(TITLE_READ, workflowRead()))
    const result = await whenStep('project_activate をプロジェクトの番号で呼ぶ', () => activateByNumber({}, request))
    await thenStep('fields.status を書かない設定が期待どおりになっている', () => {
      expect(result.code).toBe(0)
      const saved = asJson(savedConfig(result)['project'])
      expect(asJson(saved['fields'])).not.toHaveProperty('status')
    })
  })

  describe('MCP の data', () => {
    it.for([
      { name: 'host', input: { project: '1', owner: 'acme' } },
      { name: 'owner', input: { project: '1', host: DEFAULT_HOST } },
    ])('ボードの番号に $name を添えていないと、kind が invalid-input の失敗を返す', async ({ name, input }) => {
      await explains(`\`project_activate\` の \`${name}\` が不足している場合のテストです。ボードの番号だけではボードが決まらないため、\`${name}\` を求める \`invalid-input\` の失敗と、呼び方の例を返すことを確認します。`)
      const request = givenStepSync(`${name} を渡していない入力がある`, () => input)
      const result = await whenStep('project_activate を呼ぶ', () => tool('project_activate', request, { config: false }))
      await thenStep('不足する入力と、呼び方の例を返す', () => {
        expect(result).toMatchObject({ isError: true, structured: { kind: 'invalid-input' } })
        expect(result.structured['detail']).toBe(`${name} is required\n  example: project_activate with project: "1", host: "github.com", owner: "example-org"\n  example: project_activate with project: "ghes.example.com_example-org_1"`)
      })
    })

    it('reads の形が公式の GitHub MCP の結果と違うと、kind が github-mcp-shape の失敗を返す', async () => {
      await explains('`project_activate` の読み取りの形のテストです。欄の一覧が配列でない場合と、単一選択の欄に `node_id` が無い場合は、`kind` が `github-mcp-shape` の失敗を返すことを確認します。')
      const request = givenStepSync('reads の形が公式の GitHub MCP の結果と違う場合の入力がある', () => reference('1', { ...boardReads(), fields: { fields: { fields: 'none' } } }))
      const notList = await whenStep('project_activate を呼ぶ', () => tool('project_activate', request, { config: false }))
      const withoutNodeId = { ...workflowRead(), node_id: undefined }
      const noNodeId = await whenStep('project_activate を呼ぶ', () => tool('project_activate', reference('1', boardWith(TITLE_READ, withoutNodeId)), { config: false }))
      await thenStep('欄の一覧が配列でないときの失敗が期待どおりになっている', () => {
        expect(notList).toMatchObject({ isError: true, structured: { kind: 'github-mcp-shape' } })
      })
      await thenStep('node_id が無いときの失敗が期待どおりになっている', () => {
        expect(noNodeId).toMatchObject({ isError: true, structured: { kind: 'github-mcp-shape', detail: 'the result of projects_list in reads.fields has no node_id for field pecot-status' } })
      })
    })

    it.for([
      { key: 'number', name: 'number', project: { ...PROJECT_READ, number: undefined } },
      { key: 'owner', name: 'owner.login', project: { ...PROJECT_READ, owner: undefined } },
      { key: 'node_id', name: 'node_id', project: { ...PROJECT_READ, node_id: undefined } },
    ])('ボードの読み取りに $key が無いと、kind が github-mcp-shape の失敗を返す', async ({ key, name, project }) => {
      await explains(`\`project_activate\` のボードの読み取りの形のテストです。\`${key}\` が無いと、読み取ったボードを指定と比べられないか、設定に記録できないため、\`github-mcp-shape\` の失敗を返すことを確認します。`)
      const request = givenStepSync(`${key} の無いボードの読み取りがある`, () => reference('1', { ...boardReads(), project: { project } }))
      const result = await whenStep('project_activate を呼ぶ', () => tool('project_activate', request, { config: false }))
      await thenStep('無い項目の名前を失敗として返し、設定ファイルを作成しない', () => {
        expect(result).toMatchObject({ isError: true, structured: { kind: 'github-mcp-shape', detail: `the result of projects_get in reads.project has no ${name}` } })
        expect(result.read(CONFIG_FILE)).toBeUndefined()
      })
    })

    it('host が渡した設定ファイルの host と違うと、warnings に 1 つ入れ、設定ファイルの host で同期する', async () => {
      await explains('`project_activate` の `host` が設定ファイルの host と異なる場合のテストです。異なる `host` を指定した場合は、`warnings` に警告を 1 件含め、保存する host を変えないことを確認します。')
      const request = givenStepSync('host が渡した設定ファイルの host と違う場合の入力がある', () => ({ project: CONFIG_NAME, host: 'github.com', reads: boardReads() }))
      const result = await whenStep('project_activate を呼ぶ', () => tool('project_activate', request))
      await thenStep('host の食い違いの warnings が期待どおりになっている', () => {
        expect(result.isError).toBe(false)
        expect(result.structured['warnings']).toEqual([`host: "github.com" differs from the config file host (${DEFAULT_HOST})\n  using the config file host`])
        expect(savedConfig(result)['host']).toBe(DEFAULT_HOST)
      })
    })
  })
})
