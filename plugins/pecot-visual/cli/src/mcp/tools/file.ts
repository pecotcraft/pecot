// PostToolUse の mcp_tool フックが呼ぶ 3 ツール（file_lint・file_validate・file_brief）。
// 結果は command フックの stdout と同じに読まれるので、text は JSON のオブジェクト 1 つにし、isError を付けない。
/* eslint-disable security/detect-non-literal-fs-filename -- 編集されたファイルと、プラグインの同梱物のパスだけを扱う */
// ToolCallContext.signal（AbortSignal）は readonly にできない。
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types */

import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import type { CallToolResult } from '@modelcontextprotocol/server'
import { isMap, isScalar, parseDocument } from 'yaml'
import { z } from 'zod'

import { executeSlideTheme } from '../../commands/slidev-project/theme.js'
import { isRecord } from '../../domain/_shared/json.js'
import type { SpawnResult } from '../../domain/_shared/spawn-result.js'
import { readThemeDeclaration } from '../../domain/slidev-theme/declaration.js'
import type { DeckLintInput } from '../../domain/slidev-theme/deck-lint-input.js'
import { themeErrorReason } from '../../domain/slidev-theme/error-reason.js'
import { referencesDirectoriesOf } from '../../domain/slidev-theme/references.js'
import { findProjectThemeDependency, resolveProjectTheme } from '../../domain/slidev-theme/project-theme.js'
import { DEPENDENCY_RECOVERY_HINT } from '../../infra/_shared/dependency-root.js'
import { resolvePluginRoot, themeGuidePath } from '../../infra/_shared/plugin-root.js'
import { spawnPromise } from '../../infra/_shared/process.js'
import { resolveEslintBin } from '../../infra/slidev-project/eslint-runner.js'
import { NodeThemeFiles } from '../../infra/slidev-theme/fs.js'
import type { ToolCallContext, ToolDefinition } from '../server.js'
import { formatError } from './_shared.js'

// 文脈の上限は UTF-8 のバイト数。
const CONTEXT_MAX_LAYOUT = 3500
const CONTEXT_MAX_ESLINT = 3500
const CONTEXT_MAX_TEXT_LINT = 3000
const CONTEXT_MAX_REFERENCES = 3000

const ESLINT_TIMEOUT_MS = 30_000
const TEXT_LINT_TIMEOUT_MS = 20_000
const VALIDATOR_TIMEOUT_MS = 30_000
const GIT_TIMEOUT_MS = 10_000

const TIMEOUT_EXIT_CODE = 124
const CRASH_BANNER = 'Oops! Something went wrong'
const RECOVERY_LINE = `To restore it, ${DEPENDENCY_RECOVERY_HINT}.`
const UNLINKED_RECOVERY_LINE = 'Relinking node_modules with slide_sync (node_modules_only: true) restores it.'
const LAYOUT_SECTION_KEYS: ReadonlySet<unknown> = new Set(['status', 'best_practices', 'anti_patterns'])

const fileInput = z.object({
  file_path: z.string().describe('Absolute path of the file that was written or edited (the hook passes tool_input.file_path)'),
  cwd: z.string().optional().describe('Working directory of the session. Text rules for a file outside a git repository read .textlintignore from here'),
})

const fileOutput = z.object({
  hookSpecificOutput: z.strictObject({
    hookEventName: z.literal('PostToolUse'),
    additionalContext: z.string().describe('Notice passed to the agent'),
  }).optional().describe('Present only when there is something to tell the agent'),
})

type FileInput = z.infer<typeof fileInput>

interface HookOutput {
  readonly hookSpecificOutput?: { readonly hookEventName: 'PostToolUse', readonly additionalContext: string }
}

/**
返すオブジェクトを text 1 ブロックと structuredContent の両方に載せる。
*/
function hookResult(additionalContext?: string): CallToolResult {
  const output: HookOutput = additionalContext === undefined
    ? {}
    : { hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext } }
  return { content: [{ type: 'text', text: JSON.stringify(output) }], structuredContent: { ...output } }
}

