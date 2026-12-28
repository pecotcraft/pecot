// drawio_search ツール。draw.io の AWS と Azure の図形と、同梱の線画のアイコンを検索する。

import type { CallToolResult } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { searchShapes, type DrawioShape } from '../../domain/drawio/shape-search.js'
import { resolvePluginRoot } from '../../infra/_shared/plugin-root.js'
import { loadShapeIndex } from '../../infra/drawio/shape-index.js'
import { toCallToolResult } from '../result.js'
import type { ToolDefinition } from '../server.js'
import { toolOutputFields } from './_shared.js'

const libraries = z.enum(['aws', 'azure', 'icon'])
const DEFAULT_LIMIT = 10
const MAX_LIMIT = 50

const drawioSearchInput = z.object({
  query: z.string().regex(/\S/).describe('English name of a service, a boundary or an object, e.g. bedrock, private subnet, server. Abbreviations such as sqs also match. Shape names are in English, so words in other languages match nothing'),
  library: libraries.optional().describe('What to search: aws (AWS shapes of draw.io), azure (Azure shapes of draw.io) or icon (line icons bundled with this server). If omitted, all of them are searched'),
  limit: z.int().min(1).max(MAX_LIMIT).describe('Maximum number of shapes to return').default(DEFAULT_LIMIT),
})

const shapeOutput = z.strictObject({
  library: libraries.describe('Where the shape comes from'),
  title: z.string().describe('Name of the shape'),
  style: z.string().optional().describe('Value for the style attribute of mxCell (aws and azure only)'),
  width: z.number().optional().describe('Default width (aws and azure only)'),
  height: z.number().optional().describe('Default height (aws and azure only)'),
  icon: z.string().optional().describe('icon:// reference that drawio_create and drawio_export replace with the image (icon only)'),
})
const drawioSearchOutput = toolOutputFields({
  shapes: z.array(shapeOutput).describe('Matching shapes, best match first; empty if nothing matches (success only)'),
  total: z.int().describe('Number of matching shapes, including those beyond limit (success only)'),
})

// 一覧は約 700 KB あるので、最初の検索のときに 1 度だけ読む
const loaded: { shapes?: readonly DrawioShape[] } = {}
function shapeIndex(): readonly DrawioShape[] {
  loaded.shapes ??= loadShapeIndex(resolvePluginRoot())
  return loaded.shapes
}

function outputOf(shape: DrawioShape): z.infer<typeof shapeOutput> {
  if (shape.library === 'icon') return { library: shape.library, title: shape.title, icon: shape.icon }
  const { library, title, style, width, height } = shape
  return { library, title, style, width, height }
}

export const drawioSearchTool: ToolDefinition = {
  name: 'drawio_search',
  config: {
    title: 'Search draw.io shapes',
    description: 'Searches the current AWS and Azure shapes of draw.io and the bundled line icons by name. '
      + 'Use it for every cloud service, boundary and icon in a diagram instead of writing the style from memory: '
      + 'copy style into the mxCell, or put the icon:// reference in an image style. '
      + 'If nothing matches, search again with another English name of the same thing.',
    inputSchema: drawioSearchInput,
    outputSchema: drawioSearchOutput,
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  handler: (arguments_: Readonly<Record<string, unknown>>): Promise<CallToolResult> => {
    const { query, library, limit } = drawioSearchInput.parse(arguments_)
    const found = searchShapes(shapeIndex(), query, library)
    const shapes = found.slice(0, limit).map(shape => outputOf(shape))
    return Promise.resolve(toCallToolResult({
      ok: true,
      data: { shapes, total: found.length },
      message: `drawio_search: ${String(shapes.length)} of ${String(found.length)} shapes`,
    }))
  },
}
