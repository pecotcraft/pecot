// フックが呼ぶ file_lint・file_validate・file_brief の応答。#841 で消した hooks/tests/post-tool-use の bash のテストのケースを写した。
// eslint・validator・pecot-text-lint は実物を動かす。時間切れ・異常終了・例外だけ spawnPromise で作る。

/* eslint-disable security/detect-non-literal-fs-filename -- 一時ディレクトリの組み立てだけ */
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import type { SpawnResult } from '../../src/domain/_shared/spawn-result.js'
import type * as Process from '../../src/infra/_shared/process.js'
import { spawnPromise } from '../../src/infra/_shared/process.js'
import { resetPluginRoot, stubPluginRoot } from '../_helpers/plugin-root-stub.js'
import { assertTemplatePluginsBuilt, createProjectDirectory } from '../_helpers/project-directory.js'
import { useTemporaryDirectory } from '../_helpers/temporary-directory.js'
import { explains } from '../_helpers/explains.js'
import { givenStep, givenStepSync, step, stepSync, thenStepSync, whenStep } from '../_helpers/step.js'
import type { ToolDefinition } from '../../src/mcp/server.js'
import { fileBriefTool, fileLintTool, fileValidateTool } from '../../src/mcp/tools/file.js'
import { closeMcp, connectMcp, type ConnectedMcp } from '../../src/mcp/tests/_client.js'

vi.mock('../../src/infra/_shared/plugin-root.js', async (importOriginal) => {
  const { pluginRootMock } = await import('../_helpers/plugin-root-stub.js')
  return await pluginRootMock(importOriginal)
})

vi.mock('../../src/infra/_shared/process.js', async (importOriginal) => {
  const actual = await importOriginal<typeof Process>()
  return { ...actual, spawnPromise: vi.fn(actual.spawnPromise) }
})

const { spawnPromise: realSpawn } = await vi.importActual<typeof Process>('../../src/infra/_shared/process.js')

const THEME_PACKAGE = 'slidev-theme-pecotv-test-declared'
const LONG_HEADING = 'これはとても長い見出しで二十文字を超えてしまう例です'
// 違反文は literal で持たず、語を分けて組み立てる（text-violation.test.ts と同じ）。
const HYPE = ['ゲーム', 'チェンジャー', 'となる基盤です。'].join('')
const RECOVERY_LINE = 'To restore it, call `slide_create`, `slide_sync`, `slide_dev` or `slide_convert` again (they install the missing runtime dependencies).'

const HookOutputSchema = z.strictObject({
  hookSpecificOutput: z.strictObject({
    hookEventName: z.literal('PostToolUse'),
    additionalContext: z.string(),
  }).optional(),
})

const FILE_TOOLS: readonly ToolDefinition[] = [fileLintTool, fileValidateTool, fileBriefTool]

const workDirectory = useTemporaryDirectory('pecotv-test-file-tools-', { hook: 'all', resolveRealPath: true })

interface Shared {
  connected?: ConnectedMcp
  // 多くのケースが共用する Slidev のプロジェクト
  project: string
}

const shared: Shared = { project: '' }

beforeAll(async () => {
  assertTemplatePluginsBuilt()
  shared.connected = await connectMcp(FILE_TOOLS)
  shared.project = await createProjectDirectory(workDirectory(), 'talk')
})

afterEach(() => {
  vi.mocked(spawnPromise).mockImplementation(realSpawn)
  vi.unstubAllEnvs()
  resetPluginRoot()
})

afterAll(async () => {
  if (shared.connected !== undefined) await closeMcp(shared.connected)
  rmSync(workDirectory(), { recursive: true, force: true })
})

/**
ツールを呼び、応答の形を確かめてから additionalContext を返す。知らせが無ければ undefined。
*/
async function callHook(name: string, arguments_: Readonly<Record<string, unknown>>): Promise<string | undefined> {
  if (shared.connected === undefined) throw new Error('サーバへ接続できていません')
  const { client } = shared.connected
  const result = await step(`${name} のフックの応答を受け取る`, () => client.callTool({ name, arguments: { ...arguments_ } }))
  return stepSync(`${name} の応答が 1 件のテキストで、structuredContent と一致することを比べる`, () => {
    expect(result.isError ?? false).toBe(false)
    expect(result.content).toHaveLength(1)
    const [block] = result.content
    expect(block?.type).toBe('text')
    expect(JSON.parse(block?.type === 'text' ? block.text : '')).toEqual(result.structuredContent)
    return HookOutputSchema.parse(result.structuredContent).hookSpecificOutput?.additionalContext
  })
}

function writePage(projectDirectory: string, name: string, frontmatter: readonly string[]): string {
  const page = path.join(projectDirectory, 'pages', name)
  mkdirSync(path.dirname(page), { recursive: true })
  writeFileSync(page, ['---', ...frontmatter, '---', ''].join('\n'))
  return page
}

