/**
@module-tag component
*/
// hooks 配下のファイルを読むテストは、test-hooks だけが実行する（vitest の project hooks）。
// test の入力に hooks/ を含めないため、cli 側のテストからは hooks/ を読まない。
import { existsSync, globSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'
import { compareStrings, readBaseline } from '../parity/baseline.js'
import { pluginRoot } from './_helpers/paths.js'
import { codeLines } from './_helpers/script-references.js'

testFeature('LIVING_DOCS-COMMAND-TEST_RUN')

// テストが名指しできない src スクリプトは、別のスクリプトから呼ばれて動く。
// キーは hooks.scripts の相対パス、値はそれを呼ぶスクリプト。呼ぶ側もテストが名指しするか、この表の別の行にある。
const INDIRECT_SCRIPTS: Readonly<Record<string, readonly string[]>> = {
  'hooks/src/core/pecot-dir-init-detect.sh': ['hooks/pre-tool-use-skill.sh', 'hooks/user-prompt-submit.sh'],
  'hooks/src/core/skill-name.sh': ['hooks/src/core/pecot-dir-init-detect.sh'],
}

// hooks のスクリプトを起動せず、ファイルの中身を読むだけのテスト。名指しの走査から外す。
const NON_LAUNCHING_TESTS: ReadonlySet<string> = new Set([
  'ci-scope-consistency.test.ts',
  'english-only.test.ts',
  'entry-point-library-references.test.ts',
  'hooks-config-parity.test.ts',
  'hooks-config-sample-sync.test.ts',
  'src/agent-definitions.test.ts',
  'src/entry-point-linter.test.ts',
  'src/hooks-definitions.test.ts',
  'src/mcp-definitions.test.ts',
  'src/pecot-state-write-convention.test.ts',
  'project-root-convention.test.ts',
  'regex-posix-convention.test.ts',
  'skill-name-prefix-convention.test.ts',
])

// 引用符の種類によらず、コードの行にあるスクリプト名を拾う。bash -c の文字列に埋めた名前も含む。
// "$1/x.sh" のような変数つきの名前は、変数を除いた "/x.sh" から読む。
const SHELL_NAME = /(?:(?<![\w./$-])|(?<=\$\{?\w+\}?))\/?(?<name>[\w./-]*[\w-]\.sh)(?![\w-])/gu
const COMMENT_LINE = /^\s*(?:\/\/|\*|\/\*)/u
const TITLE_LINE = /^\s*(?:describe|it)(?:\.for)?\(/u

function scriptsNamedByTests(candidates: readonly string[]): Set<string> {
  const files = globSync('**/*.test.ts', { cwd: import.meta.dirname })
    .filter(relative => !relative.startsWith('_helpers/') && relative !== 'baseline-scripts.test.ts' && !NON_LAUNCHING_TESTS.has(relative))
  const named = new Set<string>()
  for (const relative of files) {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- tests/hooks 配下の固定の相対パス
    const lines = readFileSync(path.join(import.meta.dirname, relative), 'utf8').split('\n')
    const codeOnly = lines.filter(item => !COMMENT_LINE.test(item) && !TITLE_LINE.test(item))
    for (const line of codeOnly) {
      const code = line.replace(/\s\/\/.*$/u, '')
      for (const match of code.matchAll(SHELL_NAME)) {
        const literal = match.groups?.['name'] ?? ''
        let matched = candidates.filter(script => (literal.includes('/')
          ? script === `hooks/${literal}` || script.endsWith(`/${literal}`)
          : path.basename(script) === literal))
        // 同じ名前が複数あるときは、同じ行に親ディレクトリ名があるものだけを採る。
        if (matched.length > 1) matched = matched.filter(script => code.split(NOT_NAME_CHAR).includes(path.basename(path.dirname(script))))
        for (const script of matched) named.add(script)
      }
    }
  }
  return named
}

// 名前の一部にならない文字。親ディレクトリ名を単語として探すのに使う。
const NOT_NAME_CHAR = /[^\w-]+/u
const SHELL_TOKEN = /[\w.-]*[\w-]\.sh(?![\w-])/gu

function isNamedBy(referrer: string, script: string): boolean {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- plugin ルート配下の固定の相対パス
  const lines = codeLines(readFileSync(path.join(pluginRoot, referrer), 'utf8'))
  return lines.some(line => line.match(SHELL_TOKEN)?.includes(path.basename(script)) === true)
}

describe('baseline.json の hooks.scripts', () => {
  it('列挙したスクリプトがすべて実在する', async () => {
    await explains('`baseline.json` の `hooks.scripts` のテストです。列挙されたスクリプトのファイルが、すべてプラグインの中に存在することを確認します。')
    const scripts = givenStepSync('baseline.json にスクリプトが列挙されている', () => readBaseline().hooks.scripts)
    const missing = whenStepSync('プラグインの中に無いスクリプトを集める', () => scripts.filter(
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- plugin ルート配下の固定の相対パス
      script => !existsSync(path.join(pluginRoot, script)),
    ))
    thenStepSync('存在しないスクリプトが無い', () => {
      expect(missing).toEqual([])
    })
  })

  it('テストが名指しするスクリプトと間接に動くスクリプトで、すべてを覆っている', async () => {
    await explains('`baseline.json` の `hooks.scripts` のテストです。テストが名指しするスクリプトと、別のスクリプトから間接に動くスクリプトで、列挙されたすべてをカバーしていることを確認します。')
    const { scripts } = givenStepSync('baseline.json にスクリプトが列挙されている', () => readBaseline().hooks)
    const named = whenStepSync('テストが名指しするスクリプトを集める', () => scriptsNamedByTests(scripts))
    thenStepSync('覆われていないスクリプトが無い', () => {
      const covered = new Set([...named, ...Object.keys(INDIRECT_SCRIPTS)])
      expect(scripts.filter(script => !covered.has(script))).toEqual([])
    })
  })

  it('間接に動くスクリプトは、どのテストからも名指しされていない', async () => {
    await explains('`baseline.json` の `hooks.scripts` のテストです。間接に動くものとして登録したスクリプトが、いずれのテストにも名指しされていないことを確認します。')
    const { scripts } = givenStepSync('baseline.json にスクリプトが列挙されている', () => readBaseline().hooks)
    const named = whenStepSync('テストが名指しするスクリプトを集める', () => scriptsNamedByTests(scripts))
    thenStepSync('名指しされた登録が無い', () => {
      const stale = Object.keys(INDIRECT_SCRIPTS).filter(script => named.has(script))
      expect(stale.toSorted(compareStrings)).toEqual([])
    })
  })

  it('間接に動くスクリプトの呼び出し元が、そのスクリプトを実際に名指ししている', async () => {
    await explains('`baseline.json` の `hooks.scripts` のテストです。間接に動くスクリプトの呼び出し元が、テストで起動されるか登録済みであり、実際にそのスクリプトの名前をコードに含むことを確認します。')
    const { scripts } = givenStepSync('baseline.json にスクリプトが列挙されている', () => readBaseline().hooks)
    const named = givenStepSync('テストの名指しするスクリプトを集めてある', () => scriptsNamedByTests(scripts))
    const broken = whenStepSync('呼び出し元の名指しの欠けを調べる', () => {
      const indirect = Object.keys(INDIRECT_SCRIPTS)
      return Object.entries(INDIRECT_SCRIPTS).flatMap(([script, referrers]) => referrers
        .filter(referrer => !(named.has(referrer) || indirect.includes(referrer)) || !scripts.includes(referrer) || !isNamedBy(referrer, script))
        .map(referrer => `${referrer} -> ${script}`))
    })
    thenStepSync('名指しの欠けが無い', () => {
      expect(broken).toEqual([])
    })
  })
})
