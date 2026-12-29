// MCP ツール slide_sync。deps はハンドラ内で組み立てる。

import type { CallToolResult } from '@modelcontextprotocol/server'
import { z } from 'zod'

import {
  errorToReason,
  executeSlideSync,
  slideSyncDefaultDependencies,
} from '../../commands/slidev-project/sync.js'
import type { SlideSyncDependencies, SlideSyncResultSummary } from '../../commands/slidev-project/sync.js'
import { parsePathArguments, toCallToolResult } from '../result.js'
import type { ToolContext, ToolDefinition, ToolCallContext } from '../server.js'
import {
  captureCommandOutput,
  ensureRuntimeDependencies,
  MISSING_RUNTIME_OUTPUT_SHAPE,
  PATH_REJECTION_OUTPUT_SHAPE,
  runtimeDefaultDependencies,
  softwareFailure,
  toolOutputFields,
  WINDOWS_PATH_NOTE,
  withPresence,
  type RuntimeDependencies,
} from './_shared.js'
import { deckLintOutput, failureResult, LAYOUT_CATALOG_OUTPUT_SHAPE } from './_slide.js'

const slideSyncShape = {
  event: z.string().describe(
    'slide.sync.done on success; slide.sync.error or runtime-dependencies.unavailable on failure (omitted when a path argument is rejected)',
  ),
  dir: z.string().describe('Absolute path of the synced Slidev project (success only)'),
  nodeModulesTarget: z.string().describe('Where node_modules of the Slidev project links to (success only)'),
  theme: z.strictObject({
    name: z.string().describe('Package name of the theme'),
    spec: z.string().describe('Theme specification in the dependencies of package.json'),
    directory: z.string().describe('Absolute path of the theme root'),
  }).describe('Theme the Slidev project references (success only)'),
  ...withPresence(LAYOUT_CATALOG_OUTPUT_SHAPE, 'success only'),
  lint: deckLintOutput,
}
const slideSyncOutput = toolOutputFields(slideSyncShape, MISSING_RUNTIME_OUTPUT_SHAPE, PATH_REJECTION_OUTPUT_SHAPE)

const slideSyncInput = z.object({
  dir: z.string()
    .describe('Absolute path of the Slidev project to sync. Relative paths are not accepted. ' + WINDOWS_PATH_NOTE),
})

/**
package.json に指定した版のテーマを取得し、node_modules を張り直す。
本体の生成ファイル (vite.config.ts・start.mjs) は本体の今の内容にそろえ、ほかのファイルは変えない。
*/
export function slideSyncTool(
  buildDependencies: () => SlideSyncDependencies = slideSyncDefaultDependencies,
  buildRuntimeDependencies: () => RuntimeDependencies = runtimeDefaultDependencies,
): ToolDefinition {
  return {
    name: 'slide_sync',
    config: {
      title: 'Sync Slidev deck',
      description: 'Fetches the theme at the version in dependencies of package.json and relinks node_modules of an existing Slidev project. '
        + 'Also aligns the generated files (vite.config.ts, start.mjs) with the current content of the plugin. Other files are left unchanged. '
        + 'The Slidev project must reference a theme: theme in slides.md names a package in dependencies of package.json, '
        + 'given as `git+https://<host>/<owner>/<repo>.git#<tag>` or `file:<path>`. '
        + 'To raise the theme version, rewrite the #<tag> of the dependency in package.json before calling. '
        + 'Returns the presentation categories (categories), the list of selectable layouts (layouts), '
        + 'and the lint result of the whole deck after the sync. A running slide_dev must be stopped with stop: true and started again.',
      inputSchema: slideSyncInput,
      outputSchema: slideSyncOutput,
      // テーマを git で取得しうるため openWorldHint は SDK 既定 (true) のまま。
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- AbortSignal は可変
    handler: async (arguments_: Readonly<Record<string, unknown>>, call: ToolCallContext, context?: ToolContext): Promise<CallToolResult> => {
      const validated = parsePathArguments(slideSyncInput, arguments_, ['dir'])
      if (validated.rejected !== undefined) return toCallToolResult(validated.rejected)
      const input = validated.input

      const output = captureCommandOutput()
      try {
        const dependencies: SlideSyncDependencies = {
          ...buildDependencies(),
          stdout: output.stdout,
          stderr: output.stderr,
          signal: call.signal,
          prepareRuntime: () => ensureRuntimeDependencies('slide_sync', buildRuntimeDependencies(), { signal: call.signal, reportProgress: context?.reportProgress }),
        }
        const execution = await executeSlideSync(input.dir, dependencies)
        return output.finish({
          ok: true,
          data: execution.data,
          message: syncSuccessMessage(execution.summary),
        })
      }
      catch (error: unknown) {
        return output.finish(softwareFailure(error) ?? failureResult(
          'slide.sync.error',
          errorToReason(error),
          error,
        ))
      }
    },
  }
}

function syncSuccessMessage(summary: Readonly<SlideSyncResultSummary>): string {
  return `slide_sync: succeeded (${summary.directory}); theme: ${summary.theme.name} (${summary.theme.spec})`
}
