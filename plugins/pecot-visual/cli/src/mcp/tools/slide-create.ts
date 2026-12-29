// MCP ツール slide_create。deps はハンドラ内で組み立てる。

import type { CallToolResult } from '@modelcontextprotocol/server'
import { z } from 'zod'

import {
  errorToReason,
  executeSlideCreate,
  slideCreateDefaultDependencies,
} from '../../commands/slidev-project/create.js'
import type { SlideCreateDependencies } from '../../commands/slidev-project/create.js'
import { parsePathArguments, toCallToolResult } from '../result.js'
import type { ToolContext, ToolDefinition, ToolCallContext } from '../server.js'
import {
  captureCommandOutput,
  ensureRuntimeDependencies,
  MISSING_RUNTIME_OUTPUT_SHAPE,
  normalizeThemeArgument,
  PATH_REJECTION_OUTPUT_SHAPE,
  runtimeDefaultDependencies,
  softwareFailure,
  toolOutputFields,
  WINDOWS_PATH_NOTE,
  withPresence,
  type RuntimeDependencies,
} from './_shared.js'
import { deckLintOutput, failureResult, LAYOUT_CATALOG_OUTPUT_SHAPE } from './_slide.js'

const slideCreateShape = {
  event: z.string().describe(
    'slide.create.done on success; slide.create.error or runtime-dependencies.unavailable on failure (omitted when a path argument is rejected)',
  ),
  projectDir: z.string().describe('Absolute path of the generated Slidev project (success only)'),
  theme: z.strictObject({
    name: z.string().describe('Package name of the theme'),
    spec: z.string().describe('Theme specification written to the dependencies of package.json'),
  }).describe('Theme the Slidev project references (success only)'),
  ...withPresence(LAYOUT_CATALOG_OUTPUT_SHAPE, 'success only'),
  lint: deckLintOutput,
}
const slideCreateOutput = toolOutputFields(slideCreateShape, MISSING_RUNTIME_OUTPUT_SHAPE, PATH_REJECTION_OUTPUT_SHAPE)

const slideCreateInput = z.object({
  project_dir: z.string()
    .describe('Absolute path of the destination directory. Specify a place where the calling agent has write permission for later edits'
      + ' (e.g. under the working directory). Relative paths are not accepted. ' + WINDOWS_PATH_NOTE),
  theme: z.string()
    .describe('Theme to reference (required): `git+https://<host>/<owner>/<repo>.git#<tag>` or `file:<absolute path>`. '
      + 'A git URL without a tag is not accepted.'),
  force: z.boolean()
    .default(false)
    .describe('Delete and overwrite when the destination already exists'),
})

/**
`theme` で指定したテーマを参照する Slidev プロジェクトを生成し、
生成直後のデッキ全体 lint 結果を data に載せて返す (lint 違反は成否に影響しない)。
*/
export function slideCreateTool(
  buildDependencies: () => SlideCreateDependencies = slideCreateDefaultDependencies,
  buildRuntimeDependencies: () => RuntimeDependencies = runtimeDefaultDependencies,
): ToolDefinition {
  return {
    name: 'slide_create',
    config: {
      title: 'Create Slidev deck',
      description: 'Generates a new Slidev project that references the Slidev theme given by `theme`. '
        + 'The theme is specified by a git URL with a tag (`git+https://<host>/<owner>/<repo>.git#<tag>`) '
        + 'or a local path (`file:<path>`). '
        + 'Returns the presentation categories (categories) and the list of selectable layouts (layouts). '
        + 'Also returns the lint result of the whole deck right after generation (generation counts as successful even with lint violations).',
      inputSchema: slideCreateInput,
      outputSchema: slideCreateOutput,
      // git でテーマを取得するため openWorldHint は SDK 既定 (true) のまま。
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    },
    // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- AbortSignal は可変
    handler: async (arguments_: Readonly<Record<string, unknown>>, call: ToolCallContext, context?: ToolContext): Promise<CallToolResult> => {
      const validated = parsePathArguments(slideCreateInput, arguments_, ['project_dir'])
      if (validated.rejected !== undefined) return toCallToolResult(validated.rejected)
      const input = validated.input

      const normalized = normalizeThemeArgument(input.theme)
      if (!normalized.ok) {
        return toCallToolResult(failureResult('slide.create.error', 'invalid-option', new Error(normalized.detail)))
      }

      const output = captureCommandOutput()
      try {
        const dependencies: SlideCreateDependencies = {
          ...buildDependencies(),
          stdout: output.stdout,
          stderr: output.stderr,
          signal: call.signal,
          prepareRuntime: () => ensureRuntimeDependencies('slide_create', buildRuntimeDependencies(), { signal: call.signal, reportProgress: context?.reportProgress }),
        }
        const execution = await executeSlideCreate(
          input.project_dir,
          // 人間向けの catalog 整形出力は stdout を汚すので出さない。
          // 同じ元データは layouts に構造化して載る。
          { theme: normalized.theme, force: input.force },
          dependencies,
        )
        return output.finish({
          ok: true,
          data: execution.data,
          message: `slide_create: succeeded (${execution.summary.projectDirectory})`,
        })
      }
      catch (error: unknown) {
        return output.finish(softwareFailure(error) ?? failureResult(
          'slide.create.error',
          errorToReason(error),
          error,
        ))
      }
    },
  }
}
