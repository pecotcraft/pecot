import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import { attachOutput } from '../src/vitest/attach.js'
import { defaultRoot, run } from '../src/cli.js'
import { BORROWED_MAP, POSIX_MAP } from '../src/domain/field-map.js'
import process from 'node:process'
import { materialize } from './helpers/repository.js'
import { givenStep, givenStepSync, thenStepSync, whenStep, whenStepSync } from '../src/vitest/step.js'
import { explains } from '../src/vitest/explains.js'

const exec = promisify(execFile)
const PROJECT = path.join(import.meta.dirname, '..')
// nx が入れる FORCE_COLOR が子プロセスの stderr に色や警告を混ぜないようにする。
const CHILD_ENV = { ...process.env, FORCE_COLOR: undefined }

// 子プロセスの失敗（終了コード 1）を値で受け、出力を添付してから確かめられるようにする。
async function failureOf(child: Promise<unknown>): Promise<unknown> {
  try {
    await child
  }
  catch (error: unknown) {
    if (error instanceof Error && 'code' in error && 'stdout' in error && 'stderr' in error && typeof error.stdout === 'string' && typeof error.stderr === 'string') {
      attachOutput('pnpm exec tsx src/cli.ts validate', typeof error.code === 'number' ? error.code : undefined, error.stdout, error.stderr)
    }
    return error
  }
  return undefined
}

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
        stderr: 'error: plugins/pecot-workflow/interface/authored.yaml: PW-ISSUE-CREATE: details[1]: contains Japanese text (write English)\n'
          + 'error: plugins/pecot-workflow/interface/authored.yaml: PW-ISSUE-CREATE-01: statement: has no Japanese text (write Japanese)\n',
      })
    })
  })

  it('--root を省略すると、既定の root がこのリポジトリの root になる', async () => {
    await explains('`defaultRoot` が返す、`--root` を省略したときの root のテストです。返された root の下に `libs/interface-spec/targets.json` が存在することを確認します。')
    const relative = givenStepSync('このリポジトリに libs/interface-spec/targets.json がある', () => 'libs/interface-spec/targets.json')
    const targets = whenStepSync('既定の root から targets.json のパスを求める', () => path.join(defaultRoot(), relative))
    thenStepSync('そのパスにファイルが存在する', () => {
      expect(existsSync(targets)).toBe(true)
    })
  })

  it('root が git リポジトリでないと、エラーを 1 行出力し、2 で終了する', async () => {
    await explains('`interface-spec validate` コマンドのテストです。`--root` に git リポジトリでないディレクトリを指定した場合に、`git ls-files` の失敗を示すエラーを 1 行出力し、終了コード 2 で終了することを確認します。')
    const root = await givenStep('定義書をコピーした、git リポジトリでないディレクトリがある', async () => {
      const created = await mkdtemp(path.join(tmpdir(), 'interface-spec-nogit-'))
      await cp(path.join(PROJECT, 'tests', 'fixtures', 'valid'), created, { recursive: true })
      return created
    })
    try {
      const result = await whenStep('ディレクトリを指定して validate を実行する', () => call('validate', '--root', root))
      thenStepSync('git ls-files の失敗を示すエラーを 1 行出力し、終了コード 2 で終了する', () => {
        expect(result).toEqual({
          code: 2,
          stdout: '',
          stderr: `error: ${root}: git ls-files failed (is it a git repository?)\n`,
        })
      })
    }
    finally {
      await rm(root, { recursive: true, force: true })
    }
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
    [['field-map', 'x']],
  ])('引数 %j を渡すと、使い方を出力し、2 で終了する', async (argv) => {
    await explains(`\`interface-spec\` コマンドの引数の検証のテストです。引数が \`${JSON.stringify(argv)}\` の場合に、使い方を標準エラーへ出力し、終了コード 2 で終了することを確認します。`)
    givenStepSync('使い方に合わない引数がある', () => argv)
    const result = await whenStep('引数を渡してコマンドを実行する', () => call(...argv))
    thenStepSync('使い方を標準エラーに出力し、終了コード 2 で終了する', () => {
      expect(result).toEqual({ code: 2, stdout: '', stderr: 'usage: interface-spec validate [--root <dir>]\n       interface-spec links [--root <dir>]\n       interface-spec requirements [--root <dir>]\n       interface-spec field-map\n' })
    })
  })
})