/**
1 行目に `<kind>: `、2 行目以降に空白 2 つを付ける。空行は空のまま残す。
*/
export function hookMessage(kind: 'warning', text: string): string {
  return text.replace(/\n+$/, '').split('\n')
    .map((line, index) => (index === 0 ? `${kind}: ${line}` : (line === '' ? '' : `  ${line}`)))
    .join('\n')
}

interface CappedContext {
  readonly body: string
  // 切ったときだけ "Truncated at ..." の 1 行
  readonly note: string
}

/**
本文を UTF-8 のバイト数で行単位に切る。切ったら、残りの行のうち `item` に合う数を note に書く。
*/
export function capContext(max: number, item: RegExp, unit: string, text: string): CappedContext {
  const lines = text.replace(/\n+$/, '').split('\n')
  let size = 0
  let cut: number | undefined
  for (const [index, line] of lines.entries()) {
    const cost = Buffer.byteLength(line) + (index === 0 ? 0 : 1)
    if (size + cost > max) {
      cut = index
      break
    }
    size += cost
  }
  if (cut === undefined) return { body: lines.join('\n'), note: '' }
  const rest = lines.slice(Math.max(cut, 1)).filter(line => item.test(line)).length
  const body = cut === 0 ? headWithinBytes(lines[0] ?? '', max) : lines.slice(0, cut).join('\n')
  return { body, note: `Truncated at ${String(max)} bytes: ${String(rest)} more ${unit} not shown.` }
}

function headWithinBytes(line: string, max: number): string {
  let head = ''
  for (const character of line) {
    if (Buffer.byteLength(head + character) > max) break
    head += character
  }
  return head
}

function withNote(capped: Readonly<CappedContext>): string {
  return capped.note === '' ? '' : `\n${capped.note}`
}

/**
編集されたファイルの位置。dir は論理パス（symlink を解かない）。
*/
interface EditedFile {
  readonly filePath: string
  readonly directory: string
  readonly projectRoot: string | undefined
  // projectRoot からの相対パス。Slidev のプロジェクトの外なら undefined
  readonly relative: string | undefined
}

function isDirectory(target: string): boolean {
  try {
    return statSync(target).isDirectory()
  }
  catch {
    return false
  }
}

function isFile(target: string): boolean {
  try {
    return statSync(target).isFile()
  }
  catch {
    return false
  }
}

/**
`slides.md` と `pages/` を持つ最も近い上の dir。論理パスで遡る（pages/ が Slidev のプロジェクトの外への symlink でも見失わない）。
*/
export function findProjectRoot(directory: string): string | undefined {
  let current = directory
  while (current !== '' && current !== path.dirname(current)) {
    if (isFile(path.join(current, 'slides.md')) && isDirectory(path.join(current, 'pages'))) return current
    current = path.dirname(current)
  }
  return undefined
}

function locateFile(input: Readonly<FileInput>): EditedFile | undefined {
  if (input.file_path === '') return undefined
  const filePath = path.resolve(input.cwd ?? process.cwd(), input.file_path)
  const directory = path.dirname(filePath)
  const projectRoot = isDirectory(directory) ? findProjectRoot(directory) : undefined
  const relative = projectRoot === undefined
    ? undefined
    : [path.relative(projectRoot, directory), path.basename(filePath)].filter(part => part !== '').join('/')
  return { filePath, directory, projectRoot, relative }
}

function isPagesMarkdown(relative: string | undefined): boolean {
  return relative?.startsWith('pages/') === true && relative.endsWith('.md')
}

// deck lint の対象。text lint は二重に報告しないよう、ここを飛ばす。
function isDeckLintTarget(relative: string | undefined): boolean {
  return isPagesMarkdown(relative) || relative === 'slides.md'
}

