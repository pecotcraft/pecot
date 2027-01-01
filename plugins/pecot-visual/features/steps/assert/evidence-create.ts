/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import { When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import type { EvidenceLayout } from '../../../cli/src/domain/evidence-xlsx/layout.js'
import { buildEvidenceLayout } from '../../../cli/src/domain/evidence-xlsx/layout.js'
import { buildWorkbookParts } from '../../../cli/src/domain/evidence-xlsx/ooxml.js'
import type { EvidenceItem, NormalizedEvidenceItem } from '../../../cli/src/domain/evidence-xlsx/spec-schema.js'
import { parseEvidenceSpec } from '../../../cli/src/domain/evidence-xlsx/spec-schema.js'

export const SPEC_FILE = '/work/spec.json'
const WORKBOOK_FILE = '/work/evidence.xlsx'
// 存在しない 2 階層のディレクトリにある出力先
const NESTED_WORKBOOK_FILE = '/work/evidence/login/evidence.xlsx'

type CreateWorkbook = (input: Readonly<Record<string, unknown>>) => Promise<void> | void

interface Creator {
  readonly create: CreateWorkbook
  readonly specFiles: readonly string[]
}

const creators = new WeakMap<AssertWorld, Creator>()

/**
When の step が xlsx を作成する方法を、Given の step が決める
*/
export function useCreator(world: AssertWorld, create: CreateWorkbook, specFiles: readonly string[] = [SPEC_FILE]): void {
  creators.set(world, { create, specFiles })
}

export interface DraftImage {
  readonly item: EvidenceItem
  readonly width: number
  readonly height: number
}

export interface DraftWorkbook {
  readonly layout: EvidenceLayout
  readonly parts: ReadonlyMap<string, string>
}

const workbooks = new WeakMap<AssertWorld, Map<string, DraftWorkbook>>()

function itemAt(items: readonly NormalizedEvidenceItem[], index: number): NormalizedEvidenceItem {
  const item = items.at(index)
  if (item === undefined) throw new Error(`仕様 JSON に ${String(index + 1)} 件目の項目がありません`)
  return item
}

function buildDraft(images: readonly DraftImage[]): DraftWorkbook {
  const parsed = parseEvidenceSpec({ title: '画面の確認', createdDate: '2026-12-16', items: images.map(image => image.item) })
  if (!parsed.ok) throw new Error(`仕様 JSON が検証を通りません: ${JSON.stringify(parsed.errors)}`)
  const { title, createdDate, extraHeaders, items } = parsed.spec
  const layout = buildEvidenceLayout({
    title,
    createdDate,
    extraHeaders,
    images: images.map(({ width, height }, index) => ({ item: itemAt(items, index), width, height })),
  })
  return { layout, parts: buildWorkbookParts(layout, items.map(() => 'png')) }
}

/**
仕様 JSON と画像のファイルを使わずに、xlsx の配置とパーツを作成する。キーは仕様 JSON の名前
*/
export function useDraftSpecs(world: AssertWorld, specs: Readonly<Record<string, readonly DraftImage[]>>): void {
  const byPath = new Map(Object.entries(specs).map(([name, images]) => [`/work/${name}.json`, images]))
  const created = new Map<string, DraftWorkbook>()
  workbooks.set(world, created)
  useCreator(world, (input) => {
    const specPath = String(input['input_path'])
    const images = byPath.get(specPath)
    if (images === undefined) throw new Error(`${specPath} の仕様 JSON が Given にありません`)
    created.set(specPath, buildDraft(images))
  }, byPath.keys().toArray())
}

export function draftWorkbookOf(world: AssertWorld, specPath = SPEC_FILE): DraftWorkbook {
  const workbook = workbooks.get(world)?.get(specPath)
  if (workbook === undefined) throw new Error('先に When で xlsx を作成してください')
  return workbook
}

/**
xlsx を作成せずに、パーツだけを作成したときの、パーツの名前と内容
*/
export function draftEntriesOf(world: AssertWorld): ReadonlyMap<string, Buffer> | undefined {
  const parts = workbooks.get(world)?.get(SPEC_FILE)?.parts
  return parts && new Map(parts.entries().map(([name, xml]) => [name, Buffer.from(xml)]))
}

const outputs = new WeakMap<AssertWorld, string>()

/**
直前の When で指定した、xlsx の出力先
*/
export function outputFileOf(world: AssertWorld): string {
  return outputs.get(world) ?? WORKBOOK_FILE
}

async function createWorkbooks(world: AssertWorld, outputOf: (specFile: string) => string): Promise<void> {
  const creator = creators.get(world)
  if (creator === undefined) throw new Error('先に Given でエビデンスの内容を用意してください')
  for (const specFile of creator.specFiles) {
    const input = { input_path: specFile, out_path: outputOf(specFile) }
    outputs.set(world, input.out_path)
    await creator.create(input)
  }
}

When('利用者が、画像を作業のエビデンスの xlsx にまとめる', async function (this: AssertWorld) {
  await createWorkbooks(this, () => WORKBOOK_FILE)
})

When('利用者が、存在しない 2 階層のディレクトリを出力先に指定して、画像を作業のエビデンスの xlsx にまとめる', async function (this: AssertWorld) {
  await createWorkbooks(this, () => NESTED_WORKBOOK_FILE)
})

When('利用者が、2 つのエビデンスをそれぞれ xlsx にまとめる', async function (this: AssertWorld) {
  await createWorkbooks(this, specFile => specFile.replace(/\.json$/, '.xlsx'))
})
