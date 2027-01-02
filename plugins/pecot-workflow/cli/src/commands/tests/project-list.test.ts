/**
@module-tag component-integration
*/
// project_list が返す文と、設定ファイル・.active・remote を読み取れないときの理由
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { registerToolHints } from '@pecot/workflow-core/commands-shared/command-hint.js'

import { setEnvironment, useIsolatedEnvironment } from '../../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { installFakeExecutable, prependToPath } from '../../../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import { makeTemporaryDirectory, writeTree } from '../../../../../../libs/workflow-core/tests/_helpers/temporary.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { runToolInProcess } from '../../../tests/_helpers/run-tool.js'
import type { ToolRunResult } from '../../../tests/_helpers/run-tool.js'
import { givenStepSync, thenStepSync, whenStep } from '../../../tests/_helpers/step.js'
import { tool } from '../project-list.js'

testFeature('PW-MCP-PROJECT_LIST')

registerToolHints([tool])
useIsolatedEnvironment()

const PROJECTS = '.pecot/config/projects'
const DEMO_URL = 'https://github.com/acme/demo.git'

function configText(number: number, repository = 'demo'): string {
  const fields = { workflow: { id: 'FIELD', options: { ready: 'o1' } } }
  return `${JSON.stringify({ host: 'github.com', owner: 'acme', project: { number, id: `BOARD_${String(number)}`, fields }, repositories: [{ owner: 'acme', name: repository, develop_branch: 'main' }] })}\n`
}

// git は、origin が url を指すテストダブルにする。設定ファイルを置いたディレクトリを返す
function prepare(files: Readonly<Record<string, string>>, url = DEMO_URL): string {
  const root = makeTemporaryDirectory('pecot-project-')
  writeTree(root, files)
  setEnvironment({ CLAUDE_PROJECT_DIR: root })
  const bin = makeTemporaryDirectory('pecot-bin-')
  const script = `case "$*" in
  "rev-parse --is-inside-work-tree") echo true ;;
  "remote") echo origin ;;
  "remote get-url origin") echo ${url} ;;
  *) exit 1 ;;
esac
`
  installFakeExecutable(bin, 'git', script)
  prependToPath(bin)
  return root
}

async function list(input: Readonly<Record<string, unknown>> = {}): Promise<ToolRunResult> {
  return await whenStep('project_list を呼ぶ', () => runToolInProcess([tool], 'project_list', input))
}

describe('project_list の結果の文', () => {
  it('設定ファイルの名前の順に 1 行ずつ並べ、使用するボードを最後の行に示す', async () => {
    await explains('`project_list` の結果の文のテストです。設定ファイルの名前の順に並べ、アクティブな設定に印を付け、使用するボードを最後の行に示すことを確認します。')
    givenStepSync('2 つのボードの設定ファイルがある', () => prepare({
      [`${PROJECTS}/github.com_acme_2.json`]: configText(2, 'web'),
      [`${PROJECTS}/github.com_acme_1.json`]: configText(1),
      [`${PROJECTS}/.active`]: 'github.com_acme_2.json\n',
    }))
    const result = await list()
    thenStepSync('一覧と使用するボードの行が返る', () => {
      expect(result).toEqual({ code: 0, stdout: '=== Projects ===\n  github.com_acme_1\n  github.com_acme_2 [ACTIVE]\nBoard for acme/demo: github.com_acme_1\n', stderr: '' })
    })
  })

  it('設定ファイルが 1 つも無いと、none の行を返す', async () => {
    await explains('設定ファイルが無い場合のテストです。`none` の行だけを返し、終了コード 0 で終わることを確認します。')
    givenStepSync('設定ファイルが無い', () => prepare({}))
    const { code, stdout } = await list()
    thenStepSync('none の行が返る', () => {
      expect({ code, stdout }).toEqual({ code: 0, stdout: '=== Projects ===\n  none\n' })
    })
  })
})