function writeFile(file: string, text: string): string {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, text)
  return file
}

/**
command の引数のどれかが suffix で終わる起動だけ answer に差し替える。ほかは前の差し替えか実物を使う。
*/
function interceptSpawn(suffix: string, answer: () => Promise<SpawnResult>): void {
  const previous = vi.mocked(spawnPromise).getMockImplementation() ?? realSpawn
  vi.mocked(spawnPromise).mockImplementation(async (command, arguments_, options) =>
    arguments_.some(argument => argument.endsWith(suffix)) ? answer() : previous(command, arguments_, options))
}

/**
git を起動せず、git のリポジトリの外で実行したときの結果を返す。
*/
function outsideGit(): void {
  interceptSpawn('--show-toplevel', () => Promise.resolve(spawnResult({ exitCode: 128, stderr: 'fatal: not a git repository' })))
}

function spawnResult(fields: Partial<SpawnResult>): SpawnResult {
  // eslint-disable-next-line unicorn/no-null -- SpawnResult の signal は、シグナルで終わらなければ null
  return { exitCode: 0, signal: null, stdout: '', stderr: '', timedOut: false, ...fields }
}

// eslint-disable-next-line unicorn/no-null -- 時間切れの SpawnResult は exitCode が null
const TIMED_OUT: Partial<SpawnResult> = { exitCode: null, signal: 'SIGTERM', timedOut: true }

function referencesDirectory(projectDirectory: string): string {
  return path.join(projectDirectory, 'node_modules', THEME_PACKAGE, 'references')
}

interface EslintEnding {
  readonly name: string
  readonly result: Partial<SpawnResult>
  readonly expected: string
}

const ESLINT_ENDINGS: readonly EslintEnding[] = [
  { name: '時間切れ', result: TIMED_OUT, expected: '  eslint timed out (over 30 seconds).' },
  {
    name: 'クラッシュの見出し',
    result: { exitCode: 2, stdout: 'Oops! Something went wrong! :(' },
    expected: '  eslint crashed (exit 2 / config resolution failure, plugin load failure, etc.).',
  },
  {
    name: '致命的なエラー',
    result: { exitCode: 2, stderr: 'boom' },
    expected: '  eslint exited with a fatal error (exit 2 / config resolution failure, etc.).',
  },
  { name: '違反の無い exit 1', result: { exitCode: 1 }, expected: '  eslint exited abnormally (exit 1).' },
]

/**
pecot-text-lint の代わりの bin を持つプラグインルートを作り、resolvePluginRoot をそこへ向ける。
*/
function stubTextLintBin(script: string): void {
  const root = workDirectory('stub-root', String(Math.random()).slice(2))
  writeFile(path.join(root, 'vendor', 'text-rules', 'dist', 'bin', 'pecot-text-lint.js'), script)
  stubPluginRoot(root)
}

