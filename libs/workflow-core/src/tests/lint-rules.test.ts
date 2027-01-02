/**
@module-tag component
*/
// 層の規則が eslint.config.js から消えたら落とすテスト。
// 規則: domain は infra・commands-shared を import しない。infra は commands-shared を import しない。domain は node:fs・node:child_process を import しない。
// 実在する domain のファイルのパスで、中身だけ差し替えた文字列を lintText に渡す。
import path from 'node:path'

import { ESLint } from 'eslint'
import { beforeAll, describe, expect, it } from 'vitest'
import { givenStep, thenStep, whenStep } from '../../tests/_helpers/step.js'
import { explains } from '../../tests/_helpers/explains.js'
import { testFeature } from '../../tests/_helpers/test-feature.js'

testFeature('LIVING_DOCS-COMMAND-LINT')

const projectDirectory = path.resolve(import.meta.dirname, '../..')
const domainFile = path.join(projectDirectory, 'src', 'domain', 'errors.ts')
const domainTestFile = path.join(projectDirectory, 'src', 'domain', 'tests', 'git-url.test.ts')
const infraFile = path.join(projectDirectory, 'src', 'infra', 'git.ts')

// 型情報付きの ESLint は、最初の lintText がプロジェクト全体の読み込みで重い（単体で約 1.5 秒）。
// CI では他のテストスイートと並列に動き、その数倍になる。重い処理は beforeAll の 1 回に寄せ、
// 並列実行の負荷を見込んで時間切れを長くとる。各テストは読み込み済みの状態で動く。
const WARM_UP_TIMEOUT_MS = 120_000
const eslint = new ESLint({ cwd: projectDirectory })

beforeAll(async () => {
  await eslint.lintText('export const warmUp = 1\n', { filePath: domainFile })
}, WARM_UP_TIMEOUT_MS)

async function ruleIds(code: string, filePath: string): Promise<readonly string[]> {
  const [result] = await eslint.lintText(code, { filePath })
  return (result?.messages ?? []).map(message => message.ruleId ?? 'parse-error')
}

