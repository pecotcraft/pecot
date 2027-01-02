/**
@module-tag component-integration
*/
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { defaultRoot, run } from '../src/cli.js'
import { materialize } from './helpers/repository.js'
import { givenStep, givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../living-docs/src/vitest/step.js'
import { explains } from '../../living-docs/src/vitest/explains.js'
import { testFeature } from '../../living-docs/src/vitest/test-feature.js'

testFeature('DOCS_SITE-COMMAND-INTERFACE_SPEC')

const exec = promisify(execFile)
const subjectSchema = z.object({ kind: z.string() })
const outputSchema = z.object({ requirements: z.array(z.object({ subject: subjectSchema })).min(1) })

async function call(...argv: string[]): Promise<{ code: number, stdout: string, stderr: string }> {
  const stdout: string[] = []
  const stderr: string[] = []
  const code = await run(argv, {
    stdout: (text) => {
      stdout.push(text)
    },
    stderr: (text) => {
      stderr.push(text)
    },
  })
  return { code, stdout: stdout.join(''), stderr: stderr.join('') }
}

describe('validate', () => {
  it('定義書が正しいリポジトリを validate すると、何も出力せず 0 で終了する', async () => {
    await explains('`interface-spec validate` コマンドのテストです。定義書が正しいリポジトリを指定した場合に、標準出力と標準エラーのどちらにも何も出力せず、終了コード 0 で終了することを確認します。')
    const root = await givenStep('正しい定義書を持つリポジトリがある', () => materialize('valid'))
    const result = await whenStep('リポジトリを指定して validate を実行する', () => call('validate', '--root', root))
    thenStepSync('何も出力せず、終了コード 0 で終了する', () => {
      expect(result).toEqual({ code: 0, stdout: '', stderr: '' })
    })
  })

  it('検証エラーがあると、1 件ごとに 1 行を標準エラーに出力し、1 で終了する', async () => {
    await explains('`interface-spec validate` コマンドのテストです。定義書に検証エラーが 2 件ある場合に、エラーを 1 件ごとに 1 行で標準エラーへ出力し、終了コード 1 で終了することを確認します。')
    const root = await givenStep('検証エラーを 2 件含む定義書を持つリポジトリがある', () => materialize('language'))
    const result = await whenStep('リポジトリを指定して validate を実行する', () => call('validate', '--root', root))
    thenStepSync('エラーを 1 件ごとに 1 行で標準エラーに出力し、終了コード 1 で終了する', () => {
      expect(result).toEqual({
        code: 1,
        stdout: '',
        stderr: 'error: plugins/pecot-workflow/interface/authored.yaml: PW-ISSUE-CREATE: prerequisites[0]: contains Japanese text (write English)\n'
          + 'error: plugins/pecot-workflow/interface/authored.yaml: PW-ISSUE-CREATE-01: statement: has no Japanese text (write Japanese)\n',
      })
    })
  })

  it('--root を省略すると、既定の root がこのリポジトリの root になる', async () => {
    await explains('`defaultRoot` が返す、`--root` を省略したときの root のテストです。返された root の下に `tools/docs-site/targets.json` が存在することを確認します。')
    const relative = givenStepSync('このリポジトリに tools/docs-site/targets.json がある', () => 'tools/docs-site/targets.json')
    const targets = whenStepSync('既定の root から targets.json のパスを求める', () => path.join(defaultRoot(), relative))
    thenStepSync('そのパスにファイルが存在する', () => {
      expect(existsSync(targets)).toBe(true)
    })
  })

  it('定義書がディレクトリで読み取れないと、エラーを 1 行出力し、2 で終了する', async () => {
    await explains('`interface-spec validate` コマンドのテストです。`authored.yaml` がファイルでなくディレクトリになっている場合に、`EISDIR` のエラーを 1 行出力し、終了コード 2 で終了することを確認します。')
    const root = await givenStep('正しい定義書を持つリポジトリがある', () => materialize('valid'))
    const authored = path.join(root, 'plugins/pecot-workflow/interface/authored.yaml')
    await givenStep('authored.yaml をディレクトリに置き換えてある', async () => {
      await rm(authored)
      await mkdir(authored)
    })
    const result = await whenStep('リポジトリを指定して validate を実行する', () => call('validate', '--root', root))
    thenStepSync('EISDIR のエラーを 1 行出力し、終了コード 2 で終了する', () => {
      expect(result).toEqual({ code: 2, stdout: '', stderr: `error: ${authored}: EISDIR\n` })
    })
  })

  it.each([
    [[]],
    [['other']],
    [['validate', '--root']],
    [['validate', '--bogus', 'x']],
    [['validate', '--root', 'a', 'b']],
    [['field-map']],
  ])('引数 %j を渡すと、使い方を出力し、2 で終了する', async (argv) => {
    await explains(`\`interface-spec\` コマンドの引数の検証のテストです。引数が \`${JSON.stringify(argv)}\` の場合に、使い方を標準エラーへ出力し、終了コード 2 で終了することを確認します。`)
    givenStepSync('使い方に合わない引数がある', () => argv)
    const result = await whenStep('引数を渡してコマンドを実行する', () => call(...argv))
    thenStepSync('使い方を標準エラーに出力し、終了コード 2 で終了する', () => {
      expect(result).toEqual({ code: 2, stdout: '', stderr: 'usage: interface-spec validate [--root <dir>]\n       interface-spec links [--root <dir>]\n       interface-spec requirements [--root <dir>]\n' })
    })
  })
})

describe('requirements', () => {
  it('このリポの要件は、どれも載せるページの主題を 1 つ持ち、0 で終了する', async () => {
    await explains('`interface-spec requirements` コマンドのテストです。このリポを指定した場合に、標準エラーに何も出力せず、出力する要件のすべてが製品・項目・スキル・ワークフロー・project のいずれかの主題を持つことを確認します。')
    const root = givenStepSync('このリポがある', () => defaultRoot())
    const result = await whenStep('リポジトリを指定して requirements を実行する', () => call('requirements', '--root', root))
    thenStepSync('標準エラーが空で、すべての要件が主題を持ち、終了コード 0 で終了する', () => {
      const { requirements } = outputSchema.parse(JSON.parse(result.stdout))
      const kinds = requirements.map(item => item.subject.kind)
      expect({ code: result.code, stderr: result.stderr, unknown: kinds.filter(kind => !['product', 'item', 'skill', 'workflow', 'project'].includes(kind)) })
        .toEqual({ code: 0, stderr: '', unknown: [] })
    })
  })

  it('主題の名前でない Feature の `.feature` がどの製品にも無いと、場所を 1 行出力し、1 で終了する', async () => {
    await explains('`interface-spec requirements` コマンドのテストです。Feature の名前が主題の名前でない `@req` の Rule を、`targets.json` に無いプラグインの `plugins/alpha/` が持つ場合を扱います。その場所を示す 1 行を標準エラーへ出力し、終了コード 1 で終了することを確認します。')
    const root = await givenStep('主題の名前でない Feature の Rule を、targets.json に無いプラグインの plugins/alpha/ に持つ git のリポジトリがある', async () => {
      const created = await mkdtemp(path.join(tmpdir(), 'docs-site-requirements-'))
      await mkdir(path.join(created, 'tools/docs-site'), { recursive: true })
      await mkdir(path.join(created, 'plugins/alpha/features'), { recursive: true })
      await cp(path.join(defaultRoot(), 'tools/docs-site/targets.json'), path.join(created, 'tools/docs-site/targets.json'))
      await writeFile(path.join(created, 'plugins/alpha/features/a.feature'), 'Feature: alpha\n\n  @req-a-001\n  Rule: 要件\n\n    @component\n    Scenario: S\n      Given 前\n      When 操作\n        """\n        x\n        """\n      Then 後\n')
      await writeFile(path.join(created, 'plugins/alpha/project.json'), '{ "name": "alpha", "tags": ["type:plugin"] }\n')
      await exec('git', ['init', '-q'], { cwd: created })
      await exec('git', ['add', '-A'], { cwd: created })
      return created
    })
    try {
      const result = await whenStep('リポジトリを指定して requirements を実行する', () => call('requirements', '--root', root))
      thenStepSync('場所を示す 1 行を出力し、終了コード 1 で終了する', () => {
        expect(result).toEqual({
          code: 1,
          stdout: '',
          stderr: 'plugins/alpha/features/a.feature:4: Feature \'alpha\' of requirement \'@req-a-001\' names no product, MCP tool, Action, skill or workflow, and the file is in no product\n',
        })
      })
    }
    finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