describe('file_lint', () => {
  it.for([
    { name: 'pages 自体が Slidev のプロジェクトの外へのリンク', kind: 'pages' },
    { name: 'pages の下のディレクトリがリンク', kind: 'sub' },
    { name: '祖先のディレクトリがリンク', kind: 'ancestor' },
    { name: '編集したファイル自体がリンク', kind: 'file' },
  ])('$name のときも、違反を知らせる', async ({ kind }) => {
    await explains('フックが呼ぶ `file_lint` の、シンボリックリンクを含む配置のテストです。`pages` や祖先のディレクトリ、ファイル自体がリンクの場合も、違反のあるページに対して `eslint` の違反を通知することを確認します。')
    const root = workDirectory('topology', kind)
    const real = await givenStep('リンクを張る先の Slidev のプロジェクトがある', () => createProjectDirectory(root, 'talk'))
    const outside = path.join(root, 'outside')
    givenStepSync('Slidev のプロジェクトの外の置き場がある', () => {
      mkdirSync(outside, { recursive: true })
    })
    const violation = ['---', 'layout: plain', `heading: ${LONG_HEADING}`, '---', ''].join('\n')
    const arrange = (): string => {
      switch (kind) {
        case 'pages': {
          rmSync(path.join(real, 'pages'), { recursive: true, force: true })
          writeFile(path.join(outside, 'violation.md'), violation)
          symlinkSync(outside, path.join(real, 'pages'))
          return path.join(real, 'pages', 'violation.md')
        }
        case 'sub': {
          writeFile(path.join(outside, 'violation.md'), violation)
          symlinkSync(outside, path.join(real, 'pages', 'shared'))
          return path.join(real, 'pages', 'shared', 'violation.md')
        }
        case 'ancestor': {
          writePage(real, 'violation.md', ['layout: plain', `heading: ${LONG_HEADING}`])
          symlinkSync(root, workDirectory('topology', 'ancestor-link'))
          return workDirectory('topology', 'ancestor-link', 'talk', 'pages', 'violation.md')
        }
        default: {
          writeFile(path.join(outside, 'violation.md'), violation)
          symlinkSync(path.join(outside, 'violation.md'), path.join(real, 'pages', 'violation.md'))
          return path.join(real, 'pages', 'violation.md')
        }
      }
    }
    const edited = givenStepSync('違反のあるページが、行の種類のリンクの形で置かれている', () => arrange())

    const notice = await whenStep('リンク越しのページを file_lint に渡す', () => callHook('file_lint', { file_path: edited }))

    thenStepSync('eslint の違反の通知が、見出しと規則名を含む', () => {
      expect(notice?.split('\n', 1)[0]).toBe(`warning: eslint violations: ${edited}`)
      expect(notice).toContain('text-constraints/max-chars')
    })
  })

  it('eslint と設定が無いと、lint しなかったことと 復旧の案内を返す', async () => {
    await explains('フックが呼ぶ `file_lint` の、実行環境が不完全な場合のテストです。`eslint` と設定が存在しないときに、`eslint` を実行しなかったことと 復旧の案内を通知することを確認します。')
    const page = givenStepSync('eslint と設定を持たない空のプラグインルートに差し替えられ、ページが書かれている', () => {
      stubPluginRoot(workDirectory('empty-root'))
      return writePage(shared.project, 'cover.md', ['layout: plain', 'heading: 見出し'])
    })

    const notice = await whenStep('実行環境が不完全なまま file_lint にページを渡す', () => callHook('file_lint', { file_path: page }))

    thenStepSync('通知が不足の一覧と 復旧の案内を含む', () => {
      expect(notice).toContain('The lint environment is incomplete (missing: node_modules/eslint, deck-lint.env.config.js / theme: ')
      expect(notice).toContain(RECOVERY_LINE)
    })
  })

  it.for(ESLINT_ENDINGS)('eslint の終わり方が $name なら、違反と言わずに lint しなかったことを返す', async ({ result, expected }) => {
    await explains('フックが呼ぶ `file_lint` の、`eslint` が異常終了した場合のテストです。時間切れやクラッシュなどで終了したときに、違反とは通知せず、実行しなかったことと終わり方に応じた理由を通知することを確認します。')
    const page = givenStepSync('eslint の起動が異常終了の結果に差し替えられ、ページが書かれている', () => {
      interceptSpawn('eslint.js', () => Promise.resolve(spawnResult(result)))
      return writePage(shared.project, 'cover.md', ['layout: plain', 'heading: 見出し'])
    })

    const notice = await whenStep('eslint が異常終了する状態で file_lint にページを渡す', () => callHook('file_lint', { file_path: page }))

    thenStepSync('eslint を実行しなかった通知が、見出しと終わり方に応じた理由の行を含む', () => {
      expect(notice?.split('\n', 1)[0]).toBe(`warning: eslint not run: ${page}`)
      expect(notice?.split('\n')).toContain(expected)
    })
  })

  it('slides.md の YAML の誤りでテーマを読み取れないと、宣言を読めないとは言わずに slides.md の修正を案内する', async () => {
    await explains('フックが呼ぶ `file_lint` の、`slides.md` からテーマを読み取れない場合のテストです。`title` の引用符が閉じていないときに、テーマの宣言の問題とは通知せず、`slides.md` の修正を案内することを確認します。')
    const project = await givenStep('Slidev のプロジェクトがある', () => createProjectDirectory(workDirectory('theme-unreadable'), 'talk'))
    const page = givenStepSync('slides.md の title の引用符が閉じておらず、ページが書かれている', () => {
      writeFile(path.join(project, 'slides.md'), '---\ntitle: "Sales\ntheme: acme\n---\n')
      return writePage(project, 'cover.md', ['layout: plain', 'heading: 見出し'])
    })

    const notice = await whenStep('ページを file_lint に渡す', () => callHook('file_lint', { file_path: page }))

    thenStepSync('通知が theme-unreadable の理由と slides.md の修正の案内を含む', () => {
      expect(notice).toContain('The theme could not be resolved (reason: theme-unreadable).')
      expect(notice).toContain('fix the YAML frontmatter of')
      expect(notice).not.toContain('The theme declaration could not be read')
    })
  })

  it('レイアウトの仕様に yaml の誤りがあると、テーマの宣言の問題とは言わずに、誤りのあるファイルを通知する', async () => {
    await explains('フックが呼ぶ `file_lint` の、レイアウトの仕様を読み取れない場合のテストです。`references/sales.yaml` に構文の誤りがあるときに、`invalid-reference` の理由とファイルのパスを通知することを確認します。')
    const project = await givenStep('Slidev のプロジェクトがある', () => createProjectDirectory(workDirectory('invalid-reference'), 'talk'))
    const page = givenStepSync('references/sales.yaml の引用符が閉じておらず、ページが書かれている', () => {
      writeFile(path.join(project, 'references', 'sales.yaml'), 'layout: sales\ndescription: "sales\n')
      return writePage(project, 'cover.md', ['layout: plain', 'heading: 見出し'])
    })

    const notice = await whenStep('ページを file_lint に渡す', () => callHook('file_lint', { file_path: page }))

    thenStepSync('通知が invalid-reference の理由とファイルのパスを含む', () => {
      expect(notice).toContain('The layout references could not be read (reason: invalid-reference).')
      expect(notice).toContain(path.join('references', 'sales.yaml'))
      expect(notice).not.toContain('The theme declaration could not be read')
    })
  })

  it('eslint が base path の外と判定すると、lint を飛ばしたことを返す', async () => {
    await explains('フックが呼ぶ `file_lint` の、`eslint` が対象をlint しなかった場合のテストです。`eslint` が基準のパスの外と判定したときに、lint を省略したことを通知することを確認します。')
    const page = givenStepSync('eslint が base path の外と答える状態で、ページが書かれている', () => {
      interceptSpawn('eslint.js', () => Promise.resolve(spawnResult({ stdout: 'File ignored because outside of base path.' })))
      return writePage(shared.project, 'cover.md', ['layout: plain', 'heading: 見出し'])
    })

    const notice = await whenStep('base path の外と判定されるページを file_lint に渡す', () => callHook('file_lint', { file_path: page }))

    thenStepSync('eslint を省略した通知が、見出しと説明を含む', () => {
      expect(notice?.split('\n', 1)[0]).toBe(`warning: eslint skipped: ${page}`)
      expect(notice).toContain('No lint ran, so violations in this file have not been detected.')
    })
  })

  it('eslint がファイルを検査の対象外にした警告だけを返すと、違反とせず空のオブジェクトを返す', async () => {
    await explains('フックが呼ぶ `file_lint` の、`eslint` の警告の扱いのテストです。`eslint` が位置 `0:0` の `File ignored` の警告だけを返した場合に、違反として通知しないことを確認します。')
    const page = givenStepSync('eslint が位置 0:0 の警告だけを返す状態で、ページが書かれている', () => {
      interceptSpawn('eslint.js', () => Promise.resolve(spawnResult({
        stdout: '\n/talk/pages/cover.md\n  0:0  warning  File ignored by default\n\n✖ 1 problem (0 errors, 1 warning)\n',
      })))
      return writePage(shared.project, 'cover.md', ['layout: plain', 'heading: 見出し'])
    })

    const notice = await whenStep('eslint が検査の対象外にするページを file_lint に渡す', () => callHook('file_lint', { file_path: page }))

    thenStepSync('検査の対象外の警告に通知が無い', () => {
      expect(notice).toBeUndefined()
    })
  })

  it('色を付ける環境変数があっても、eslint の違反を色の制御文字を含めずに知らせる', async () => {
    await explains('フックが呼ぶ `file_lint` の、環境変数 `FORCE_COLOR` がある場合のテストです。見出しが長すぎるページを渡した場合に、`eslint` の違反の通知に色の制御文字が含まれないことを確認します。')
    const page = givenStepSync('環境変数 FORCE_COLOR が設定され、見出しの長すぎるページが書かれている', () => {
      vi.stubEnv('FORCE_COLOR', '1')
      return writePage(shared.project, 'colored.md', ['layout: plain', `heading: ${LONG_HEADING}`])
    })

    const notice = await whenStep('見出しの長すぎるページを file_lint に渡す', () => callHook('file_lint', { file_path: page }))

    thenStepSync('通知が違反の位置と重大度を含み、制御文字を含まない', () => {
      expect(notice).toMatch(/^ +1:1 +error /m)
      expect(notice).not.toContain('\u{1B}')
    })
  })

  it('Slidev のプロジェクトの README は、eslint でなく文章の規則で調べる', async () => {
    await explains('フックが呼ぶ `file_lint` の、Slidev のプロジェクトの `README.md` の lint のテストです。`eslint` ではなく文章の規則で lint し、違反を `pecot-text-lint` の違反として通知することを確認します。')
    const readme = givenStepSync('git のリポジトリの外の Slidev のプロジェクトの README に誇張表現が書かれている', () => {
      outsideGit()
      return writeFile(path.join(shared.project, 'README.md'), `# 見出し\n\n${HYPE}\n`)
    })

    const notice = await whenStep('Slidev のプロジェクトの README を file_lint に渡す', () => callHook('file_lint', { file_path: readme }))

    thenStepSync('文章の違反の通知が見出しを含み、違反のない場合は通知が出ない', () => {
      expect(notice?.split('\n', 1)[0]).toBe(`warning: text lint violations: ${readme}`)
    })
  })

  it('git の外のファイルは、cwd の .textlintignore を読む', async () => {
    await explains('フックが呼ぶ `file_lint` の、`.textlintignore` の扱いのテストです。git のリポジトリの外のファイルを渡した場合に、`cwd` の `.textlintignore` で除外されたファイルをlint せず、通知を返さないことを確認します。')
    const { plain, spec } = givenStepSync('git の外に、.textlintignore と誇張表現の spec が書かれている', () => {
      outsideGit()
      const directory = workDirectory('plain')
      writeFile(path.join(directory, '.textlintignore'), 'specs/**\n')
      return { plain: directory, spec: writeFile(path.join(directory, 'specs', 'spec.md'), `# 見出し\n\n${HYPE}\n`) }
    })

    const notice = await whenStep('cwd を指定して、外した spec を file_lint に渡す', () => callHook('file_lint', { file_path: spec, cwd: plain }))

    thenStepSync('cwd の .textlintignore で外した spec に通知が無い', () => {
      expect(notice).toBeUndefined()
    })
  })

  it('pecot-text-lint が無いと、調べなかったことと 復旧の案内を返す', async () => {
    await explains('フックが呼ぶ `file_lint` の、`pecot-text-lint` が存在しない場合のテストです。実行ファイルが見つからないときに、lint を実行しなかったことと 復旧の案内を通知することを確認します。')
    const note = givenStepSync('pecot-text-lint を持たない空のプラグインルートに差し替えられ、文書が書かれている', () => {
      stubPluginRoot(workDirectory('empty-root'))
      return writeFile(workDirectory('missing-bin', 'note.md'), '# 見出し\n')
    })

    const notice = await whenStep('pecot-text-lint が無い状態で文書を file_lint に渡す', () => callHook('file_lint', { file_path: note }))

    thenStepSync('文章の確認をしなかった通知が、見出しと不足と 復旧の案内と末尾の文を含む', () => {
      const lines = notice?.split('\n') ?? []
      expect(lines[0]).toBe(`warning: text lint not run: ${note}`)
      expect(notice).toContain('pecot-text-lint is missing (')
      expect(notice).toContain(RECOVERY_LINE)
      expect(lines.at(-1)).toBe('  The writing rules were not applied to this file, so no violations were detected.')
    })
  })

  it.for([
    { name: 'exit 2', script: 'process.stderr.write("boom: 設定を読めない\\n"); process.exit(2)\n', expected: ['  pecot-text-lint failed (exit 2):', '  boom: 設定を読めない'] },
    { name: '出力の無い exit 1', script: 'process.exit(1)\n', expected: ['  pecot-text-lint failed (exit 1):'] },
  ])('pecot-text-lint が $name で終わると、違反と言わずに調べなかったことを返す', async ({ script, expected }) => {
    await explains('フックが呼ぶ `file_lint` の、`pecot-text-lint` が異常終了した場合のテストです。終了コードが 2 の場合と、出力のない終了コード 1 の場合に、違反とは通知せず、実行しなかったことと終了コードを通知することを確認します。')
    const note = givenStepSync('異常終了する pecot-text-lint の代わりの bin が置かれ、文書が書かれている', () => {
      outsideGit()
      stubTextLintBin(script)
      return writeFile(workDirectory('stub-exit', 'note.md'), '# 見出し\n')
    })

    const notice = await whenStep('pecot-text-lint が異常終了する状態で文書を file_lint に渡す', () => callHook('file_lint', { file_path: note }))

    thenStepSync('文章の確認をしなかった通知が、見出しと終了コードの行を含む', () => {
      expect(notice?.split('\n', 1)[0]).toBe(`warning: text lint not run: ${note}`)
      expect(notice?.split('\n')).toEqual(expect.arrayContaining(expected))
    })
  })

  it('pecot-text-lint が時間切れになると、20 秒を超えたことを返す', async () => {
    await explains('フックが呼ぶ `file_lint` の、`pecot-text-lint` の時間切れのテストです。実行が時間切れとなった場合に、20 秒を超えたことを通知することを確認します。')
    const note = givenStepSync('pecot-text-lint の起動が時間切れの結果に差し替えられ、文書が書かれている', () => {
      outsideGit()
      interceptSpawn('pecot-text-lint.js', () => Promise.resolve(spawnResult(TIMED_OUT)))
      return writeFile(workDirectory('timeout', 'note.md'), '# 見出し\n')
    })

    const notice = await whenStep('pecot-text-lint が時間切れになる状態で文書を file_lint に渡す', () => callHook('file_lint', { file_path: note }))

    thenStepSync('通知が 20 秒を超えた旨の行を含む', () => {
      expect(notice?.split('\n')).toContain('  pecot-text-lint timed out (over 20 seconds).')
    })
  })

  it('調べる途中で例外が起きても、失敗にせず調べなかったことを返す', async () => {
    await explains('フックが呼ぶ `file_lint` の、lint の途中で例外が発生した場合のテストです。失敗として返さず、lint を実行しなかったことと例外の内容を通知することを確認します。')
    const note = givenStepSync('pecot-text-lint の起動が例外を出す状態で、文書が書かれている', () => {
      outsideGit()
      interceptSpawn('pecot-text-lint.js', () => Promise.reject(new Error('spawn exploded')))
      return writeFile(workDirectory('exception', 'note.md'), '# 見出し\n')
    })

    const notice = await whenStep('起動が例外で失敗する file_lint に文書を渡す', () => callHook('file_lint', { file_path: note }))

    thenStepSync('文章の確認をしなかった通知が、見出しと例外の内容を含む', () => {
      expect(notice?.split('\n', 1)[0]).toBe(`warning: text lint not run: ${note}`)
      expect(notice).toContain('An unexpected error stopped the check: spawn exploded')
    })
  })

  it('空の file_path を渡すと、空のオブジェクトを返す', async () => {
    await explains('フックが呼ぶ `file_lint` の、入力の検証のテストです。`file_path` に空の文字列を渡した場合に、通知を返さないことを確認します。')

    const input = givenStepSync('callHook に渡す入力がある', () => ['file_lint', { file_path: '' }] satisfies Parameters<typeof callHook>)
    const notice = await whenStep('空の file_path を file_lint に渡す', async () => await callHook(...input))

    thenStepSync('空の file_path の lint に通知が無い', () => {
      expect(notice).toBeUndefined()
    })
  })
})

