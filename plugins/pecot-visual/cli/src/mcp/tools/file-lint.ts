// MCP ツール file_lint。
// ToolCallContext.signal（AbortSignal）は readonly にできない。
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types */

import path from 'node:path'

import type { CallToolResult } from '@modelcontextprotocol/server'

import { executeSlideTheme } from '../../commands/slidev-project/theme.js'
import type { SpawnResult } from '../../domain/_shared/spawn-result.js'
import type { DeckLintInput } from '../../domain/slidev-theme/deck-lint-input.js'
import { themeErrorReason } from '../../domain/slidev-theme/error-reason.js'
import { resolvePluginRoot } from '../../infra/_shared/plugin-root.js'
import { spawnPromise } from '../../infra/_shared/process.js'
import { resolveEslintBin } from '../../infra/slidev-project/eslint-runner.js'
import { NodeThemeFiles } from '../../infra/slidev-theme/fs.js'
import type { ToolCallContext, ToolDefinition } from '../server.js'
import {
  assetsDirectory,
  capContext,
  combinedOutput,
  type EditedFile,
  exitLabel,
  type FileInput,
  fileTool,
  guarded,
  headLines,
  HOOK_NOTE,
  hookMessage,
  hookResult,
  isDirectory,
  isFile,
  isPagesMarkdown,
  locateFile,
  physicalPath,
  RECOVERY_LINE,
  themeFailureLine,
  withNote,
} from './_file.js'
import { formatError } from './_shared.js'

// 文脈の上限は UTF-8 のバイト数。
const CONTEXT_MAX_ESLINT = 3500
const CONTEXT_MAX_TEXT_LINT = 3000

const ESLINT_TIMEOUT_MS = 30_000
const TEXT_LINT_TIMEOUT_MS = 20_000
const GIT_TIMEOUT_MS = 10_000

const CRASH_BANNER = 'Oops! Something went wrong'

// deck lint の対象。text lint は二重に報告しないよう、ここを飛ばす。
function isDeckLintTarget(relative: string | undefined): boolean {
  return isPagesMarkdown(relative) || relative === 'slides.md'
}

type ThemeLint = { readonly ok: true, readonly lint: DeckLintInput, readonly directory: string }
  | { readonly ok: false, readonly reason: string | undefined, readonly detail: string }

async function readThemeLint(projectRoot: string): Promise<ThemeLint> {
  try {
    const { data, lint } = await executeSlideTheme({ dir: projectRoot }, { files: new NodeThemeFiles() })
    return { ok: true, lint, directory: data.theme.directory }
  }
  catch (error: unknown) {
    return { ok: false, reason: themeErrorReason(error), detail: formatError(error) }
  }
}

const ESLINT_VIOLATION = /^\s+\d+:\d+\s/

// eslint は、検査の対象外のファイルも位置 0:0 の warning の行で知らせる。
function hasEslintViolation(output: string): boolean {
  return output.split('\n').some(line => ESLINT_VIOLATION.test(line) && !/^\s+0:0\s.*File ignored/.test(line))
}

function eslintViolations(filePath: string, output: string): CallToolResult {
  const capped = capContext(CONTEXT_MAX_ESLINT, ESLINT_VIOLATION, 'violations', output.replace(/^\s*\n/, ''))
  return hookResult(hookMessage('warning', `eslint violations: ${filePath}\n\n${capped.body}\n\n`
    + `The output above lists the eslint violations in this file.${withNote(capped)}`))
}

async function lintWithEslint(file: Readonly<EditedFile>, projectRoot: string, relative: string, call: Readonly<ToolCallContext>): Promise<CallToolResult> {
  const notify = (reason: string): CallToolResult => hookResult(hookMessage('warning',
    `eslint not run: ${file.filePath}\n${reason}\nNo eslint result exists for this file, so violations have not been detected.`))
  return guarded(notify, async () => {
    const assets = assetsDirectory()
    const theme = await readThemeLint(projectRoot)
    let eslintBin: string | undefined
    try {
      eslintBin = resolveEslintBin(assets)
    }
    catch {
      eslintBin = undefined
    }
    const deckLintConfig = path.join(assets, 'deck-lint.env.config.js')
    const missing = [
      ...(eslintBin === undefined || !isFile(eslintBin) ? ['node_modules/eslint'] : []),
      ...(isFile(deckLintConfig) ? [] : ['deck-lint.env.config.js']),
    ]
    if (eslintBin === undefined || missing.length > 0) {
      const themeDirectory = theme.ok ? theme.directory : 'unresolved'
      return notify(`The lint environment is incomplete (missing: ${missing.join(', ')} / theme: ${themeDirectory}).\n${RECOVERY_LINE}`)
    }
    if (!theme.ok) return notify(themeFailureLine(theme, true))

    // 相対パスを物理の cwd で渡す。絶対パスだと symlink をまたいだときに base path の外と判定される。
    const result = await spawnPromise(process.execPath, [eslintBin, '--no-fix', '--no-color', '--config', deckLintConfig, relative], {
      cwd: physicalPath(projectRoot),
      // interface-env: none
      env: { ...process.env, PECOTV_DECK_LINT: JSON.stringify(theme.lint) },
      timeoutMs: ESLINT_TIMEOUT_MS,
      signal: call.signal,
    })
    const output = combinedOutput(result)

    if (!result.timedOut && result.exitCode === 0) {
      if (output.includes('outside of base path')) {
        return hookResult(hookMessage('warning', `eslint skipped: ${file.filePath}\n\n`
          + `eslint did not lint the file because it judged the file to be outside its base path (Slidev project root: ${projectRoot} / eslint argument: ${relative}). `
          + 'No lint ran, so violations in this file have not been detected.'))
      }
      if (output.includes('no matching configuration')) {
        return notify(`eslint judged the file to be outside its configuration (eslint argument: ${relative} / Slidev project root: ${projectRoot}). `
          + 'The path is a lint target, so the eslint config may be inconsistent.')
      }
      // 重大度が warn の違反だけなら eslint は 0 で終わる。node の警告などの未知の出力は、違反として報告しない。
      return hasEslintViolation(output) ? eslintViolations(file.filePath, output) : hookResult()
    }

    const isCrashed = output.includes(CRASH_BANNER)
    if (!isCrashed && output !== '' && result.exitCode === 1 && !result.timedOut) {
      return eslintViolations(file.filePath, output)
    }

    const head = headLines(output)
    return notify(`${eslintFailureReason(result, isCrashed)}.${head === '' ? '' : `\neslint output: ${head}`}`)
  })
}

