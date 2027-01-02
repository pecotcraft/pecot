/**
@module-tag component
*/
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { attachOutput } from '../../../../../tools/living-docs/src/vitest/attach.js'
import { checkNodeRuntime, MINIMUM_NODE_VERSIONS, nodeRuntimeGuidance, suggestedNodeVersion } from '../node-runtime.js'
import { explains } from '../../tests/_helpers/explains.js'
import { testFeature } from '../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../tests/_helpers/step.js'

testFeature('PT-ALL-RUNTIME_ENVIRONMENT')

function readRelative(relativePath: string): string {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- import.meta.url 相対で組んだパス
  return readFileSync(new URL(relativePath, import.meta.url), 'utf8')
}

// 表から engines.node の範囲指定を組み立てる（最後の major だけ >=、他は ^）。
function expectedEngines(): string {
  const minimums = Object.values(MINIMUM_NODE_VERSIONS)
  return minimums
    .map((minimum, index) => (index === minimums.length - 1 ? `>=${minimum}` : `^${minimum}`))
    .join(' || ')
}

describe('checkNodeRuntime', () => {
  it.each(['24.24.0', '24.24.1', '24.25.0', '26.15.1', '26.16.0', '27.0.0', 'v24.24.0', '26.15.2-rc.1', '27.0.0-rc.1'])(
    'Node.js の版 %s では、起動を許可する',
    async (versionRow) => {
      await explains('実行する Node.js の版を確認する `checkNodeRuntime` のテストです。`24.24.0` 以上の `24.x` など、修正を含む版を渡した場合は、`nodeRuntimeGuidance` も含めて `undefined` を返すことを確認します。')
      const version = givenStepSync('修正を含む Node.js の版がある', () => versionRow)
      const [check, guidance] = whenStepSync('版を確認する', () => [
        checkNodeRuntime(version),
        nodeRuntimeGuidance(version),
      ])
      thenStepSync('起動の確認と案内のどちらも undefined を返す', () => {
        expect(check).toBeUndefined()
        expect(guidance).toBeUndefined()
      })
    },
  )

  it.each([
    '23.11.0',
    '24.20.0',
    '24.23.0',
    '25.9.0',
    '26.11.1',
    '26.15.0',
    '26.0.0',
    '26.15.1-rc.1',
    '24.24.0-nightly20261207abcdef',
    'unknown',
  ])(
    'Node.js の版 %s では、起動を止める',
    async (versionRow) => {
      await explains('実行する Node.js の版を確認する `checkNodeRuntime` のテストです。修正を含まない版、プレリリース版、解釈できない `unknown` を渡した場合に、メッセージに版、必要な版の範囲、`nvm install` の案内が含まれることを確認します。')
      const version = givenStepSync('修正を含まない、プレリリースの、または解釈できない Node.js の版がある', () => versionRow)
      const message = whenStepSync('版を確認する', () => checkNodeRuntime(version))
      thenStepSync('メッセージに版、必要な版の範囲、nvm install の案内を含む', () => {
        expect(message).toContain(`Node.js ${version} does not include fixes for known vulnerabilities`)
        expect(message).toContain('24.x: 24.24.0 or later, 26.x: 26.15.1 or later')
        expect(message).toContain(`nvm install ${suggestedNodeVersion()}`)
      })
    },
  )

  it.each(['23.11.0', '24.20.0', '25.9.0', '26.15.0', 'unknown'])(
    'Node.js の版 %s の案内は字下げがなく、checkNodeRuntime の結果は続きの行に空白 2 つを付ける',
    async (versionRow) => {
      await explains('実行する Node.js の版を確認する `checkNodeRuntime` のテストです。`nodeRuntimeGuidance` の案内の各行が空白で始まらず、`checkNodeRuntime` の結果が、案内の改行の後に空白 2 つを加えたものと一致することを確認します。')
      const version = givenStepSync('起動を止める Node.js の版がある', () => versionRow)
      const [guidance, check] = whenStepSync('案内と確認の結果を求める', () => [
        nodeRuntimeGuidance(version) ?? '',
        checkNodeRuntime(version),
      ])
      thenStepSync('案内の各行は字下げがなく、確認の結果は続きの行に空白 2 つを付けた案内になる', () => {
        expect(guidance).not.toBe('')
        for (const line of guidance.split('\n')) expect(line).not.toMatch(/^\s/)
        expect(check).toBe(guidance.replaceAll('\n', '\n  '))
      })
    },
  )

  it('Node.js 24.20.0 の案内は 3 行で、launcher と hook が書く形のまま変わらない', async () => {
    await explains('実行する Node.js の版を確認する `checkNodeRuntime` のテストです。版 `24.20.0` を渡した場合に、メッセージが、起動しない旨、必要な版、対処の方法の 3 行からなる決まった文字列と一致することを確認します。')
    const version = givenStepSync('修正を含まない Node.js の版 24.20.0 がある', () => '24.20.0')
    const message = whenStepSync('版を確認する', () => checkNodeRuntime(version))
    thenStepSync('起動しない旨、必要な版、対処の方法の 3 行のメッセージを返す', () => {
      expect(message).toBe(
        [
          'Node.js 24.20.0 does not include fixes for known vulnerabilities; not starting',
          '  required: 24.x: 24.24.0 or later, 26.x: 26.15.1 or later',
          '  (fix: update Node.js and run again; with nvm: nvm install 24.24.0)',
        ].join('\n'),
      )
    })
  })

  it('案内用の版は、表の最小の major の最低版で、その版は許可される', async () => {
    await explains('実行する Node.js の版を確認する `checkNodeRuntime` のテストです。`suggestedNodeVersion` が返す `24.24.0` を `checkNodeRuntime` へ渡した場合は、起動が許可されることを確認します。')
    const suggested = givenStepSync('案内用の Node.js の版を求める関数がある', () => suggestedNodeVersion)
    const version = whenStepSync('案内用の版を求める', () => suggested())
    const check = whenStepSync('案内用の版を確認する', () => checkNodeRuntime(version))
    thenStepSync('案内用の版は 24.24.0 で、起動を許可する', () => {
      expect(version).toBe('24.24.0')
      expect(check).toBeUndefined()
    })
  })
})

