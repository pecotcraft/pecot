// MCP ツール file_validate。
// ToolCallContext.signal（AbortSignal）は readonly にできない。
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types */

import path from 'node:path'

import type { CallToolResult } from '@modelcontextprotocol/server'

import type { SpawnResult } from '../../domain/_shared/spawn-result.js'
import { spawnPromise } from '../../infra/_shared/process.js'
import type { ToolCallContext, ToolDefinition } from '../server.js'
import {
  assetsDirectory,
  capContext,
  combinedOutput,
  exitLabel,
  type FileInput,
  fileTool,
  guarded,
  headLines,
  HOOK_NOTE,
  hookMessage,
  hookResult,
  isFile,
  locateFile,
  locateReferences,
  physicalPath,
  RECOVERY_LINE,
  themeFailureLine,
  withNote,
} from './_file.js'

// 文脈の上限は UTF-8 のバイト数。
const CONTEXT_MAX_REFERENCES = 3000
const VALIDATOR_TIMEOUT_MS = 30_000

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
        + 'Right after a theme update, relinking node_modules with slide_sync refreshes that vocabulary.'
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
