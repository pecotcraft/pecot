/**
@module-tag component
*/
// 層の規則と GitHub の I/O の規則が eslint.config.js から消えたら落とすテスト。
// 実在するファイルのパスで、中身だけ差し替えた文字列を lintText に渡す。
import path from 'node:path'

import { ESLint } from 'eslint'
import { beforeAll, describe, expect, it } from 'vitest'

import { explains } from '../../tests/_helpers/explains.js'
import { testFeature } from '../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep } from '../../tests/_helpers/step.js'

testFeature('LIVING_DOCS-COMMAND-LINT')

const projectDirectory = path.resolve(import.meta.dirname, '../..')
const infraFile = path.join(projectDirectory, 'src', 'infra', 'state-store.ts')
const commandFile = path.join(projectDirectory, 'src', 'commands', 'project-activate.ts')
const testFile = path.join(projectDirectory, 'tests', 'issue-coverage.test.ts')
const scriptFile = path.join(projectDirectory, 'bin', 'export-interface.ts')

// 型情報付きの ESLint は、最初の lintText がプロジェクト全体の読み込みで重い（単体で約 1.5 秒、並列の CI で数倍）。
// 重い処理は beforeAll の 1 回に寄せ、並列実行の負荷を見込んで時間切れを長くとる。
const WARM_UP_TIMEOUT_MS = 120_000
const eslint = new ESLint({ cwd: projectDirectory })

beforeAll(async () => {
  await eslint.lintText('export const warmUp = 1\n', { filePath: infraFile })
}, WARM_UP_TIMEOUT_MS)

async function ruleIds(code: string, filePath: string): Promise<readonly string[]> {
  const [result] = await eslint.lintText(code, { filePath })
  return (result?.messages ?? []).map(message => message.ruleId ?? 'parse-error')
}

describe('infra の依存方向', () => {
  it('infra から commands を import すると、import-x/no-restricted-paths の違反になる', async () => {
    await explains('eslint の層の規則のテストです。infra のファイルから commands のファイルを import したコードを渡した場合は、`import-x/no-restricted-paths` の違反が報告されることを確認します。')
    const code = givenStepSync('infra のファイルに、commands の registry を import するコードがある', () => 'import { TOOLS } from \'../commands/registry.js\'\n\nexport const used = TOOLS\n')
    const ids = await whenStep('コードを eslint にかける', async () => await ruleIds(code, infraFile))
    thenStepSync('違反に import-x/no-restricted-paths が含まれる', () => {
      expect(ids).toContain('import-x/no-restricted-paths')
    })
  })

  it('infra から lib の commands-shared を import すると、no-restricted-imports の違反になる', async () => {
    await explains('eslint の層の規則のテストです。infra のファイルから lib の `commands-shared` を import したコードを渡した場合は、`no-restricted-imports` の違反が報告されることを確認します。')
    const code = givenStepSync('infra のファイルに、lib の commands-shared を import するコードがある', () => 'import { createOutput } from \'@pecot/workflow-core/commands-shared/output.js\'\n\nexport const used = createOutput\n')
    const ids = await whenStep('コードを eslint にかける', async () => await ruleIds(code, infraFile))
    thenStepSync('違反に no-restricted-imports が含まれる', () => {
      expect(ids).toContain('no-restricted-imports')
    })
  })

  it('infra から node:fs を import しても、違反にならない', async () => {
    await explains('eslint の層の規則のテストです。infra のファイルから `node:fs` を import したコードを渡した場合は、`no-restricted-imports` の違反が報告されないことを確認します。')
    const code = givenStepSync('infra のファイルに、node:fs を import するコードがある', () => 'import { readFileSync } from \'node:fs\'\n\nexport const used = readFileSync\n')
    const ids = await whenStep('コードを eslint にかける', async () => await ruleIds(code, infraFile))
    thenStepSync('違反に no-restricted-imports が含まれない', () => {
      expect(ids).not.toContain('no-restricted-imports')
    })
  })
})

const GITHUB_IO_SOURCES = [
  { name: 'lib の infra/github の subpath', source: '@pecot/workflow-core/infra/github/client.js' },
  { name: 'lib の github-client の subpath', source: '@pecot/workflow-core/commands-shared/github-client.js' },
  { name: 'workflow-core の infra/github の相対パス', source: '../../../../libs/workflow-core/src/infra/github/client.js' },
  { name: 'GitHub のテストダブルの相対パス', source: '../../../../libs/workflow-core/tests/_helpers/fake-github/server.js' },
]

const LINTED_FILES = [
  { name: 'infra', filePath: infraFile },
  { name: 'commands', filePath: commandFile },
  { name: 'tests', filePath: testFile },
  { name: 'bin', filePath: scriptFile },
]

describe('GitHub の I/O の import', () => {
  describe.for(LINTED_FILES)('$name のファイル', ({ name, filePath }) => {
    it.for(GITHUB_IO_SOURCES)('$name を import すると、no-restricted-imports の違反になる', async ({ name: sourceName, source }) => {
      await explains(`cli から GitHub の I/O を import させない eslint の規則のテストです。${name} のファイルで ${sourceName} を import した場合に、\`no-restricted-imports\` の違反が報告されることを確認します。`)
      const code = givenStepSync(`${name} のファイルに、${sourceName} を import するコードがある`, () => `import * as used from '${source}'\n\nexport const value = used\n`)
      const ids = await whenStep('コードを eslint にかける', async () => await ruleIds(code, filePath))
      thenStepSync('違反に no-restricted-imports が含まれる', () => {
        expect(ids).toContain('no-restricted-imports')
      })
    })
  })

  it('lib の infra/github でない infra を import しても、no-restricted-imports の違反にならない', async () => {
    await explains('cli から GitHub の I/O を import させない eslint の規則のテストです。commands のファイルで lib の `infra/git.js` を import した場合は、`no-restricted-imports` の違反が報告されないことを確認します。')
    const code = givenStepSync('commands のファイルに、lib の infra/git を import するコードがある', () => 'import { runGit } from \'@pecot/workflow-core/infra/git.js\'\n\nexport const used = runGit\n')
    const ids = await whenStep('コードを eslint にかける', async () => await ruleIds(code, commandFile))
    thenStepSync('違反に no-restricted-imports が含まれない', () => {
      expect(ids).not.toContain('no-restricted-imports')
    })
  })
})
