/**
@module-tag component
*/
// `pecot <グループ> ...` の案内の文字列を、eslint.config.js が src で止めることを確かめる。
// lintText に渡す filePath は実在するファイルにする（実在しないパスは typed lint が Parsing error にする）。
import path from 'node:path'

import { ESLint } from 'eslint'
import { beforeAll, describe, expect, it } from 'vitest'

import { explains } from './_helpers/explains.js'
import { testFeature } from './_helpers/test-feature.js'
import { givenStepSync, thenStep, whenStep } from './_helpers/step.js'

import { COMMAND_GROUPS } from '@pecot/workflow-core/commands-shared/names.js'

testFeature('LIVING_DOCS-COMMAND-LINT')

const ROOT = path.resolve(import.meta.dirname, '..')
const FIRST_PATH = path.join(ROOT, 'src', 'commands', 'project-activate.ts')
const PATHS: readonly (readonly [string, string])[] = [
  ['src/commands/project-activate.ts', FIRST_PATH],
  ['src/commands/session-show.ts', path.join(ROOT, 'src', 'commands', 'session-show.ts')],
  ['src/infra/state-store.ts', path.join(ROOT, 'src', 'infra', 'state-store.ts')],
]
const TEST_PATH = path.join(ROOT, 'src', 'commands', 'tests', 'flag-hint.test.ts')

// 最初の lintText はプロジェクト全体の読み込みで重い。direct-output-lint.test.ts と同じく beforeAll の 1 回に寄せる
const WARM_UP_TIMEOUT_MS = 120_000
const eslint = new ESLint({ cwd: ROOT })

beforeAll(async () => {
  await eslint.lintText('export const warmUp = 1\n', { filePath: FIRST_PATH })
}, WARM_UP_TIMEOUT_MS)

async function hintMessages(code: string, filePath: string): Promise<readonly string[]> {
  const [result] = await eslint.lintText(code, { filePath })
  const messages = result?.messages ?? []
  expect(messages.filter(message => message.fatal === true)).toEqual([])
  return messages.filter(message => message.ruleId === 'no-restricted-syntax' && message.message.startsWith('コマンドの案内を')).map(message => message.message)
}

async function flagMessages(code: string, filePath = FIRST_PATH): Promise<readonly string[]> {
  const [result] = await eslint.lintText(code, { filePath })
  const messages = result?.messages ?? []
  expect(messages.filter(message => message.fatal === true)).toEqual([])
  return messages.filter(message => message.ruleId === 'no-restricted-syntax' && message.message.startsWith('フラグ名を')).map(message => message.message)
}

describe('案内の文字列を止める lint', () => {
  describe.each(PATHS)('%s のパス', (name, filePath) => {
    it.each([
      ['文字列', 'export const text = \'run: pecot project init\'\n'],
      ['テンプレートの固定部分', 'declare const name: string\nexport const text = `run pecot issue block ${name} to fix`\n'],
    ])('%s でコマンドの案内を書くと、lint が 1 件報告する', async (kind, code) => {
      await explains(`コマンドの案内を禁止する lint のテストです。\`${name}\` のファイルに、${kind}で \`pecot\` のコマンドの案内を書いたコードを渡した場合は、違反が 1 件報告されることを確認します。`)
      const source = givenStepSync('pecot のコマンドの案内を書いたコードがある', () => code)
      const messages = await whenStep('コードを lint にかける', () => hintMessages(source, filePath))
      await thenStep('報告が 1 件になっている', () => {
        expect(messages).toHaveLength(1)
      })
    })
  })

  it.each(COMMAND_GROUPS.map(group => group.name))('グループ %s のコマンドの案内を書くと、lint が 1 件報告する', async (group) => {
    await explains(`コマンドの案内を禁止する lint のテストです。\`pecot ${group} x\` というコマンドの案内を書いたコードを渡した場合は、違反が 1 件報告されることを確認します。`)
    const source = givenStepSync(`pecot ${group} x というコマンドの案内を書いたコードがある`, () => `export const text = 'pecot ${group} x'\n`)
    const messages = await whenStep('コードを lint にかける', () => hintMessages(source, FIRST_PATH))
    await thenStep('報告が 1 件になっている', () => {
      expect(messages).toHaveLength(1)
    })
  })

  it.each([
    ['グループでない語', 'export const text = \'pecot projects are listed\'\n'],
    ['グループの語で終わる文', 'export const text = \'not registered in the active pecot project\\nto add it to the pecot project:\'\n'],
    ['コメントの中', '// pecot project init を案内する\nexport const text = 1\n'],
    ['.pecot のパス', 'export const text = \'.pecot/work\'\n'],
  ])('%s なら、案内の lint は報告しない', async (kind, code) => {
    await explains(`コマンドの案内を禁止する lint のテストです。コマンドの案内に当たらない書き方（${kind}）のコードを渡した場合は、違反が報告されないことを確認します。`)
    const source = givenStepSync('コマンドの案内に当たらないコードがある', () => code)
    const messages = await whenStep('コードを lint にかける', () => hintMessages(source, FIRST_PATH))
    await thenStep('報告が無い', () => {
      expect(messages).toEqual([])
    })
  })

  it('テストのファイルでは、コマンドの案内を書いても報告しない', async () => {
    await explains('コマンドの案内を禁止する lint のテストです。テストのファイルに `pecot project init` と書いた場合に、違反が報告されないことを確認します。')
    const source = givenStepSync('テストのファイルのパスに pecot project init の案内を書いたコードがある', () => 'export const text = \'pecot project init\'\n')
    const messages = await whenStep('コードを lint にかける', () => hintMessages(source, TEST_PATH))
    await thenStep('報告が無い', () => {
      expect(messages).toEqual([])
    })
  })
})