function eslintFailureReason(result: Readonly<SpawnResult>, isCrashed: boolean): string {
  if (isCrashed) return `eslint crashed (exit ${exitLabel(result)} / config resolution failure, plugin load failure, etc.)`
  if (result.timedOut) return 'eslint timed out (over 30 seconds)'
  if (result.exitCode === 2) return 'eslint exited with a fatal error (exit 2 / config resolution failure, etc.)'
  return `eslint exited abnormally (exit ${exitLabel(result)})`
}

async function repositoryRoot(directory: string): Promise<string | undefined> {
  if (!isDirectory(directory)) return undefined
  const result = await spawnPromise('git', ['-C', directory, 'rev-parse', '--show-toplevel'], { timeoutMs: GIT_TIMEOUT_MS })
  const top = result.stdout.trim()
  return top !== '' && result.exitCode === 0 ? top : undefined
}

function textLintBin(): string {
  return path.join(resolvePluginRoot(), 'vendor', 'text-rules', 'dist', 'bin', 'pecot-text-lint.js')
}

async function lintWithTextRules(file: Readonly<EditedFile>, cwd: string | undefined, call: Readonly<ToolCallContext>): Promise<CallToolResult> {
  const notify = (reason: string): CallToolResult => hookResult(hookMessage('warning',
    `text lint not run: ${file.filePath}\n${reason}\nThe writing rules were not applied to this file, so no violations were detected.`))
  return guarded(notify, async () => {
    const bin = textLintBin()
    if (!isFile(bin)) return notify(`pecot-text-lint is missing (${bin}).\n${RECOVERY_LINE}`)

    // bin は作業ディレクトリの .textlintignore を読むので、ファイルの属するリポのルートで動かす。
    const runDirectory = await repositoryRoot(file.directory) ?? cwd
    const result = await spawnPromise(process.execPath, [bin, file.filePath], {
      ...(runDirectory !== undefined && isDirectory(runDirectory) && { cwd: runDirectory }),
      timeoutMs: TEXT_LINT_TIMEOUT_MS,
      signal: call.signal,
    })
    if (!result.timedOut && result.exitCode === 0) return hookResult()

    const output = result.stdout.replace(/\n+$/, '')
    if (output !== '' && result.exitCode === 1 && !result.timedOut) {
      const capped = capContext(CONTEXT_MAX_TEXT_LINT, /./, 'violations', output)
      return hookResult(hookMessage('warning', `text lint violations: ${file.filePath}\n\n${capped.body}\n\n`
        + `The text above does not satisfy the writing rules. The rules stay enabled.${withNote(capped)}`))
    }
    if (result.timedOut) return notify('pecot-text-lint timed out (over 20 seconds).')
    const stderrHead = headLines(result.stderr.replace(/\n+$/, ''))
    return notify(`pecot-text-lint failed (exit ${exitLabel(result)}):${stderrHead === '' ? '' : `\n${stderrHead}`}`)
  })
}

async function lintFile(input: Readonly<FileInput>, call: Readonly<ToolCallContext>): Promise<CallToolResult> {
  const file = locateFile(input)
  if (file === undefined) return hookResult()
  if (file.projectRoot !== undefined && file.relative !== undefined && isDeckLintTarget(file.relative)) {
    return lintWithEslint(file, file.projectRoot, file.relative, call)
  }
  return lintWithTextRules(file, input.cwd, call)
}

/**
編集したファイルの lint。Slidev のプロジェクトの pages/**\/*.md と slides.md はテーマの規則の eslint、それ以外は文章規則。
*/
export const fileLintTool: ToolDefinition = fileTool(
  'file_lint',
  'Lint edited file',
  'Lints a file that was just written or edited. Slide pages and slides.md in a Slidev project are linted with the theme rules (eslint); '
  + 'other files are checked with the writing rules (pecot-text-lint) from the root of their git repository. ' + HOOK_NOTE,
  lintFile,
)