describe('file_validate', () => {
  it('category の無い yaml には、語彙の元と slide_sync の案内を添える', async () => {
    await explains('フックが呼ぶ `file_validate` の、`category` が存在しない yaml のテストです。必須の項目が不足している違反とともに、`layout_categories` の参照元と `slide_sync` の案内を通知することを確認します。')
    const noCategory = await givenStep('category を外す yaml を持つ Slidev のプロジェクトがある', () => createProjectDirectory(workDirectory('no-category'), 'talk'))
    const yaml = path.join(referencesDirectory(noCategory), 'plain.yaml')
    givenStepSync('plain.yaml から category の行が取り除かれている', () => {
      writeFile(yaml, readFileSync(yaml, 'utf8').split('\n').filter(line => !line.startsWith('category:')).join('\n'))
    })

    const notice = await whenStep('category の無い yaml を file_validate に渡す', () => callHook('file_validate', { file_path: yaml }))

    thenStepSync('通知が必須の項目の不足と語彙の参照元と slide_sync の案内を含む', () => {
      expect(notice).toContain('required property \'category\'')
      expect(notice).toContain('layout_categories')
      expect(notice).toContain('relinking node_modules with slide_sync (node_modules_only: true)')
    })
  })

  it.for([
    { name: '_template.yaml', file: 'node_modules/slidev-theme-pecotv-test-declared/references/_template.yaml' },
    { name: 'yaml でないファイル', file: 'node_modules/slidev-theme-pecotv-test-declared/references/notes.md' },
  ])('$name を渡すと、検証せずに空のオブジェクトを返す', async ({ file }) => {
    await explains('フックが呼ぶ `file_validate` の、検証の対象外のファイルのテストです。`_template.yaml` と、yaml でないファイルを渡した場合に、検証せず、通知を返さないことを確認します。')
    const target = givenStepSync('検証の対象外のファイルが Slidev のプロジェクトに書かれている', () =>
      writeFile(path.join(shared.project, file), '- title: x\n'))

    const notice = await whenStep('検証の対象外のファイルを file_validate に渡す', () => callHook('file_validate', { file_path: target }))

    thenStepSync('対象外のファイルに通知が無い', () => {
      expect(notice).toBeUndefined()
    })
  })

  it('テーマが node_modules に張られていなくても、名前に ref を含まないディレクトリの yaml では、空のオブジェクトを返す', async () => {
    await explains('フックが呼ぶ `file_validate` の、テーマが未リンクの場合のテストです。参照の yaml と無関係な `public/` の yaml を渡した場合に、通知を返さないことを確認します。')
    const unlinked = await givenStep('テーマのリンクを外す Slidev のプロジェクトがある', () => createProjectDirectory(workDirectory('validate-unlinked'), 'talk'))
    const yaml = givenStepSync('テーマのリンクが外れ、public/ に yaml が書かれている', () => {
      rmSync(path.join(unlinked, 'node_modules', THEME_PACKAGE), { force: true })
      return writeFile(path.join(unlinked, 'public', 'data.yaml'), '- title: x\n')
    })

    const notice = await whenStep('public/ の yaml を file_validate に渡す', () => callHook('file_validate', { file_path: yaml }))

    thenStepSync('参照の yaml でないファイルに通知が無い', () => {
      expect(notice).toBeUndefined()
    })
  })

  it('validator が無いと、検証しなかったことと 復旧の案内を返す', async () => {
    await explains('フックが呼ぶ `file_validate` の、実行環境が不完全な場合のテストです。検証用のスクリプトが存在しないときに、検証しなかったことと 復旧の案内を通知することを確認します。')
    const yaml = path.join(referencesDirectory(shared.project), 'plain.yaml')
    givenStepSync('検証用のスクリプトを持たない空のプラグインルートに差し替えられている', () => {
      stubPluginRoot(workDirectory('empty-root'))
    })

    const notice = await whenStep('検証環境が不完全なまま yaml を file_validate に渡す', () => callHook('file_validate', { file_path: yaml }))

    thenStepSync('通知が不足の一覧と 復旧の案内を含む', () => {
      expect(notice).toContain('The validation environment is incomplete (missing: assets/slidev/scripts/eslint/validate-references/dist/index.js')
      expect(notice).toContain(RECOVERY_LINE)
    })
  })

  it('validator が時間切れになると、30 秒を超えたことを返す', async () => {
    await explains('フックが呼ぶ `file_validate` の、時間切れのテストです。検証が時間切れとなった場合に、30 秒を超えたことを通知することを確認します。')
    const yaml = path.join(referencesDirectory(shared.project), 'plain.yaml')
    givenStepSync('validator の起動が時間切れの結果に差し替えられている', () => {
      interceptSpawn('index.js', () => Promise.resolve(spawnResult(TIMED_OUT)))
    })

    const notice = await whenStep('validator が時間切れになる状態で yaml を file_validate に渡す', () => callHook('file_validate', { file_path: yaml }))

    thenStepSync('通知が 30 秒を超えた旨の行を含む', () => {
      expect(notice?.split('\n')).toContain('  The validator timed out (over 30 seconds).')
    })
  })

  it('空の file_path を渡すと、空のオブジェクトを返す', async () => {
    await explains('フックが呼ぶ `file_validate` の、入力の検証のテストです。`file_path` に空の文字列を渡した場合に、通知を返さないことを確認します。')

    const input = givenStepSync('callHook に渡す入力がある', () => ['file_validate', { file_path: '' }] satisfies Parameters<typeof callHook>)
    const notice = await whenStep('空の file_path を file_validate に渡す', async () => await callHook(...input))

    thenStepSync('空の file_path の検証に通知が無い', () => {
      expect(notice).toBeUndefined()
    })
  })
})

