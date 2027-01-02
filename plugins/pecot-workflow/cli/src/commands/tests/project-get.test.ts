/**
@module-tag component-integration
*/
// project_get が返す設定の文と、対象のリポジトリ・ボードを決定できないときの文
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { registerToolHints } from '@pecot/workflow-core/commands-shared/command-hint.js'

import { useIsolatedEnvironment } from '../../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { installFakeExecutable, prependToPath } from '../../../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import { makeTemporaryDirectory } from '../../../../../../libs/workflow-core/tests/_helpers/temporary.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { setUpProject } from '../../../tests/_helpers/interface-case.js'
import { runToolInProcess } from '../../../tests/_helpers/run-tool.js'
import type { ToolRunResult } from '../../../tests/_helpers/run-tool.js'
import { givenStepSync, thenStepSync, whenStep } from '../../../tests/_helpers/step.js'
import { tool as activateTool } from '../project-activate.js'
import { tool } from '../project-get.js'

testFeature('PW-MCP-PROJECT_GET')

registerToolHints([tool, activateTool])
useIsolatedEnvironment()

type Fields = Readonly<Record<string, unknown>>

const PROJECTS = '.pecot/config/projects'
const DEMO = { owner: 'acme', name: 'demo', develop_branch: 'main' }

// url を省略すると、remote の無い git にする
function useRemote(url?: string): void {
  const bin = makeTemporaryDirectory('pecot-bin-')
  const remote = url === undefined ? '"remote") ;;' : `"remote") echo origin ;;\n  "remote get-url origin") echo ${url} ;;`
  installFakeExecutable(bin, 'git', `case "$*" in\n  "rev-parse --is-inside-work-tree") echo true ;;\n  ${remote}\n  *) exit 1 ;;\nesac\n`)
  prependToPath(bin)
}

function configText(number: number, settings: Fields): string {
  return JSON.stringify({ host: 'github.com', owner: 'acme', project: { number, id: `PVT_${String(number)}`, fields: { workflow: { id: 'PVTSSF_workflow', options: {} } } }, ...settings })
}

// configs の順に、ボード #1 から番号を付ける。.active は無い
function useBoards(...configs: readonly Fields[]): (number: number) => string {
  const files = Object.fromEntries(configs.map((settings, index) => [`${PROJECTS}/github.com_acme_${String(index + 1)}.json`, configText(index + 1, settings)]))
  const { root } = setUpProject({ files: { [`${PROJECTS}/ghes.example.com_acme_board_acme.json`]: configText(9, { repositories: [] }), [`${PROJECTS}/.active`]: '', ...files } })
  return number => path.join(root, PROJECTS, number === 9 ? 'ghes.example.com_acme_board_acme.json' : `github.com_acme_${String(number)}.json`)
}

async function get(input: Fields = {}): Promise<ToolRunResult> {
  return await whenStep('project_get を呼ぶ', () => runToolInProcess([tool], 'project_get', input))
}

describe('project_get の結果の文', () => {
  it.each([
    {
      label: 'ブランチと Epic を作成するリポジトリを登録している',
      settings: { repositories: [{ ...DEMO, release_branch: 'release' }, { owner: 'acme', name: 'web', release_branch: 'main' }], aggregation_repo: 'acme/roadmap' },
      input: { repo: 'acme/demo' },
      expected: 'aggregation_repo: acme/roadmap\nrepositories:\n- acme/demo (develop: main, release: release)\n- acme/web (release: main)\n',
    },
    {
      label: 'ブランチの名前が空になっている',
      settings: { repositories: [{ owner: 'acme', name: 'demo', develop_branch: '', release_branch: '' }] },
      input: { repo: 'acme/demo' },
      expected: 'aggregation_repo: none\nrepositories:\n- acme/demo\n',
    },
    {
      label: 'リポジトリを登録せず、Epic を作成するリポジトリだけを登録している',
      settings: { aggregation_repo: 'acme/roadmap' },
      input: { repo: 'acme/roadmap' },
      expected: 'aggregation_repo: acme/roadmap\nrepositories:\n- none\n',
    },
  ])('$label 場合に、ボードと登録した設定を 1 行ずつ並べる', async ({ settings, input, expected }) => {
    await explains('`project_get` の結果の文のテストです。`repo` に指定したリポジトリのボードと、登録した設定、設定ファイルのパスを並べることを確認します。')
    const fileOf = givenStepSync('ボードの設定ファイルがある', () => useBoards(settings))
    const { code, stdout } = await get(input)
    thenStepSync('期待する文が返る', () => {
      expect({ code, stdout }).toEqual({ code: 0, stdout: `project: github.com_acme_1 (github.com, acme #1)\n${expected}config: ${fileOf(1)}\n` })
    })
  })
})

describe('project_get のボードを決定できないとき', () => {
  it('どのボードにも登録されていないと、登録する項目の形と、すべての設定ファイルのパスを返す', async () => {
    await explains('対象のリポジトリが未登録の場合のテストです。登録する項目の形と、すべての設定ファイルの絶対パスを返すことを確認します。')
    const fileOf = givenStepSync('acme/demo だけを登録した設定ファイルがある', () => {
      useRemote('https://github.com/acme/new.git')
      return useBoards({ repositories: [DEMO] })
    })
    const { code, stdout, stderr } = await get()
    thenStepSync('登録の案内を返して失敗する', () => {
      expect({ code, stdout }).toEqual({ code: 1, stdout: '' })
      expect(stderr).toBe(`error: acme/new is not in any project config\n  add an entry with "owner": "acme", "name": "new" and "develop_branch" to repositories of the config file of its board: ${fileOf(9)}, ${fileOf(1)}\n`)
    })
  })

  it('2 つのボードに登録され、どちらもアクティブでないと、アクティブにする候補の名前を返す', async () => {
    await explains('対象のリポジトリを 2 つのボードに登録している場合のテストです。`project_activate` の呼び出しと、候補の名前を返すことを確認します。')
    givenStepSync('acme/demo を登録した設定ファイルが 2 つある', () => {
      useRemote('https://github.com/acme/demo.git')
      return useBoards({ repositories: [DEMO] }, { repositories: [DEMO] })
    })
    const { code, stderr } = await get()
    thenStepSync('アクティブにする案内を返して失敗する', () => {
      expect({ code, stderr }).toEqual({ code: 1, stderr: 'error: acme/demo is in 2 project configs, and none of them is active\n  call project_activate with project: <NAME>\n  available: github.com_acme_1, github.com_acme_2\n' })
    })
  })

  it.each([
    { label: 'remote が無い', url: undefined, expected: 'error: repository is ambiguous: pass repo: <owner/repo>\n' },
    { label: 'remote の URL がディレクトリのパスになっている', url: '/srv/git/demo.git', expected: 'error: could not read the repository from the URL of the Git remote origin\n  pass repo: <owner/repo>\n' },
  ])('$label と、理由と repo の指定の案内を返す', async ({ url, expected }) => {
    await explains('対象のリポジトリを決定できない場合のテストです。決定できない理由と、`repo` を指定する案内を返すことを確認します。')
    givenStepSync('設定ファイルと git の remote がある', () => {
      useRemote(url)
      return useBoards({ repositories: [DEMO] })
    })
    const { code, stderr } = await get()
    thenStepSync('repo の指定の案内を返して失敗する', () => {
      expect({ code, stderr }).toEqual({ code: 1, stderr: expected })
    })
  })
})