function physicalPath(target: string): string {
  try {
    return realpathSync(target)
  }
  catch {
    return target
  }
}

function assetsDirectory(): string {
  return physicalPath(path.join(resolvePluginRoot(), 'assets', 'slidev'))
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

/**
テーマを読めなかった理由の文。eslint は、theme-unlinked・theme-none・theme-unreadable・invalid-reference 以外の理由を「宣言を読めない」と書く。
*/
function themeFailureLine(theme: Readonly<{ reason: string | undefined, detail: string }>, isDeclarationWording = false): string {
  if (theme.reason === 'theme-unlinked') {
    return `The theme could not be resolved (reason: theme-unlinked). ${theme.detail}\n${UNLINKED_RECOVERY_LINE}`
  }
  if (theme.reason === undefined) return `The theme declaration could not be fetched (${theme.detail}).`
  if (theme.reason === 'invalid-reference') return `The layout references could not be read (reason: invalid-reference). ${theme.detail}`
  if (isDeclarationWording && theme.reason !== 'theme-none' && theme.reason !== 'theme-unreadable') {
    return `The theme declaration could not be read (reason: ${theme.reason}). ${theme.detail}`
  }
  return `The theme could not be resolved (reason: ${theme.reason}). ${theme.detail}`
}

function exitLabel(result: Readonly<SpawnResult>): string {
  if (result.timedOut) return String(TIMEOUT_EXIT_CODE)
  return result.exitCode === null ? `signal ${result.signal ?? 'unknown'}` : String(result.exitCode)
}

function combinedOutput(result: Readonly<SpawnResult>): string {
  return [result.stdout, result.stderr].filter(text => text !== '').join('\n').replace(/\n+$/, '')
}

function headLines(text: string): string {
  return text.split('\n').slice(0, 10).join('\n')
}

async function guarded(notify: (reason: string) => CallToolResult, run: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await run()
  }
  catch (error: unknown) {
    return notify(`An unexpected error stopped the check: ${formatError(error)}`)
  }
}

// --- file_lint ---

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

// --- file_validate ---

type ReferencesLocation = { readonly ok: true, readonly directories: readonly string[] }
  | { readonly ok: false, readonly reason: string | undefined, readonly detail: string }

/**
参照の dir の一覧を、テーマの宣言だけから求める。参照の YAML は読まない（構文の誤りは validator が違反として報告する）。
*/
async function locateReferences(projectRoot: string): Promise<ReferencesLocation> {
  try {
    const files = new NodeThemeFiles()
    const theme = await resolveProjectTheme(files, projectRoot)
    const { declaration } = await readThemeDeclaration(files, theme.directory, themeGuidePath())
    const directories = referencesDirectoriesOf({
      themeRoot: theme.directory,
      projectDirectory: projectRoot,
      referencesDirectory: declaration.layouts.references,
    })
    return { ok: true, directories }
  }
  catch (error: unknown) {
    return { ok: false, reason: themeErrorReason(error), detail: formatError(error) }
  }
}

const VALIDATOR_FOOTER = /^\d+ files checked, \d+ error\(s\) found\.$/