// 規約を返す振る舞いは、features/file_brief.feature のシナリオが確かめる。
describe('file_brief', () => {
  it('パスを含む layout を渡すと、空のオブジェクトを返す', async () => {
    await explains('フックが呼ぶ `file_brief` の、規約を通知しない場合のテストです。`layout` に `../plain` のようなパスを書いた場合に、通知を返さないことを確認します。')
    const page = givenStepSync('layout がパスのページが Slidev のプロジェクトに書かれている', () =>
      writePage(shared.project, 'path-layout.md', ['layout: ../plain']))

    const notice = await whenStep('layout がパスのページを file_brief に渡す', () => callHook('file_brief', { file_path: page }))

    thenStepSync('layout がパスのページに通知が無い', () => {
      expect(notice).toBeUndefined()
    })
  })

  it('Slidev のプロジェクトの README を渡すと、空のオブジェクトを返す', async () => {
    await explains('フックが呼ぶ `file_brief` の、規約を通知しない場合のテストです。Slidev のプロジェクトの `README.md` を渡した場合に、通知を返さないことを確認します。')
    const input = givenStepSync('callHook に渡す入力がある', () => ['file_brief', { file_path: path.join(shared.project, 'README.md') }] satisfies Parameters<typeof callHook>)

    const notice = await whenStep('Slidev のプロジェクトの README を file_brief に渡す', async () => await callHook(...input))

    thenStepSync('README に通知が無い', () => {
      expect(notice).toBeUndefined()
    })
  })

  it('空の file_path を渡すと、空のオブジェクトを返す', async () => {
    await explains('フックが呼ぶ `file_brief` の、入力の検証のテストです。`file_path` に空の文字列を渡した場合に、通知を返さないことを確認します。')
    const input = givenStepSync('callHook に渡す入力がある', () => ['file_brief', { file_path: '' }] satisfies Parameters<typeof callHook>)

    const notice = await whenStep('空の file_path を file_brief に渡す', async () => await callHook(...input))

    thenStepSync('空の file_path の規約に通知が無い', () => {
      expect(notice).toBeUndefined()
    })
  })

  it('参照の yaml を読み込めないと、yaml のパスと理由を返す', async () => {
    await explains('フックが呼ぶ `file_brief` の、規約を取得できない場合のテストです。参照の yaml と同じ名前のディレクトリがあるときに、yaml のパスと読み込みに失敗した理由を通知することを確認します。')
    const yaml = path.join(shared.project, 'references', 'unreadable.yaml')
    const page = givenStepSync('Slidev のプロジェクトに、参照の yaml と同じ名前のディレクトリと、その layout のページがある', () => {
      mkdirSync(yaml, { recursive: true })
      return writePage(shared.project, 'unreadable.md', ['layout: unreadable'])
    })

    const notice = await whenStep('yaml を読み込めない layout のページを file_brief に渡す', () => callHook('file_brief', { file_path: page }))

    thenStepSync('通知が、見出しと yaml のパスと EISDIR を含む', () => {
      expect(notice?.split('\n', 1)[0]).toBe(`warning: layout conventions not provided: ${page}`)
      expect(notice).toContain(`The reference yaml could not be read (${yaml}): EISDIR`)
    })
  })

  it('参照の yaml がフロー形式だと、書き方の案内を返す', async () => {
    await explains('フックが呼ぶ `file_brief` の、規約を取得できない場合のテストです。参照の yaml の全体が `{ }` のフロー形式で書かれているときに、1 行に 1 つのキーを書く案内を通知することを確認します。')
    const page = givenStepSync('Slidev のプロジェクトに、フロー形式の参照の yaml と、その layout のページが書かれている', () => {
      writeFile(path.join(shared.project, 'references', 'flow.yaml'), '{ layout: flow, best_practices: [項目] }\n')
      return writePage(shared.project, 'flow.md', ['layout: flow'])
    })

    const notice = await whenStep('フロー形式の yaml の layout のページを file_brief に渡す', () => callHook('file_brief', { file_path: page }))

    thenStepSync('通知が、書き方の案内を含む', () => {
      expect(notice).toContain('write one key per line')
    })
  })

  it('同梱の _shared が無いと、復旧の案内を返す', async () => {
    await explains('フックが呼ぶ `file_brief` の、実行環境が不完全な場合のテストです。ページを解析する同梱のモジュールが無いときに、規約を取得できないことと復旧の案内を通知することを確認します。')
    const page = givenStepSync('_shared を持たない空のプラグインルートに差し替えられ、ページが書かれている', () => {
      stubPluginRoot(workDirectory('empty-root'))
      return writePage(shared.project, 'cover.md', ['layout: plain'])
    })

    const notice = await whenStep('_shared が無い状態でページを file_brief に渡す', () => callHook('file_brief', { file_path: page }))

    thenStepSync('通知が、見出しと復旧の案内を含む', () => {
      expect(notice?.split('\n', 1)[0]).toBe(`warning: layout conventions not provided: ${page}`)
      expect(notice).toContain(RECOVERY_LINE)
    })
  })

  it.for([
    { name: 'テーマの指定が無いとき', theme: undefined, frontmatter: ['layout: plain'], isNoticed: false },
    { name: 'テーマが none のとき', theme: 'none', frontmatter: ['layout: plain'], isNoticed: false },
    { name: 'テーマをパスで指定したとき', theme: './theme', frontmatter: ['layout: plain'], isNoticed: true },
    { name: 'テーマをパスで指定し、ページに layout が無いとき', theme: './theme', frontmatter: ['heading: 見出し'], isNoticed: false },
  ])('$name、規約を取得できない通知の有無は $isNoticed になる', async ({ theme, frontmatter, isNoticed }) => {
    await explains('フックが呼ぶ `file_brief` の、テーマを使用できない場合のテストです。テーマの指定が無いページと `layout` の無いページでは通知を返さず、使用できない指定のときだけ理由を通知することを確認します。')
    const page = givenStepSync('slides.md のテーマの指定だけが異なる Slidev のプロジェクトに、ページが書かれている', () => {
      const project = workDirectory('theme-field', String(Math.random()).slice(2))
      writeFile(path.join(project, 'slides.md'), ['---', ...(theme === undefined ? [] : [`theme: ${theme}`]), 'title: 資料', '---', ''].join('\n'))
      return writePage(project, 'cover.md', frontmatter)
    })

    const notice = await whenStep('ページを file_brief に渡す', () => callHook('file_brief', { file_path: page }))

    thenStepSync('通知の有無が、期待した値と一致する', () => {
      expect({ isNoticed: notice !== undefined, hasReason: notice?.includes('(reason: theme-none)') ?? false }).toEqual({ isNoticed, hasReason: isNoticed })
    })
  })
})