describe('domain の依存方向', () => {
  it('domain から infra を import すると、import-x/no-restricted-paths の違反になる', async () => {
    await explains('ESLint の層の規則のテストです。`domain` のファイルから `infra` を import した場合に、`import-x/no-restricted-paths` の違反として検出されることを確認します。')
    const source = await givenStep('domain のファイルに infra の import を書いたコードがある', () => 'import { runGit } from \'../infra/git.js\'\n\nexport const used = runGit\n')
    const ids = await whenStep('そのコードを lint にかける', async () => await ruleIds(source, domainFile))
    await thenStep('違反を検出する', () => {
      expect(ids).toContain('import-x/no-restricted-paths')
    })
  })

  it('infra から commands-shared を import すると、import-x/no-restricted-paths の違反になる', async () => {
    await explains('ESLint の層の規則のテストです。`infra` のファイルから `commands-shared` を import した場合に、`import-x/no-restricted-paths` の違反として検出されることを確認します。')
    const source = await givenStep('infra のファイルに commands-shared の import を書いたコードがある', () => 'import { createOutput } from \'../commands-shared/output.js\'\n\nexport const used = createOutput\n')
    const ids = await whenStep('そのコードを lint にかける', async () => await ruleIds(source, infraFile))
    await thenStep('違反を検出する', () => {
      expect(ids).toContain('import-x/no-restricted-paths')
    })
  })

  it('自分の package 名で import すると、no-restricted-imports の違反になる', async () => {
    await explains('ESLint の層の規則のテストです。自分の package 名（`@pecot/workflow-core`）で import した場合に、`no-restricted-imports` の違反として検出されることを確認します。')
    const source = await givenStep('infra のファイルに自分の package 名の import を書いたコードがある', () => 'import { runGit } from \'@pecot/workflow-core/infra/git.js\'\n\nexport const used = runGit\n')
    const ids = await whenStep('そのコードを lint にかける', async () => await ruleIds(source, infraFile))
    await thenStep('違反を検出する', () => {
      expect(ids).toContain('no-restricted-imports')
    })
  })

  it('infra から domain を import しても、違反にならない', async () => {
    await explains('ESLint の層の規則のテストです。`infra` のファイルから `domain` を import した場合に、`import-x/no-restricted-paths` の違反として検出されないことを確認します。')
    const source = await givenStep('infra のファイルに domain の import を書いたコードがある', () => 'import { PecotError } from \'../domain/errors.js\'\n\nexport const used = PecotError\n')
    const ids = await whenStep('そのコードを lint にかける', async () => await ruleIds(source, infraFile))
    await thenStep('違反を検出しない', () => {
      expect(ids).not.toContain('import-x/no-restricted-paths')
    })
  })

  it('domain から node:fs を import すると、no-restricted-imports の違反になる', async () => {
    await explains('ESLint の層の規則のテストです。`domain` のファイルから `node:fs` を import した場合に、`no-restricted-imports` の違反として検出されることを確認します。')
    const source = await givenStep('domain のファイルに node:fs の import を書いたコードがある', () => 'import { readFileSync } from \'node:fs\'\n\nexport const used = readFileSync\n')
    const ids = await whenStep('そのコードを lint にかける', async () => await ruleIds(source, domainFile))
    await thenStep('違反を検出する', () => {
      expect(ids).toContain('no-restricted-imports')
    })
  })

  it('domain から node:fs/promises と fs を import しても、no-restricted-imports の違反になる', async () => {
    await explains('ESLint の層の規則のテストです。`domain` のファイルから `node:fs/promises` と `fs` を import した場合も、どちらも `no-restricted-imports` の違反として検出されることを確認します。')
    const sources = await givenStep('domain のファイルに node:fs/promises と fs の import を書いたコードがそれぞれある', () => [
      'import { readFile } from \'node:fs/promises\'\n\nexport const used = readFile\n',
      'import { readFileSync } from \'fs\'\n\nexport const used = readFileSync\n',
    ])
    const idsList = await whenStep('それぞれのコードを lint にかける', async () => [await ruleIds(sources[0] ?? '', domainFile), await ruleIds(sources[1] ?? '', domainFile)])
    await thenStep('どちらも違反を検出する', () => {
      expect(idsList[0]).toContain('no-restricted-imports')
      expect(idsList[1]).toContain('no-restricted-imports')
    })
  })

  it.each(['node:os', 'node:net', 'node:http', 'node:https', 'node:process'])('domain から %s を import すると、no-restricted-imports の違反になる', async (name) => {
    await explains(`ESLint の層の規則のテストです。\`domain\` のファイルから \`${name}\` を import した場合に、\`no-restricted-imports\` の違反として検出されることを確認します。`)
    const source = await givenStep(`domain のファイルに ${name} の import を書いたコードがある`, () => `import * as used from '${name}'\n\nexport const value = used\n`)
    const ids = await whenStep('そのコードを lint にかける', async () => await ruleIds(source, domainFile))
    await thenStep('違反を検出する', () => {
      expect(ids).toContain('no-restricted-imports')
    })
  })

  it('domain でグローバルの fetch と process を参照すると、no-restricted-globals の違反になる', async () => {
    await explains('ESLint の層の規則のテストです。`domain` のファイルでグローバルの `fetch` と `process` を参照した場合に、`no-restricted-globals` の違反が 2 件検出されることを確認します。')
    const source = await givenStep('domain のファイルにグローバルの fetch と process の参照を書いたコードがある', () => 'export const call = fetch\nexport const environment = process.env\n')
    const ids = await whenStep('そのコードを lint にかける', async () => await ruleIds(source, domainFile))
    await thenStep('違反を 2 件検出する', () => {
      expect(ids.filter(id => id === 'no-restricted-globals')).toHaveLength(2)
    })
  })

  it('domain で globalThis.fetch を参照すると、no-restricted-properties の違反になる', async () => {
    await explains('ESLint の層の規則のテストです。`domain` のファイルで `globalThis.fetch` を参照した場合に、`no-restricted-properties` の違反として検出されることを確認します。')
    const source = await givenStep('domain のファイルに globalThis.fetch の参照を書いたコードがある', () => 'export const call = globalThis.fetch\n')
    const ids = await whenStep('そのコードを lint にかける', async () => await ruleIds(source, domainFile))
    await thenStep('違反を検出する', () => {
      expect(ids).toContain('no-restricted-properties')
    })
  })

  it('infra でグローバルの fetch と process を参照しても、違反にならない', async () => {
    await explains('ESLint の層の規則のテストです。`infra` のファイルでグローバルの `fetch` と `process` を参照した場合に、`no-restricted-globals` の違反として検出されないことを確認します。')
    const source = await givenStep('infra のファイルにグローバルの fetch と process の参照を書いたコードがある', () => 'export const call = fetch\nexport const environment = process.env\n')
    const ids = await whenStep('そのコードを lint にかける', async () => await ruleIds(source, infraFile))
    await thenStep('違反を検出しない', () => {
      expect(ids).not.toContain('no-restricted-globals')
    })
  })

  it('domain から node:child_process を import すると、no-restricted-imports の違反になる', async () => {
    await explains('ESLint の層の規則のテストです。`domain` のファイルから `node:child_process` を import した場合に、`no-restricted-imports` の違反として検出されることを確認します。')
    const source = await givenStep('domain のファイルに node:child_process の import を書いたコードがある', () => 'import { spawnSync } from \'node:child_process\'\n\nexport const used = spawnSync\n')
    const ids = await whenStep('そのコードを lint にかける', async () => await ruleIds(source, domainFile))
    await thenStep('違反を検出する', () => {
      expect(ids).toContain('no-restricted-imports')
    })
  })

  it('domain から node:path を import しても、違反にならない', async () => {
    await explains('ESLint の層の規則のテストです。`domain` のファイルから `node:path` を import した場合に、`no-restricted-imports` の違反として検出されないことを確認します。')
    const source = await givenStep('domain のファイルに node:path の import を書いたコードがある', () => 'import path from \'node:path\'\n\nexport const used = path.sep\n')
    const ids = await whenStep('そのコードを lint にかける', async () => await ruleIds(source, domainFile))
    await thenStep('違反を検出しない', () => {
      expect(ids).not.toContain('no-restricted-imports')
    })
  })

  it('infra から node:fs を import しても、違反にならない', async () => {
    await explains('ESLint の層の規則のテストです。`infra` のファイルから `node:fs` を import した場合に、`no-restricted-imports` の違反として検出されないことを確認します。')
    const source = await givenStep('infra のファイルに node:fs の import を書いたコードがある', () => 'import { readFileSync } from \'node:fs\'\n\nexport const used = readFileSync\n')
    const ids = await whenStep('そのコードを lint にかける', async () => await ruleIds(source, infraFile))
    await thenStep('違反を検出しない', () => {
      expect(ids).not.toContain('no-restricted-imports')
    })
  })

  it('domain のテストから node:fs を import しても、違反にならない', async () => {
    await explains('ESLint の層の規則のテストです。`domain` のテストファイルから `node:fs` を import した場合に、`no-restricted-imports` の違反として検出されないことを確認します。')
    const source = await givenStep('domain のテストのファイルに node:fs の import を書いたコードがある', () => 'import { readFileSync } from \'node:fs\'\n\nexport const used = readFileSync\n')
    const ids = await whenStep('そのコードを lint にかける', async () => await ruleIds(source, domainTestFile))
    await thenStep('違反を検出しない', () => {
      expect(ids).not.toContain('no-restricted-imports')
    })
  })
})
