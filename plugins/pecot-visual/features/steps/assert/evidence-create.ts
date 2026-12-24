/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import { When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import type { EvidenceLayout } from '../../../cli/src/domain/evidence-xlsx/layout.js'
import { buildEvidenceLayout } from '../../../cli/src/domain/evidence-xlsx/layout.js'
import { buildWorkbookParts } from '../../../cli/src/domain/evidence-xlsx/ooxml.js'
import type { EvidenceItem, NormalizedEvidenceItem } from '../../../cli/src/domain/evidence-xlsx/spec-schema.js'
import { parseEvidenceSpec } from '../../../cli/src/domain/evidence-xlsx/spec-schema.js'
import { parseInput } from './tool-call.js'

export const SPEC_FILE = '/work/spec.json'
const SPEC_NAME = '<仕様 JSON の名前>'

type CreateWorkbook = (input: Readonly<Record<string, unknown>>) => Promise<void> | void

interface Creator {
  readonly create: CreateWorkbook
  // doc string の <仕様 JSON の名前> に入れる、拡張子の無いファイル名
  readonly specNames: readonly string[]
}

const creators = new WeakMap<AssertWorld, Creator>()

/**
When の step が xlsx を作成する方法を、Given の step が決める
*/
export function useCreator(world: AssertWorld, create: CreateWorkbook, specNames: readonly string[] = ['spec']): void {
  creators.set(world, { create, specNames })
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
  }, Object.keys(specs))
}

export function draftWorkbookOf(world: AssertWorld, specPath = SPEC_FILE): DraftWorkbook {
  const workbook = workbooks.get(world)?.get(specPath)
  if (workbook === undefined) throw new Error('先に When で xlsx を作成してください')
  return workbook
}

export function draftPartOf(world: AssertWorld, part: string): string {
  const xml = draftWorkbookOf(world).parts.get(part)
  if (xml === undefined) throw new Error(`${part} がありません`)
  return xml
}

async function createWorkbooks(this: AssertWorld, block: string): Promise<void> {
  const creator = creators.get(this)
  if (creator === undefined) throw new Error('先に Given で仕様 JSON を用意してください')
  for (const name of creator.specNames) await creator.create(parseInput(block.replaceAll(SPEC_NAME, () => name)))
}

for (const text of [
  '利用者が `evidence_create` で xlsx を作成する',
  '利用者がそれぞれの仕様 JSON から `evidence_create` で xlsx を作成する',
  '利用者が `input_path` に仕様 JSON、`out_path` に `evidence.xlsx` の絶対パスを指定して `evidence_create` を呼び出す',
]) When(text, createWorkbooks)