describe('requirements', () => {
  it('このリポの要件は、どれも載せるページの主題を 1 つ持ち、0 で終了する', async () => {
    await explains('`interface-spec requirements` コマンドのテストです。このリポを指定した場合に、標準エラーに何も出力せず、出力する要件のすべてが製品・項目・スキル・ワークフロー・project のいずれかの主題を持つことを確認します。')
    const root = givenStepSync('このリポがある', () => defaultRoot())
    const result = await whenStep('リポジトリを指定して requirements を実行する', () => call('requirements', '--root', root))
    thenStepSync('標準エラーが空で、すべての要件が主題を持ち、終了コード 0 で終了する', () => {
      const parsed: unknown = JSON.parse(result.stdout)
      const kinds = Array.isArray(parsed) ? parsed.map((item: { subject?: { kind?: unknown } }) => item.subject?.kind) : []
      expect({ code: result.code, stderr: result.stderr, unknown: kinds.filter(kind => !['product', 'item', 'skill', 'workflow', 'project'].includes(String(kind))) })
        .toEqual({ code: 0, stderr: '', unknown: [] })
    })
  })

  it('主題の名前でない Feature の `.feature` がどの製品にも無いと、場所を 1 行出力し、1 で終了する', async () => {
    await explains('`interface-spec requirements` コマンドのテストです。Feature の名前が主題の名前でない `@req` の Rule を、`targets.json` に無いプラグインの `plugins/alpha/` が持つ場合を扱います。その場所を示す 1 行を標準エラーへ出力し、終了コード 1 で終了することを確認します。')
    const root = await givenStep('主題の名前でない Feature の Rule を、targets.json に無いプラグインの plugins/alpha/ に持つ git のリポジトリがある', async () => {
      const created = await mkdtemp(path.join(tmpdir(), 'interface-spec-requirements-'))
      await mkdir(path.join(created, 'libs/interface-spec'), { recursive: true })
      await mkdir(path.join(created, 'plugins/alpha/features'), { recursive: true })
      await cp(path.join(defaultRoot(), 'libs/interface-spec/targets.json'), path.join(created, 'libs/interface-spec/targets.json'))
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

describe('field-map', () => {
  it('field-map を実行すると、欄の対応の 2 つの表を JSON で標準出力に出力し、0 で終了する', async () => {
    await explains('`interface-spec field-map` コマンドのテストです。実行した場合に、`posix` と `borrowed` の 2 つの表を JSON で標準出力へ出力し、終了コード 0 で終了することを確認します。')
    givenStepSync('欄の対応の 2 つの表がある', () => ({ posix: POSIX_MAP, borrowed: BORROWED_MAP }))
    const result = await whenStep('field-map を実行する', () => call('field-map'))
    thenStepSync('2 つの表を JSON で標準出力に出力し、終了コード 0 で終了する', () => {
      expect(result.code).toBe(0)
      expect(result.stderr).toBe('')
      expect(JSON.parse(result.stdout)).toEqual({ posix: POSIX_MAP, borrowed: BORROWED_MAP })
    })
  })
})

describe('the command line', () => {
  it('tsx で src/cli.ts を直接起動して validate すると、欠けている欄のエラーを 1 行出力し、1 で終了する', async () => {
    await explains('`lint-defs` の target と同じ形で、`tsx` から `src/cli.ts` を起動するテストです。必須の欄が存在しない定義書を検証した場合に、その欄のエラーを標準エラーへ 1 行出力し、終了コード 1 で終了することを確認します。')
    const root = await givenStep('必須の欄が無い定義書のリポジトリがある', () => materialize('field-missing'))
    const failure = await whenStep('tsx から src/cli.ts を起動して validate を実行する', () => failureOf(exec('pnpm', ['exec', 'tsx', 'src/cli.ts', 'validate', '--root', root], { cwd: PROJECT, env: CHILD_ENV })))
    thenStepSync('欠けている欄のエラーを 1 行出力し、終了コード 1 で終了する', () => {
      expect(failure).toMatchObject({
        code: 1,
        stderr: 'error: plugins/pecot-workflow/interface/authored.yaml: PW-ISSUE-CREATE: on_error: field is missing (write "default" if nothing remains)\n',
      })
    })
  })
})
