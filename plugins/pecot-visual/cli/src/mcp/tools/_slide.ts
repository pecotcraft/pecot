// slide 系のツールが共有する失敗の形と outputSchema。

import { z } from 'zod'

import { failureKindOf, type FailureReason } from '../../domain/_shared/failure-kind.js'
import type { FailedToolResult } from '../result.js'
import { formatError, optionalFields } from './_shared.js'

/**
失敗時の ToolResult。
*/
export function failureResult(
  event: string,
  reason: FailureReason,
  error: unknown,
  extra: Readonly<Record<string, unknown>> = {},
): FailedToolResult {
  return {
    ok: false,
    kind: failureKindOf(reason),
    detail: formatError(error),
    data: { event, ...extra },
  }
}

/**
見せ方の分類とレイアウトの一覧。slide_create・slide_sync・slide_page・slide_theme が返す。
*/
export const LAYOUT_CATALOG_OUTPUT_SHAPE = {
  categories: z.array(z.strictObject({
    id: z.string().describe('Category ID that layouts[].category refers to'),
    label: z.string().describe('Display name of the category'),
    question: z.string().describe('Question that tells when to choose the category'),
  })).describe('Presentation categories declared by the theme'),
  layouts: z.array(z.strictObject({
    layout: z.string().describe('Layout name'),
    description: z.string().describe('What the layout is for'),
    category: z.string().describe('Category ID (uncategorized when unset or unknown)'),
    deprecated: z.boolean().describe('Whether the layout is deprecated (not to be chosen)'),
    filename: z.string().describe('File name of the reference yaml'),
  })).describe('Selectable layouts (hidden layouts are excluded)'),
}

const slideLintViolationsOutput = z.array(z.strictObject({
  file: z.string().describe('Path relative to the Slidev project (absolute when outside it)'),
  line: z.number(),
  column: z.number(),
  rule: z.string().describe('Rule ID'),
  message: z.string(),
}))

/**
lint の集計。slide_lint では成功のとき必ず入り、slide_create・slide_sync の lint では実行できたときだけ入る。
*/
export const slideLintSummaryShape = {
  outcome: z.enum(['clean', 'violations', 'no-target']).describe(
    'clean (no violations), violations (some found), no-target (no file to lint)',
  ),
  lintedFileCount: z.number().describe('Number of files linted'),
  errorCount: z.number().describe('Number of errors'),
  warningCount: z.number().describe('Number of warnings'),
  violations: slideLintViolationsOutput.describe('Violations found'),
  skippedSymlinkDirectories: z.array(z.string()).describe(
    'Symlinked directories under pages/ that were not linted (relative to the Slidev project)',
  ),
}

export const deckLintOutput = z.strictObject({
  skipped: z.boolean().describe('Whether the lint could not run (the generation or sync still succeeds)'),
  detail: z.string().optional().describe('Why the lint could not run (only when skipped)'),
  ...optionalFields(slideLintSummaryShape),
}).describe('Lint result of the whole deck (success only)')