describe('最低版の記述の整合', () => {
  it.each(['../../package.json', '../../../package.json'])(
    '%s の engines.node は、最低版の表と同じ境界を宣言する',
    async (manifestRelativePath) => {
      await explains('Node.js の最低版を記載した複数の箇所が、一致していることのテストです。2 つの `package.json` の `engines.node` が、`MINIMUM_NODE_VERSIONS` の表から組み立てた範囲指定と一致することを確認します。')
      const relativePath = givenStepSync('package.json の相対パスがある', () => manifestRelativePath)
      const manifest: unknown = whenStepSync('package.json を読む', (): unknown => JSON.parse(readRelative(relativePath)))
      thenStepSync('engines.node が最低版の表から組み立てた範囲指定と一致する', () => {
        expect(manifest).toMatchObject({ engines: { node: expectedEngines() } })
      })
    },
  )

  it('pre-commit の hook の EXPECTED_ENGINES_NODE は、最低版の表と一致する', async () => {
    await explains('Node.js の最低版を記載した複数の箇所が、一致していることのテストです。`check-engines-node-drift.sh` の `EXPECTED_ENGINES_NODE` が、最低版の表から組み立てた範囲指定と一致することを確認します。')
    const hook = givenStepSync('pre-commit の hook のスクリプトがある', () =>
      readRelative('../../../../../.githooks/pre-commit/check-engines-node-drift.sh'))
    const match = whenStepSync('hook から EXPECTED_ENGINES_NODE を取り出す', () =>
      /^EXPECTED_ENGINES_NODE="([^"]*)"$/m.exec(hook))
    thenStepSync('最低版の表から組み立てた範囲指定と一致する', () => {
      expect(match?.[1]).toBe(expectedEngines())
    })
  })

  it('pecot-tools 配下で git が管理するすべての package.json の engines.node は、最低版の表と一致する', async () => {
    await explains('Node.js の最低版を記載した複数の箇所が、一致していることのテストです。`pecot-tools` 配下で git が追跡するすべての `package.json` の `engines.node` が、最低版の表から組み立てた範囲指定と一致することを確認します。')
    // pecot-tools は pre-commit フックの対象外のため、ここで確かめる。
    const root = givenStepSync('pecot-tools のルートのディレクトリがある', () =>
      fileURLToPath(new URL('../../../', import.meta.url)))
    // git のフック（pre-push）から実行されると GIT_DIR 等が設定され、cwd がリポジトリの
    // ルート扱いになって列挙の基準がずれる。GIT_* を外して cwd から解決させる。
    // interface-env: none
    const gitEnvironment = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')))
    const listed = whenStepSync('git が管理する package.json を列挙する', () =>
      execFileSync('git', ['ls-files', '--', '*package.json'], { cwd: root, encoding: 'utf8', env: gitEnvironment }))
    attachOutput('git ls-files -- *package.json', 0, listed, '')
    const files = listed
      .split('\n')
      .filter(file => file !== '' && !file.includes('node_modules/'))
    thenStepSync('ルートと cli の package.json を含む', () => {
      expect(files).toContain('package.json')
      expect(files).toContain('cli/package.json')
    })
    thenStepSync('すべての engines.node が最低版の表から組み立てた範囲指定と一致する', () => {
      for (const file of files) {
        // eslint-disable-next-line security/detect-non-literal-fs-filename -- git ls-files の出力を root 相対で組んだパス
        const manifest: unknown = JSON.parse(readFileSync(path.join(root, file), 'utf8'))
        expect({ file, manifest }).toMatchObject({ manifest: { engines: { node: expectedEngines() } } })
      }
    })
  })
})
