// draw.io のソースコードから AWS と Azure の図形を取り出し、assets/drawio-shapes/shapes.json を作る。
// draw.io の版を上げるときに、開発者が手で実行する。取得した JavaScript を実行するので、CI では実行しない。
import { realpathSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

import { z } from 'zod'

import type { VertexShape } from '../src/domain/drawio/shape-search.js'
import { resolvePluginRoot } from '../src/infra/_shared/plugin-root.js'

const DRAWIO_VERSION = '33.0.9'
// タグは付け替えられるので、タグ v33.0.9 が指す commit で固定する
const DRAWIO_COMMIT = 'cdf72adce764bcc945fab900b1213df3013418ec'
const SIDEBAR_URL = `https://raw.githubusercontent.com/jgraph/drawio/${DRAWIO_COMMIT}/src/main/webapp/js/diagramly/sidebar`
const PALETTES: readonly (Omit<SidebarSource, 'code'> & { readonly file: string })[] = [
  { library: 'aws', file: 'Sidebar-AWS4.js', method: 'addAWS4Palette' },
  { library: 'azure', file: 'Sidebar-Azure2.js', method: 'addAzure2Palette' },
]

export interface SidebarSource {
  readonly library: VertexShape['library']
  /**
  図形を追加する Sidebar のメソッドの名前
  */
  readonly method: string
  readonly code: string
}

// draw.io の Sidebar のうち、図形の定義が呼び出すメソッドだけを持つ代わり。
// タグの作り方は、draw.io の Sidebar.js の getTagsForStencil と同じにする。
const SIDEBAR_STUB = `
const found = []
function Sidebar() {}
Object.assign(Sidebar.prototype, {
  setCurrentSearchEntryLibrary() {},
  createVertexTemplateEntry(style, width, height, value, title, showLabel, showTitle, tags) {
    found.push({ style, width, height, value, title, tags })
    return () => {}
  },
  createEdgeTemplateEntry() { return () => {} },
  getTagsForStencil(packageName, stencilName, moreTags) {
    const tags = packageName.split('.').slice(1).map(part => part.replaceAll('_', ' '))
    tags.push(stencilName.replaceAll('_', ' '))
    if (moreTags != null) tags.push(moreTags)
    return tags
  },
  addPalette(id, title, expanded, onInit) { onInit({ appendChild() {} }) },
  addPaletteFunctions() {},
})
const mxConstants = { STYLE_SHAPE: 'shape' }
const mxUtils = { bind: (scope, method) => method.bind(scope) }
`

const foundShapesSchema = z.array(z.object({
  style: z.string(),
  width: z.number(),
  height: z.number(),
  value: z.string().nullish(),
  title: z.string().nullish(),
  tags: z.string().nullish(),
}))

function foundShapes({ method, code }: SidebarSource): z.infer<typeof foundShapesSchema> {
  const context = vm.createContext({})
  vm.runInContext(SIDEBAR_STUB, context)
  vm.runInContext(code, context)
  const serialized: unknown = vm.runInContext(
    `if (typeof Sidebar.prototype[${JSON.stringify(method)}] !== 'function') throw new Error(${JSON.stringify(`draw.io has no Sidebar method ${method}`)})
    new Sidebar()[${JSON.stringify(method)}]()
    JSON.stringify(found)`,
    context,
  )
  return foundShapesSchema.parse(JSON.parse(String(serialized)))
}

function singleSpaced(text: string): string {
  return text.replaceAll(/\s+/g, ' ').trim()
}

function rounded(length: number): number {
  return Math.round(length * 100) / 100
}

/**
図形を定義の順に取り出す。線は含めず、名前と style が同じ図形は最初の 1 つだけを残す
*/
export function extractShapes(sources: readonly SidebarSource[]): readonly VertexShape[] {
  const shapes = new Map<string, VertexShape>()
  for (const source of sources) {
    for (const { style, width, height, value, title, tags } of foundShapes(source)) {
      const { library } = source
      // 名前の無い図形は、draw.io が図に表示する語を名前にする
      const name = singleSpaced(title ?? value ?? '')
      const key = JSON.stringify([library, name, style])
      if (!shapes.has(key)) shapes.set(key, { library, title: name, style, width: rounded(width), height: rounded(height), tags: singleSpaced(tags ?? '') })
    }
  }
  return shapes.values().toArray()
}

// 版を上げたときの差分を読めるよう、図形を 1 行に 1 つずつ書く
function serialize(shapes: readonly VertexShape[]): string {
  return [
    '{',
    `  "drawioVersion": ${JSON.stringify(DRAWIO_VERSION)},`,
    `  "drawioCommit": ${JSON.stringify(DRAWIO_COMMIT)},`,
    '  "shapes": [',
    shapes.map(shape => `    ${JSON.stringify(shape)}`).join(',\n'),
    '  ]',
    '}',
    '',
  ].join('\n')
}

async function fetchCode(file: string): Promise<string> {
  const url = `${SIDEBAR_URL}/${file}`
  const response = await fetch(url)
  if (!response.ok) throw new Error(`cannot fetch ${url}: HTTP ${String(response.status)}`)
  return await response.text()
}

// eslint-disable-next-line security/detect-non-literal-fs-filename -- 自分自身の argv
if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const sources = await Promise.all(PALETTES.map(async ({ library, file, method }) => ({ library, method, code: await fetchCode(file) })))
  const shapes = extractShapes(sources)
  const target = path.join(resolvePluginRoot(), 'assets', 'drawio-shapes', 'shapes.json')
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- 書き出し先は固定のパス
  writeFileSync(target, serialize(shapes))
  process.stdout.write(`wrote ${String(shapes.length)} shapes: ${target}\n`)
}