async function validateFile(input: Readonly<FileInput>, call: Readonly<ToolCallContext>): Promise<CallToolResult> {
  const file = locateFile(input)
  if (file === undefined || !/\.ya?ml$/.test(file.filePath)) return hookResult()
  const baseName = path.basename(file.filePath)
  // validator が飛ばすファイル。検証されないのが正しい。
  if (baseName === '_template.yaml') return hookResult()
  const { projectRoot } = file
  if (projectRoot === undefined) return hookResult()

  const notify = (reason: string): CallToolResult => hookResult(hookMessage('warning',
    `references validation not run: ${file.filePath}\n${reason}\nNo validation ran for this file, so violations have not been detected.`))
  return guarded(notify, async () => {
    const references = await locateReferences(projectRoot)
    if (!references.ok) {
      // 参照の dir が分からないので、パスに "ref" を含むときだけ知らせる（public/ などの yaml でテーマの知らせを出さない）。
      return /[Rr]ef/.test(path.relative(projectRoot, file.directory)) ? notify(themeFailureLine(references)) : hookResult()
    }

    const physicalDirectory = physicalPath(file.directory)
    if (references.directories.every(directory => physicalPath(directory) !== physicalDirectory)) return hookResult()

    const assets = assetsDirectory()
    const validator = path.join(assets, 'scripts', 'eslint', 'validate-references', 'dist', 'index.js')
    if (!isFile(validator)) {
      return notify('The validation environment is incomplete (missing: assets/slidev/scripts/eslint/validate-references/dist/index.js '
        + `/ assets: ${assets}).\n${RECOVERY_LINE}`)
    }

    // validator は argv[1] と import.meta.url を比べて自己実行を判定するので、物理パスで渡す。
    const result = await spawnPromise(process.execPath, [
      physicalPath(validator),
      '--dir',
      physicalDirectory,
      ...references.directories.flatMap(directory => ['--include-dir', directory]),
    ], {
      cwd: physicalPath(projectRoot),
      timeoutMs: VALIDATOR_TIMEOUT_MS,
      signal: call.signal,
    })
    const output = combinedOutput(result)
    const lines = output.split('\n')
    const footer = lines.findLast(line => VALIDATOR_FOOTER.test(line))
    // validator は参照の dir の直下の *.yaml だけを読む。完走しても、編集したファイルを含まないことがある。
    const isFileChecked = lines.includes(`  ✓ ${baseName}`) || lines.includes(`  ✗ ${baseName}`)

    if (!result.timedOut && result.exitCode === 0) {
      if (footer === undefined) {
        return notify(`The validator exited with 0 but printed no completion footer (validator: ${validator}). The validation may not have run.`)
      }
      if (!isFileChecked) {
        return notify(`The validator completed (${footer}), but ${baseName} is not among the validated files. `
          + 'The validator reads only *.yaml directly under the references dir (*.yml and subdirectories are excluded).')
      }
      return hookResult()
    }

    if (footer !== undefined && result.exitCode === 1 && !result.timedOut) {
      const attribution = isFileChecked
        ? ''
        : `\n${baseName} itself is not among the validated files (the validator reads only *.yaml directly under the references dir).`
      const categoryHint = output.includes('required property \'category\'')
        ? '\nA layout yaml without `category` takes an id from `layout_categories` in `_common.yaml`. '
        + 'Right after a theme update, relinking node_modules with slide_sync (node_modules_only: true) refreshes that vocabulary.'
        : ''
      const capped = capContext(CONTEXT_MAX_REFERENCES, /^ {4}\[/, 'violations', output)
      return hookResult(hookMessage('warning', `references schema violations: ${footer}\n`
        + `This is the validation result for the whole references directory (edited file: ${file.filePath}).${attribution}\n\n`
        + `${capped.body}\n\nThe output above lists the schema violations.${categoryHint}${withNote(capped)}`))
    }

    const head = headLines(output)
    return notify(`${validatorFailureReason(result, output)}.${head === '' ? '' : `\nvalidator output: ${head}`}`)
  })
}

function validatorFailureReason(result: Readonly<SpawnResult>, output: string): string {
  if (result.timedOut) return 'The validator timed out (over 30 seconds)'
  if (result.exitCode !== 1) return `The validator exited abnormally (exit ${exitLabel(result)})`
  return output === ''
    ? 'The validator exited abnormally without output (exit 1 / failed cd to the Slidev project root, etc.)'
    : 'The validator crashed (exit 1 / no completion footer: broken dist, module resolution failure, missing target dir, etc.)'
}

// --- file_brief ---

interface SharedReferenceModule {
  readonly extractFrontmatterText: (text: string) => string | null
  readonly parseFrontmatter: (text: string) => unknown
  readonly findFrontmatterError: (text: string) => { readonly line: number, readonly reason: string } | null
}

function isSharedReferenceModule(value: unknown): value is SharedReferenceModule {
  return isRecord(value)
    && typeof value['extractFrontmatterText'] === 'function'
    && typeof value['parseFrontmatter'] === 'function'
    && typeof value['findFrontmatterError'] === 'function'
}

/**
規約を取得できない理由。message は、そのまま通知の本文になる。
*/
class ConventionsUnavailableError extends Error {
  public override readonly name = 'ConventionsUnavailableError'
}

async function loadSharedReferenceModule(): Promise<SharedReferenceModule> {
  const shared = path.join(assetsDirectory(), 'scripts', 'eslint', '_shared', 'dist', 'index.js')
  if (!isFile(shared)) {
    throw new ConventionsUnavailableError(`The page parser is missing (${shared}).\n${RECOVERY_LINE}`)
  }
  const module_: unknown = await import(pathToFileURL(physicalPath(shared)).href)
  if (!isSharedReferenceModule(module_)) {
    throw new ConventionsUnavailableError(`The page parser lacks the required functions (${shared}).\n${RECOVERY_LINE}`)
  }
  return module_
}

/**
ページの layout。layout の指定が無いか、参照の YAML の名前にならなければ undefined。
*/
function layoutOf(shared: Readonly<SharedReferenceModule>, source: string): string | undefined {
  const failure = shared.findFrontmatterError(source)
  if (failure !== null) {
    throw new ConventionsUnavailableError(`The page frontmatter could not be read at line ${String(failure.line)}: ${failure.reason}`)
  }
  const frontmatter = shared.parseFrontmatter(source)
  const layout = isRecord(frontmatter) ? frontmatter['layout'] : undefined
  // `../` と、`_template` などの内部ファイルを弾く。
  return typeof layout === 'string' && /^[a-z0-9][\w.-]*$/i.test(layout) ? layout : undefined
}

/**
参照の YAML から、規約の項目の原文を抜き出す。範囲は、項目のキーの行から次のキーの行の手前まで。
次のキーの直前にある空行と行頭からのコメントは、次の項目のものとして除く。
*/
function sectionBlocks(source: string): readonly string[] {
  const { contents, errors } = parseDocument(source)
  const failure = errors.at(0)
  if (failure !== undefined) throw failure
  if (!isMap(contents)) return []
  if (contents.flow === true) {
    if (contents.items.every(({ key }) => !isScalar(key) || !LAYOUT_SECTION_KEYS.has(key.value))) return []
    throw new Error('the top level is a flow mapping ({ ... }), so the sections cannot be quoted; write one key per line')
  }
  const starts = contents.items.map(({ key }) => source.lastIndexOf('\n', key.range[0]) + 1)
  return contents.items.flatMap(({ key }, index) => {
    if (!isScalar(key) || !LAYOUT_SECTION_KEYS.has(key.value)) return []
    const lines = source.slice(starts.at(index), starts.at(index + 1) ?? contents.range[1]).split('\n')
    return lines.slice(0, lines.findLastIndex(line => line.trim() !== '' && !line.startsWith('#')) + 1).join('\n')
  })
}

function readSections(yamlPath: string): readonly string[] {
  try {
    return sectionBlocks(readFileSync(yamlPath, 'utf8'))
  }
  catch (error: unknown) {
    throw new ConventionsUnavailableError(`The reference yaml could not be read (${yamlPath}): ${formatError(error)}`, { cause: error })
  }
}

/**
slides.md にテーマの指定が無いか。reason の theme-none は、パスで指定したテーマも含むので使わない。
*/
async function isThemeUnspecified(projectRoot: string): Promise<boolean> {
  try {
    return await findProjectThemeDependency(new NodeThemeFiles(), projectRoot) === undefined
  }
  catch {
    return false
  }
}

/**
編集したページの規約。対応する規約が無ければ undefined、取得できなければ例外にする。
*/
async function findConventions(file: Readonly<EditedFile>, projectRoot: string): Promise<string | undefined> {
  const shared = await loadSharedReferenceModule()
  // テーマより先に読む。layout の無いページでは、テーマの誤りを知らせない。
  const layout = layoutOf(shared, readFileSync(file.filePath, 'utf8'))
  if (layout === undefined) return undefined

  const references = await locateReferences(projectRoot)
  if (!references.ok) {
    if (await isThemeUnspecified(projectRoot)) return undefined
    throw new ConventionsUnavailableError(themeFailureLine(references, true))
  }
  const { directories } = references
  const physicalDirectory = physicalPath(file.directory)
  if (directories.some(directory => physicalPath(directory) === physicalDirectory)) return undefined

  const yamlPath = directories.map(directory => path.join(directory, `${layout}.yaml`)).find(candidate => existsSync(candidate))
  if (yamlPath === undefined) return undefined
  const sections = readSections(yamlPath)
  return sections.length === 0 ? undefined : `${yamlPath}:\n\n${sections.join('\n\n')}`
}

async function briefFile(input: Readonly<FileInput>): Promise<CallToolResult> {
  const file = locateFile(input)
  // slides.md は束ねる側なので対象外
  if (file?.projectRoot === undefined || !isPagesMarkdown(file.relative)) return hookResult()
  try {
    const conventions = await findConventions(file, file.projectRoot)
    if (conventions === undefined) return hookResult()
    const capped = capContext(CONTEXT_MAX_LAYOUT, /./, 'lines', conventions)
    return hookResult(`${capped.body}${withNote(capped)}`)
  }
  catch (error: unknown) {
    const reason = error instanceof ConventionsUnavailableError
      ? error.message
      : `An unexpected error occurred: ${formatError(error)}`
    return hookResult(hookMessage('warning', `layout conventions not provided: ${file.filePath}\n${reason}\n`
      + 'The conventions for the layout of this page could not be obtained.'))
  }
}

// --- 定義 ---

function fileTool(
  name: string,
  title: string,
  description: string,
  handle: (input: Readonly<FileInput>, call: Readonly<ToolCallContext>) => Promise<CallToolResult>,
): ToolDefinition {
  return {
    name,
    isForHook: true,
    config: {
      title,
      description,
      inputSchema: fileInput,
      outputSchema: fileOutput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    handler: async (arguments_, call): Promise<CallToolResult> => {
      const parsed = fileInput.safeParse(arguments_)
      return parsed.success ? await handle(parsed.data, call) : hookResult()
    },
  }
}

const HOOK_NOTE = 'Called by the PostToolUse hook after Write and Edit. '
  + 'Returns {} when there is nothing to report, otherwise hookSpecificOutput.additionalContext. Never fails.'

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

/**
編集した参照の YAML を、テーマの参照の dir ごと validate-references で検証する。
*/
export const fileValidateTool: ToolDefinition = fileTool(
  'file_validate',
  'Validate reference yaml',
  'Validates the reference yaml directory of a Slidev project when a yaml in it was edited, against the reference schema. '
  + 'Only directories listed in the theme lint.referencesDirectories are validated; _template.yaml is skipped. ' + HOOK_NOTE,
  validateFile,
)

/**
編集したページの layout に当たる参照の YAML から、status・best_practices・anti_patterns の原文を返す。
*/
export const fileBriefTool: ToolDefinition = fileTool(
  'file_brief',
  'Brief layout conventions',
  'Returns the status, best_practices and anti_patterns sections, verbatim, of the reference yaml for the layout '
  + 'of an edited page under pages/ in a Slidev project, with the yaml path. When the conventions cannot be obtained, it reports the reason instead. It does not judge the page. ' + HOOK_NOTE,
  async input => briefFile(input),
)
