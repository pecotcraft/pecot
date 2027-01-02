/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時ディレクトリ配下のみ */
// 設定ファイルの同期と、project の各コマンドが共有する判定。ボードは読んだ結果を渡す。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'
import { givenStepSync, outcomeOf, replay, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'

import { setEnvironment } from '../../../tests/_helpers/environment.js'
import { parseJson } from '../../../tests/_helpers/json.js'
import { makeTemporaryDirectory } from '../../../tests/_helpers/temporary.js'
import { capture } from '../../../tests/_helpers/captured-io.js'
import type { CapturedIo } from '../../../tests/_helpers/captured-io.js'
import type { JsonObject } from '../../domain/json.js'
import { GitHubAPIError } from '../../infra/github/errors.js'
import { CommandExit } from '../command-definition.js'
import { createOutput } from '../output.js'
import type { Output } from '../output.js'
import { buildRepository, failApi, fieldNodesOf, lastFieldNamed, missingRequiredOptions, placeProjectConfig, planWorkflowFieldOf, reportConfigMove, syncProjectConfig, textOf } from '../project-sync.js'
import type { BoardSnapshot, SyncedProjectConfig } from '../project-sync.js'
// 案内のコマンドの形を登録する
import '../../../tests/_helpers/hint-commands.js'

testFeature('PA-ACTION-GITHUB_OPS')

type Json = JsonObject

const HOST = 'github.com'
const WORKFLOW_NAMES = ['Pending', 'Backlog', 'Ready', 'Active', 'In Review', 'Archived']
const options = (names: readonly string[]): Json[] => names.map((name, index) => ({ id: `o${String(index + 1)}`, name }))

function workflowField(names: readonly string[] = WORKFLOW_NAMES, name = 'pecot-status'): Json {
  return { id: 'PVTSSF_workflow', name, databaseId: 456, options: options(names) }
}

const statusField: Json = { id: 'PVTSSF_status', name: 'Status', options: options(['Todo', 'In Progress', 'Done']) }

function board(fields: readonly Json[]): BoardSnapshot {
  return { id: 'PVT_1', number: 1, title: 'board', fields }
}

interface Captured {
  readonly io: CapturedIo
  readonly out: Output
}

function captured(isDryRun = false): Captured {
  const io = capture()
  return { io, out: createOutput(isDryRun, io) }
}

function useProjectRoot(): string {
  const root = makeTemporaryDirectory()
  setEnvironment({ CLAUDE_PROJECT_DIR: root })
  return path.join(root, '.pecot', 'config', 'projects')
}

function writeConfig(directory: string, fileName: string, data: Json): string {
  mkdirSync(directory, { recursive: true })
  const file = path.join(directory, fileName)
  writeFileSync(file, `${JSON.stringify(data, undefined, 2)}\n`)
  return file
}

function boardConfig(repositories: readonly Json[] = []): Json {
  return { host: HOST, owner: 'acme', project: { number: 1, id: 'PVT_1', fields: { workflow: { id: 'PVTSSF_workflow', options: {} } } }, repositories }
}

interface SyncAgain {
  readonly second: SyncedProjectConfig
  readonly err: string
  readonly isActivated: boolean
}

// 同じボードを 2 回同期する。2 回目の前に、アクティブの設定を別のファイルに向けておく
function syncTwice(extra: Readonly<{ activateIfUnchanged?: boolean, isDryRun?: boolean }>): SyncAgain {
  const directory = useProjectRoot()
  const read = board([workflowField()])
  syncProjectConfig(captured().out, read, { owner: 'acme', host: HOST, skipIfUnchanged: true })
  const activeFile = path.join(directory, '.active')
  writeFileSync(activeFile, 'other.json\n')
  const { io, out } = captured(extra.isDryRun === true)
  const second = syncProjectConfig(out, read, { owner: 'acme', host: HOST, skipIfUnchanged: true, ...extra })
  return { second: { ...second, configPath: path.basename(second.configPath) }, err: io.err.join('').replaceAll(directory, '<dir>'), isActivated: readFileSync(activeFile, 'utf8') !== 'other.json\n' }
}

describe('textOf', () => {
  it.for([
    { name: 'undefined', value: undefined, expected: 'None' },
    { name: '文字列', value: 'x', expected: 'x' },
    { name: '数', value: 3, expected: '3' },
    { name: '真偽値', value: true, expected: 'True' },
  ])('$name を指定すると、Python の str() と同じ文字列に変換する', async ({ name, value, expected }) => {
    await explains(`値を文字列に変換する関数（\`textOf\`）のテストです。${name}を指定した場合に、Python の \`str()\` と同じ文字列（\`${expected}\`）になることを確認します。`)
    const input = givenStepSync(`${name}の値がある`, () => value)
    const text = whenStepSync('値を文字列に変換する', () => textOf(input))
    thenStepSync(`Python の str() と同じ文字列 ${expected} を返す`, () => {
      expect(text).toBe(expected)
    })
  })
})

describe('failApi', () => {
  it('API のエラーに状態コードがある場合はメッセージに付け、ない場合は付けずに止める', async () => {
    await explains('API の失敗を報告して止める関数（`failApi`）のテストです。HTTP の状態コードを持つエラーでは `(status 502)` を付け、持たないエラーでは付けずに、`CommandExit` が発生することを確認します。')
    const withStatus = givenStepSync('状態コードを持つエラーの出力を捕捉している', () => captured())
    const withoutStatus = givenStepSync('状態コードを持たないエラーの出力を捕捉している', () => captured())
    const outcomeWithStatus = whenStepSync('状態コード 502 を持つエラーで API の失敗を報告する', () => outcomeOf(() => failApi(withStatus.out, 'read the board', new GitHubAPIError('boom', { statusCode: 502 }))))
    const outcomeWithoutStatus = whenStepSync('状態コードを持たないエラーで API の失敗を報告する', () => outcomeOf(() => failApi(withoutStatus.out, 'read the board', new GitHubAPIError('boom'))))
    thenStepSync('どちらも例外で止め、状態コードがある場合だけメッセージに状態コードを付ける', () => {
      expect(() => replay(outcomeWithStatus)).toThrow(CommandExit)
      expect(() => replay(outcomeWithoutStatus)).toThrow(CommandExit)
      expect([withStatus.io.err.join(''), withoutStatus.io.err.join('')]).toEqual([
        'error: could not read the board (status 502): boom\n',
        'error: could not read the board: boom\n',
      ])
    })
  })
})

describe('進行の欄の判定', () => {
  it('選択肢を持つフィールドの名前から、そのまま使う・改名する・新規に作成する、のいずれかを決める', async () => {
    await explains('ワークフローのフィールドの扱いを決める関数（`planWorkflowFieldOf`）のテストです。現在の名前のフィールドはそのまま使い、旧い名前のフィールドは改名し、どちらも存在しなければ新規に作成すると判定することを確認します。')
    const fieldLists = givenStepSync('現在の名前・旧い名前・どちらも無い場合のフィールドの一覧がある', () => [
      [workflowField()],
      [workflowField(WORKFLOW_NAMES, 'pecot-workflow-acme'), { name: 'Title' }],
      [{ name: 'Title' }, 'x'],
    ])
    const plans = whenStepSync('それぞれのフィールドの一覧から扱いを決める', () => fieldLists.map(fields => planWorkflowFieldOf(fields)))
    thenStepSync('そのまま使う・改名する・新規に作成する、の順に判定する', () => {
      expect(plans).toEqual([
        { kind: 'current', use: 'pecot-status' },
        { kind: 'rename', from: 'pecot-workflow-acme', use: 'pecot-status' },
        { kind: 'create', use: 'pecot-status' },
      ])
    })
  })

  it('fields.nodes を取り出し、存在しない場合は空の配列にする', async () => {
    await explains('プロジェクトからフィールドの一覧を取り出す関数（`fieldNodesOf`）のテストです。`fields.nodes` が存在する場合はその配列を返し、存在しない場合は空の配列を返すことを確認します。')
    const projects = givenStepSync('fields.nodes がある場合と無い場合のプロジェクトがある', () => [{ fields: { nodes: [{ name: 'a' }] } }, {}])
    const nodes = whenStepSync('それぞれのプロジェクトからフィールドを取り出す', () => projects.map(project => fieldNodesOf(project)))
    thenStepSync('ある場合はその配列を返し、無い場合は空の配列を返す', () => {
      expect(nodes).toEqual([[{ name: 'a' }], []])
    })
  })

  it('同じ名前で選択肢を持つフィールドが複数ある場合は後のものを返し、選択肢を持たないフィールドは選ばない', async () => {
    await explains('名前でフィールドを探す関数（`lastFieldNamed`）のテストです。同じ名前で選択肢を持つフィールドが 2 つある場合は後のものを返し、選択肢を持たないフィールドは選ばず `undefined` を返すことを確認します。')
    const later = givenStepSync('同じ名前で選択肢を持つ後のフィールドがある', () => ({ name: 'Status', options: [], id: 'later' }))
    const withOptions = givenStepSync('同じ名前で選択肢を持つ 2 つのフィールドの一覧がある', () => [{ name: 'Status', options: [], id: 'first' }, later])
    const withoutOptions = givenStepSync('選択肢を持たないフィールドの一覧がある', () => [{ name: 'Status', id: 'plain' }])
    const found = whenStepSync('それぞれの一覧から Status を名前で探す', () => [
      lastFieldNamed(withOptions, 'Status'),
      lastFieldNamed(withoutOptions, 'Status'),
    ])
    thenStepSync('後のフィールドを返し、選択肢を持たないフィールドは選ばず undefined を返す', () => {
      expect(found).toEqual([later, undefined])
    })
  })

  it('必須の選択肢の不足を、大文字と小文字を区別せず、必要な順に返す', async () => {
    await explains('不足している必須の選択肢を求める関数（`missingRequiredOptions`）のテストです。`backlog` や `READY` のように大文字と小文字が違う名前は存在するものとして扱い、不足分を必要な順に返すことを確認します。')
    const fields = givenStepSync('大文字と小文字が違う選択肢を持つフィールドと、名前の無い選択肢を持つフィールドがある', () => [
      { options: options(['backlog', 'READY', 'Active']) },
      { options: [{ id: 'x' }] },
    ])
    const missing = whenStepSync('それぞれのフィールドから不足分を求める', () => fields.map(field => missingRequiredOptions(field)))
    thenStepSync('大文字と小文字を区別せずに数え、不足分を必要な順に返す', () => {
      expect(missing).toEqual([
        ['Pending', 'In Review', 'Archived'],
        ['Pending', 'Backlog', 'Ready', 'Active', 'In Review', 'Archived'],
      ])
    })
  })
})

describe('buildRepository', () => {
  it('リポジトリの設定は、モデルで定義した順のキーで作成する', async () => {
    await explains('リポジトリの設定を作成する関数（`buildRepository`）のテストです。渡した順序に関係なく、キーが `owner`・`name`・`develop_branch` など、モデルで定義した順序に並ぶことを確認します。')
    const input = givenStepSync('キーの順序を入れ替えたリポジトリの値がある', () => ({ release_branch: 'b', name: 'r', owner: 'o' }))
    const built = whenStepSync('リポジトリの設定を作成する', () => buildRepository(input))
    thenStepSync('キーをモデルで定義した順に並べる', () => {
      expect(Object.keys(built)).toEqual(['owner', 'name', 'develop_branch', 'release_branch'])
    })
  })
})

describe('placeProjectConfig', () => {
  it('同じボードを指す旧い名前の設定ファイルが 1 つの場合は、移動元にする', async () => {
    await explains('設定ファイルの置き場所を決める関数（`placeProjectConfig`）のテストです。同じボードを指す旧い名前のファイルが 1 つだけの場合に、新しい名前（`github.com_acme_1.json`）への移動元として返すことを確認します。')
    const directory = givenStepSync('プロジェクトの設定の置き場所がある', () => useProjectRoot())
    givenStepSync('同じボードを指す旧い名前の設定ファイルが 1 つある', () => {
      writeConfig(directory, 'old.json', boardConfig())
    })
    const placed = whenStepSync('設定ファイルの置き場所を決める', () => placeProjectConfig(captured().out, { host: HOST, owner: 'acme', number: 1 }))
    thenStepSync('新しい名前のパスと、旧い名前のファイルを移動元として返す', () => {
      expect(placed).toEqual({ configPath: path.join(directory, 'github.com_acme_1.json'), movedFrom: path.join(directory, 'old.json') })
    })
  })

  it('同じボードを指す旧い名前の設定ファイルが 2 つ以上の場合は、ファイル名を並べて止める', async () => {
    await explains('同じボードを指す設定ファイルが 2 つ存在する場合のテストです。移動元を決められないため、ファイル名を並べたエラーを表示し、`CommandExit` が発生することを確認します。')
    const directory = givenStepSync('プロジェクトの設定の置き場所がある', () => useProjectRoot())
    givenStepSync('同じボードを指す設定ファイル a.json がある', () => {
      writeConfig(directory, 'a.json', boardConfig())
    })
    givenStepSync('同じボードを指す設定ファイル b.json がある', () => {
      writeConfig(directory, 'b.json', boardConfig())
    })
    const { io, out } = givenStepSync('出力を捕捉している', () => captured())
    const outcome = whenStepSync('設定ファイルの置き場所を決める', () => outcomeOf(() => placeProjectConfig(out, { host: HOST, owner: 'acme', number: 1 })))
    thenStepSync('ファイル名を並べたエラーを表示し、例外で止める', () => {
      expect(() => replay(outcome)).toThrow(CommandExit)
      expect(io.err.join('')).toBe('error: several config files point to project #1:\n  - a.json\n  - b.json\n  remove all but one, then run again; the one left is named github.com_acme_1.json\n')
    })
  })

  it('標準の名前の設定ファイルが別のボードを指していると、何も変更せずに止める', async () => {
    await explains('標準の名前（`github.com_acme_3.json`）のファイルが、別の番号のボードを指している場合のテストです。そのボードの設定が失われないよう、ファイルを変更せずに、`CommandExit` で止まることを確認します。')
    const directory = givenStepSync('プロジェクトの設定の置き場所がある', () => useProjectRoot())
    const file = givenStepSync('ボード 1 を指す github.com_acme_3.json がある', () => writeConfig(directory, 'github.com_acme_3.json', boardConfig([{ owner: 'acme', name: 'demo' }])))
    const before = givenStepSync('設定ファイルの内容を控えている', () => readFileSync(file, 'utf8'))
    const { io, out } = givenStepSync('出力を捕捉している', () => captured())
    const outcome = whenStepSync('ボード 3 の値を同期する', () => outcomeOf(() => syncProjectConfig(out, { ...board([workflowField()]), number: 3 }, { owner: 'acme', host: HOST })))
    thenStepSync('ファイルが指すボードを示して止め、ファイルの内容は変わらない', () => {
      expect(() => replay(outcome)).toThrow(CommandExit)
      expect(io.err.join('')).toBe('error: config file github.com_acme_3.json is for project #1 of acme on github.com, not project #3 of acme on github.com\n  rename or remove it, then run again\n')
      expect(readFileSync(file, 'utf8')).toBe(before)
    })
  })
})

describe('reportConfigMove', () => {
  it('移動元が存在しない場合は何も表示せず、dry-run の場合は予定の行を表示する', async () => {
    await explains('設定ファイルの移動を報告する関数（`reportConfigMove`）のテストです。移動元が存在しない場合は何も表示せず、`dry-run` の場合は移動の予定と、新しい名前に関する警告を表示することを確認します。')
    const none = givenStepSync('移動元が無い場合の出力を捕捉している', () => captured())
    const planned = givenStepSync('dry-run の場合の出力を捕捉している', () => captured(true))
    whenStepSync('移動元が無い設定の移動を報告する', () => {
      reportConfigMove(none.out, { configPath: '/p/new.json', movedFrom: undefined }, false)
    })
    whenStepSync('移動元がある設定の移動を dry-run で報告する', () => {
      reportConfigMove(planned.out, { configPath: '/p/new.json', movedFrom: '/p/old.json' }, true)
    })
    thenStepSync('移動元が無い場合は何も表示せず、dry-run の場合は移動の予定と新しい名前の警告を表示する', () => {
      expect([none.io.err.join(''), planned.io.err.join('')]).toEqual([
        '',
        'dry-run: would move config file /p/old.json to /p/new.json\nwarning: the project config is now named new\n  use this name for the project input and the PECOT_REVIEW_PROJECT variable\n',
      ])
    })
  })
})

describe('syncProjectConfig', () => {
  it('設定ファイルが存在しない場合は、読んだボードの値から作成してアクティブにする', async () => {
    await explains('プロジェクトの設定ファイルを同期する関数（`syncProjectConfig`）のテストです。設定ファイルが存在しない場合に、読んだボードのフィールド・選択肢から新規に作成し、リポジトリは空のまま、アクティブなプロジェクトに設定することを確認します。')
    const directory = givenStepSync('プロジェクトの設定の置き場所がある', () => useProjectRoot())
    const { io, out } = givenStepSync('出力を捕捉している', () => captured())
    const result = whenStepSync('設定ファイルが無い状態でボードの値を同期する', () => syncProjectConfig(out, board([{ id: 'PVTF_title', name: 'Title' }, workflowField([...WORKFLOW_NAMES, 'Blocked']), statusField]), { owner: 'acme', host: HOST }))
    const configPath = path.join(directory, 'github.com_acme_1.json')
    const created = whenStepSync('作成された設定ファイルを読む', () => parseJson(readFileSync(configPath, 'utf8')))
    const active = whenStepSync('アクティブなプロジェクトの記録を読む', () => readFileSync(path.join(directory, '.active'), 'utf8'))
    thenStepSync('ボードの値から設定ファイルを作成し、リポジトリは空のままアクティブにして、作成とアクティブ化の行を表示する', () => {
      expect(result).toEqual({ configPath, change: 'create', activeProject: 'github.com_acme_1', movedFrom: undefined })
      expect(created).toEqual({
        host: HOST,
        owner: 'acme',
        project: {
          number: 1,
          id: 'PVT_1',
          fields: {
            workflow: { id: 'PVTSSF_workflow', options: { backlog: 'o2', pending: 'o1', blocked: 'o7', ready: 'o3', active: 'o4', in_review: 'o5', archived: 'o6' } },
            status: { id: 'PVTSSF_status', options: { todo: 'o1' } },
          },
        },
        repositories: [],
      })
      expect(active).toBe('github.com_acme_1.json\n')
      expect(io.err.join('')).toBe(`created: config file ${configPath}\nset: active project to github.com_acme_1\n`)
    })
  })

  it('設定ファイルが既にある場合は、登録されたリポジトリと集約リポジトリをそのまま引き継ぐ', async () => {
    await explains('設定ファイルが既に存在する場合のテストです。既存のリポジトリの順序と値と集約リポジトリがそのまま引き継がれることを確認します。')
    const directory = givenStepSync('プロジェクトの設定の置き場所がある', () => useProjectRoot())
    const repositories = givenStepSync('順序と値を持つ 2 つのリポジトリがある', () => [{ owner: 'acme', name: 'kept', develop_branch: 'develop' }, { owner: 'acme', name: 'other' }])
    const configPath = givenStepSync('集約リポジトリを持つ既存の設定ファイルがある', () => writeConfig(directory, 'github.com_acme_1.json', { ...boardConfig(repositories), aggregation_repo: 'acme/roadmap' }))
    const { io, out } = givenStepSync('出力を捕捉している', () => captured())
    const result = whenStepSync('ボードの値を同期する', () => syncProjectConfig(out, board([workflowField()]), { owner: 'acme', host: HOST }))
    const saved = whenStepSync('更新された設定ファイルを読む', () => parseJson(readFileSync(configPath, 'utf8')))
    thenStepSync('既存のリポジトリと集約リポジトリを引き継いで更新の行を表示する', () => {
      expect({ result, saved }).toEqual({
        result: { configPath, change: 'update', activeProject: 'github.com_acme_1', movedFrom: undefined },
        saved: {
          host: HOST,
          owner: 'acme',
          project: {
            number: 1,
            id: 'PVT_1',
            fields: { workflow: { id: 'PVTSSF_workflow', options: { backlog: 'o2', pending: 'o1', ready: 'o3', active: 'o4', in_review: 'o5', archived: 'o6' } } },
          },
          repositories,
          aggregation_repo: 'acme/roadmap',
        },
      })
      expect(io.err.join('')).toBe(`updated: config file ${configPath}\nset: active project to github.com_acme_1\n`)
    })
  })

  it('旧い名前の設定ファイルを新しい名前へ移動し、旧いファイルを削除する', async () => {
    await explains('旧い名前の設定ファイルが存在する場合のテストです。内容を新しい名前のファイルへ移して旧いファイルを削除し、移動と警告のメッセージを表示することを確認します。')
    const directory = givenStepSync('プロジェクトの設定の置き場所がある', () => useProjectRoot())
    const old = givenStepSync('旧い名前の設定ファイルがある', () => writeConfig(directory, 'old.json', boardConfig([{ owner: 'acme', name: 'demo', release_branch: 'main' }])))
    const { io, out } = givenStepSync('出力を捕捉している', () => captured())
    const result = whenStepSync('旧い名前の設定ファイルがある状態でボードの値を同期する', () => syncProjectConfig(out, board([workflowField()]), { owner: 'acme', host: HOST }))
    const configPath = path.join(directory, 'github.com_acme_1.json')
    const saved = whenStepSync('新しい名前の設定ファイルを読む', () => parseJson(readFileSync(configPath, 'utf8')))
    const isOldExisting = whenStepSync('旧い名前のファイルが残っているか調べる', () => existsSync(old))
    thenStepSync('内容を新しい名前のファイルへ移して旧いファイルを削除し、移動と警告の行を表示する', () => {
      expect({ result, oldExists: isOldExisting, saved }).toMatchObject({
        result: { configPath, change: 'update', activeProject: 'github.com_acme_1', movedFrom: old },
        oldExists: false,
        saved: { repositories: [{ owner: 'acme', name: 'demo', release_branch: 'main' }] },
      })
      expect(io.err.join('')).toBe([
        `moved: config file ${old} to ${configPath}`,
        'warning: the project config is now named github.com_acme_1',
        '  use this name for the project input and the PECOT_REVIEW_PROJECT variable',
        `updated: config file ${configPath}`,
        'set: active project to github.com_acme_1',
        '',
      ].join('\n'))
    })
  })

  it('dry-run の場合は、設定ファイルを書かず、予定の行を表示する', async () => {
    await explains('`dry-run` を指定した場合のテストです。設定ファイルを書き込まず、作成とアクティブ化の予定を表示することを確認します。')
    const directory = givenStepSync('プロジェクトの設定の置き場所がある', () => useProjectRoot())
    const { io, out } = givenStepSync('dry-run の出力を捕捉している', () => captured(true))
    const result = whenStepSync('dry-run でボードの値を同期する', () => syncProjectConfig(out, board([workflowField()]), { owner: 'acme', host: HOST, isDryRun: true }))
    const configPath = path.join(directory, 'github.com_acme_1.json')
    const isWritten = whenStepSync('設定ファイルが書かれたか調べる', () => existsSync(configPath))
    thenStepSync('設定ファイルを書かず、作成とアクティブ化の予定の行を表示する', () => {
      expect({ result, written: isWritten }).toEqual({ result: { configPath, change: 'create', activeProject: 'github.com_acme_1', movedFrom: undefined }, written: false })
      expect(io.err.join('')).toBe(`dry-run: would create config file ${configPath}\ndry-run: would set active project to github.com_acme_1\n`)
    })
  })

  describe('内容が同じとき', () => {
    it.for([
      { name: 'アクティブなプロジェクトを変更しない', extra: {}, expected: { second: { configPath: 'github.com_acme_1.json', change: 'unchanged', activeProject: undefined, movedFrom: undefined }, err: '', isActivated: false } },
      { name: 'activateIfUnchanged を指定するとアクティブにする', extra: { activateIfUnchanged: true }, expected: { second: { configPath: 'github.com_acme_1.json', change: 'unchanged', activeProject: 'github.com_acme_1', movedFrom: undefined }, err: 'set: active project to github.com_acme_1\n', isActivated: true } },
      { name: 'dry-run の場合はアクティブにする予定を表示する', extra: { activateIfUnchanged: true, isDryRun: true }, expected: { second: { configPath: 'github.com_acme_1.json', change: 'unchanged', activeProject: 'github.com_acme_1', movedFrom: undefined }, err: 'dry-run: would leave config file <dir>/github.com_acme_1.json unchanged\ndry-run: would set active project to github.com_acme_1\n', isActivated: false } },
    ])('設定の内容が変わらない場合は、設定ファイルを書き込まず、$name', async ({ name, extra, expected }) => {
      await explains(`ボードの内容が前回と同じ場合の同期のテストです。設定ファイルを書き込まず、${name}ことを確認します。`)
      const input = givenStepSync(`同期の指定 ${name} がある`, () => extra)
      const second = whenStepSync('同じボードを 2 回同期する', () => syncTwice(input))
      thenStepSync('2 回目は設定ファイルを変えず、アクティブなプロジェクトと表示を指定に応じて決める', () => {
        expect(second).toEqual(expected)
      })
    })
  })

  describe('止まるとき', () => {
    it.for([
      {
        name: 'ワークフローのフィールドが存在しない',
        fields: [statusField],
        message: 'error: project "board" has no pecot-status field\n  required field: pecot-status (Backlog/Pending/Ready/Active/In Review/Archived)\n  call project_check with owner: "acme", project: 1 and apply the changes it asks for with the project-fields operation of github-ops, then project_activate with project: "1", owner: "acme", host: "github.com" to read the board into the project config\n',
      },
      {
        name: 'ワークフローのフィールドで必須の選択肢が不足している',
        fields: [workflowField(['Backlog', 'Ready'])],
        message: 'error: pecot-status field is missing options: Pending, Active, In Review, Archived\n  required options: Backlog / Pending / Ready / Active / In Review / Archived\n  call project_check with owner: "acme", project: 1 and apply the changes it asks for with the project-fields operation of github-ops, then project_activate with project: "1", owner: "acme", host: "github.com" to read the board into the project config\n',
      },
    ])('$name 場合は、エラーの行を表示して止め、設定ファイルを書かない', async ({ name, fields, message }) => {
      await explains(`設定ファイルを同期できない場合のテストです。${name}場合は、エラーの行を表示して、例外（\`CommandExit\`）で止まり、設定ファイルを書かないことを確認します。`)
      const directory = givenStepSync('プロジェクトの設定の置き場所がある', () => useProjectRoot())
      const { io, out } = givenStepSync('出力を捕捉している', () => captured())
      const outcome = whenStepSync(`${name}ボードの値を同期する`, () => outcomeOf(() => syncProjectConfig(out, board(fields), { owner: 'acme', host: HOST })))
      const isWritten = whenStepSync('設定ファイルが書かれたか調べる', () => existsSync(path.join(directory, 'github.com_acme_1.json')))
      thenStepSync('エラーの行を表示して例外で止め、設定ファイルを書かない', () => {
        expect(() => replay(outcome)).toThrow(CommandExit)
        expect({ err: io.err.join(''), written: isWritten }).toEqual({ err: message, written: false })
      })
    })
  })
})