describe('使用するボードを決定できない理由', () => {
  it('読み取れない設定ファイルが 2 つあると、2 つの誤りと、修正する設定ファイルのパスをすべて返す', async () => {
    await explains('設定ファイルを読み取れない場合のテストです。JSON の誤りと、ファイルとして開けない誤りの両方を返し、一覧も返すことを確認します。')
    const root = givenStepSync('JSON の誤りがある設定ファイルと、設定ファイルの名前のディレクトリがある', () => prepare({
      [`${PROJECTS}/github.com_acme_1.json`]: configText(1),
      [`${PROJECTS}/github.com_acme_2.json`]: '{',
      [`${PROJECTS}/github.com_acme_3.json/keep`]: '',
    }))
    const { code, stdout, stderr } = await list()
    const [second, third] = ['github.com_acme_2.json', 'github.com_acme_3.json'].map(name => path.join(root, PROJECTS, name))
    thenStepSync('誤りと一覧が返る', () => {
      expect({ code, stdout }).toEqual({ code: 0, stdout: '=== Projects ===\n  github.com_acme_1\n  github.com_acme_2\n  github.com_acme_3\n' })
      expect(stderr).toContain(`warning: invalid config file: ${String(second)}: `)
      expect(stderr).toContain(`warning: could not read config file: [Errno 21] Is a directory: '${String(third)}'\n`)
      expect(stderr).toContain(`warning: board is not decided: the repositories of github.com_acme_2, github.com_acme_3 cannot be read\n  fix the config file: ${String(second)}, ${String(third)}\n`)
    })
  })

  it('.active が projects/ の外の誤った設定ファイルを指すと、その誤りを理由として返す', async () => {
    await explains('アクティブな設定ファイルが `projects/` の外にある場合のテストです。設定ファイルの誤りを理由として返し、一覧も返すことを確認します。')
    const root = givenStepSync('.active が、JSON の誤りがある外の設定ファイルを指している', () => prepare({
      [`${PROJECTS}/github.com_acme_1.json`]: configText(1),
      [`${PROJECTS}/.active`]: '../outside.json\n',
      '.pecot/config/outside.json': '{',
    }))
    const { stdout, stderr } = await list()
    const outside = path.join(root, '.pecot/config/outside.json')
    thenStepSync('外の設定ファイルの誤りと一覧が返る', () => {
      expect(stdout).toBe('=== Projects ===\n  github.com_acme_1\n')
      expect(stderr).toContain(`warning: board is not decided: invalid config file: ${outside}: `)
      expect(stderr).toMatch(/\n {2}fix the config file\n$/u)
    })
  })

  it.each([
    { label: 'remote の URL からリポジトリを読み取れない', url: '/srv/demo', input: {}, expected: /^could not read the repository from the URL of the Git remote origin\n {2}pass repo: <owner\/repo>$/u },
    { label: 'どのボードにも登録されていない', url: DEMO_URL, input: { repo: 'acme/other' }, expected: /^acme\/other is not in any project config\n {2}add an entry with "owner": "acme", "name": "other" and "develop_branch" to repositories of the config file of its board: \/\S+github\.com_acme_1\.json, \/\S+github\.com_acme_2\.json$/u },
    { label: '2 つのボードに登録され、どちらもアクティブでない', url: DEMO_URL, input: {}, expected: /^acme\/demo is in 2 project configs, and none of them is active\n {2}call project_activate with project: <NAME>\n {2}available: github\.com_acme_1, github\.com_acme_2$/u },
  ])('$label と、理由と対処方法を返す', async ({ url, input, expected }) => {
    await explains('使用するボードを決定できない場合のテストです。理由と対処方法を 1 件の警告で返すことを確認します。')
    givenStepSync('同じリポジトリを登録した 2 つのボードの設定ファイルがある', () => prepare({ [`${PROJECTS}/github.com_acme_1.json`]: configText(1), [`${PROJECTS}/github.com_acme_2.json`]: configText(2) }, url))
    const { stderr } = await list(input)
    const reason = stderr.replace('warning: board is not decided: ', '').trimEnd()
    thenStepSync('理由と対処方法が返る', () => {
      expect(reason).toMatch(expected)
    })
  })
})