describe('フラグ名の文字列を止める lint', () => {
  describe.each(PATHS)('%s のパス', (name, filePath) => {
    it.each([
      ['呼び出しの引数の文字列', 'declare function stop(text: string): void\nstop(\'--reason is required with --wait merge\')\n'],
      ['new の引数の文字列', 'throw new Error(\'pass --repo to fix\')\n'],
      ['引数のテンプレートの固定部分', 'declare function stop(text: string): void\ndeclare const name: string\nstop(`invalid --repo format: ${name}`)\n'],
      ['引数の三項演算子の文字列', 'declare function stop(text: string): void\ndeclare const flag: boolean\nstop(flag ? \'pass --repo to fix\' : \'use the full form\')\n'],
      ['引数の連結の文字列', 'declare function stop(text: string): void\ndeclare const name: string\nstop(`branch ${name} exists: ` + \'pass --allow-existing-branch to reuse it\')\n'],
      ['引数の null 合体演算子の右側の文字列', 'declare function stop(text: string): void\ndeclare const text: string | undefined\nstop(text ?? \'pass --repo to fix\')\n'],
      ['引数の null 合体演算子の右側のテンプレート', 'declare function stop(text: string): void\ndeclare const text: string | undefined\ndeclare const name: string\nstop(text ?? `pass --repo ${name}`)\n'],
      ['テンプレートの中の三項演算子の文字列', 'declare function stop(text: string): void\ndeclare const flag: boolean\nstop(`run it again${flag ? \' with --force\' : \'\'}`)\n'],
      ['テンプレートの中の三項演算子のテンプレート', 'declare function stop(text: string): void\ndeclare const flag: boolean\ndeclare const name: string\nstop(`run it again${flag ? ` with --force ${name}` : \'\'}`)\n'],
    ])('%s にフラグ名を書くと、lint が 1 件報告する', async (kind, code) => {
      await explains(`フラグ名の文字列を禁止する lint のテストです。\`${name}\` のファイルで、${kind}にフラグ名を含む文を書いたコードを渡した場合は、違反が 1 件報告されることを確認します。`)
      const source = givenStepSync('フラグ名を含む文を書いたコードがある', () => code)
      const messages = await whenStep('コードを lint にかける', () => flagMessages(source, filePath))
      await thenStep('報告が 1 件になっている', () => {
        expect(messages).toHaveLength(1)
      })
    })
  })

  it.each([
    ['.describe() の help の文', 'declare const schema: { describe: (text: string) => unknown }\nschema.describe(\'Reason (required with --wait merge)\')\n'],
    ['空白の無い git の引数', 'declare function git(...args: readonly string[]): void\ngit(\'--porcelain\')\n'],
    ['呼び出しの外の定数', 'export const text = \'pass --repo to fix\'\n'],
    ['null 合体演算子の左側の文字列', 'declare function stop(text: string | undefined): void\ndeclare const text: string\nstop(\'pass --repo to fix\' ?? text)\n'],
    ['return の文', 'export function text(): string {\n  return \'pass --repo to fix\'\n}\n'],
    ['短いオプション', 'declare function stop(text: string): void\nstop(\'check it with: git remote -v\')\n'],
    ['コメントの中', '// --repo を案内する\nexport const text = 1\n'],
  ])('%s なら、フラグ名の lint は報告しない', async (kind, code) => {
    await explains(`フラグ名の文字列を禁止する lint のテストです。フラグ名を含んでいても対象外の書き方（${kind}）のコードを渡した場合は、違反が報告されないことを確認します。`)
    const source = givenStepSync('フラグ名を含んでいても対象外の書き方のコードがある', () => code)
    const messages = await whenStep('コードを lint にかける', () => flagMessages(source))
    await thenStep('報告が無い', () => {
      expect(messages).toEqual([])
    })
  })
})
