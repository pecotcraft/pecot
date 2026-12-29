// 配布する図形の一覧（assets/drawio-shapes/shapes.json）と、線画のアイコンのファイル名を読み込む。
/* eslint-disable security/detect-non-literal-fs-filename -- パスは plugin-root から組み立てた、同梱のファイルだけを指す */
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { z } from 'zod'

import type { DrawioShape, IconShape } from '../../domain/drawio/shape-search.js'
import { defaultIconRoot } from './icons.js'

const ICON_EXTENSION = '.svg'

const vertexShapeSchema = z.strictObject({
  library: z.enum(['aws', 'azure']),
  title: z.string(),
  style: z.string(),
  width: z.number(),
  height: z.number(),
  tags: z.string(),
})
const shapeFileSchema = z.strictObject({
  drawioVersion: z.string(),
  drawioCommit: z.string(),
  shapes: z.array(vertexShapeSchema),
})

function iconsIn(iconRoot: string, category: string): readonly IconShape[] {
  const files = readdirSync(path.join(iconRoot, category)).filter(file => file.endsWith(ICON_EXTENSION))
  return files.map((file) => {
    const name = path.basename(file, ICON_EXTENSION)
    return { library: 'icon', title: name, tags: '', icon: `icon://${category}/${name}` }
  })
}

function loadIcons(iconRoot: string): readonly IconShape[] {
  const categories = readdirSync(iconRoot, { withFileTypes: true }).filter(entry => entry.isDirectory())
  return categories.flatMap(({ name }) => iconsIn(iconRoot, name))
}

/**
検索の対象になる、すべての図形を読む
*/
export function loadShapeIndex(pluginRoot: string): readonly DrawioShape[] {
  const file = path.resolve(pluginRoot, 'assets', 'drawio-shapes', 'shapes.json')
  const { shapes } = shapeFileSchema.parse(JSON.parse(readFileSync(file, 'utf8')))
  return [...shapes, ...loadIcons(defaultIconRoot(pluginRoot))]
}
