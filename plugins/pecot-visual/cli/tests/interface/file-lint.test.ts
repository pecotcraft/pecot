/**
@module-tag component-integration
*/
// フックが呼ぶ file_lint の応答のテスト。eslint・pecot-text-lint は実物を動かし、時間切れ・異常終了・例外だけ spawnPromise で作る。

/* eslint-disable security/detect-non-literal-fs-filename -- 一時ディレクトリの組み立てだけ */
import { mkdirSync, rmSync, symlinkSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import type { SpawnResult } from '../../src/domain/_shared/spawn-result.js'
import type * as Process from '../../src/infra/_shared/process.js'
import { fileLintTool } from '../../src/mcp/tools/file-lint.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { RECOVERY_LINE, useFileTool, writeFile, writePage } from '../_helpers/file-tools.js'
import { stubPluginRoot } from '../_helpers/plugin-root-stub.js'
import { createProjectDirectory } from '../_helpers/project-directory.js'
import { interceptSpawn, outsideGit, restoreSpawnAfterEach, spawnResult, TIMED_OUT } from '../_helpers/spawn-intercept.js'
import { givenStep, givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'

testFeature('PV-MCP-FILE_LINT')

vi.mock('../../src/infra/_shared/plugin-root.js', async (importOriginal) => {
  const { pluginRootMock } = await import('../_helpers/plugin-root-stub.js')
  return await pluginRootMock(importOriginal)
})

vi.mock('../../src/infra/_shared/process.js', async (importOriginal) => {
  const actual = await importOriginal<typeof Process>()
  return { ...actual, spawnPromise: vi.fn(actual.spawnPromise) }
})

const { workDirectory, shared, callHook } = useFileTool(fileLintTool)
restoreSpawnAfterEach()

const LONG_HEADING = 'これはとても長い見出しで二十文字を超えてしまう例です'
// 違反文は literal で持たず、語を分けて組み立てる（文章規則の lint が、このファイルを止めないようにする）。
const HYPE = ['ゲーム', 'チェンジャー', 'となる基盤です。'].join('')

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
