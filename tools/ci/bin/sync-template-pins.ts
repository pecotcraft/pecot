// .github/workflows/ の写しの action の版を、pecot-actions の workflows/ のワークフローと、pecot-workflow が配る写しに書き写す。
// Dependabot は .github/workflows/ の写しだけを上げるので、dependabot-commit.yml が Dependabot の PR で動かす。
/* eslint-disable security/detect-non-literal-fs-filename -- 読み書きするのは固定のディレクトリのワークフローと写しだけ */
import { readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

import { SOURCE, writeCopies } from '../../../packages/pecot-actions/bin/sync-plugin-templates.ts'

const ROOT = path.resolve(import.meta.dirname, '..', '..', '..')
export const WORKFLOWS = path.join(ROOT, '.github', 'workflows')
// テスト環境に写す sandbox-ops.yml の元。Dependabot が見ない場所にあるので、ci.yml と system-integration.yml の版を書き写す。
export const SANDBOX_OPS = path.join(ROOT, 'tools', 'ci', 'src', 'sandbox-ops.yml')
export const SANDBOX_OPS_PINS: readonly string[] = ['system-integration.yml', 'ci.yml'].map(name => path.join(WORKFLOWS, name))

const USES_LINE = /^(\s*(?:- )?uses: )([^@\s]+)@(\S.*)$/u
// 5.0.0 のリリースまで、ワークフローは前のパス（actions/）の action を指す
const PECOT_ACTION = /^pecotcraft\/pecot\/(?:packages\/pecot-)?actions\//u

/**
写しの `uses:` の行から、action の名前ごとの `@` の後ろ（SHA と版のコメント）を集める。pecot の action と `./` の action は含めない
*/
export function pinsOf(text: string): ReadonlyMap<string, string> {
  const pins = new Map<string, string>()
  for (const line of text.split('\n')) {
    const match = USES_LINE.exec(line)
    if (match === null) continue
    const name = match[2] ?? ''
    if (PECOT_ACTION.test(name)) continue
    const pin = match[3] ?? ''
    const known = pins.get(name)
    if (known !== undefined && known !== pin) throw new Error(`${name} has two versions in one workflow: ${known} and ${pin}`)
    pins.set(name, pin)
  }
  return pins
}

/**
ワークフローの `uses:` の行のうち、pins にある action の版を pins の値に置き換える
*/
export function withPins(template: string, pins: ReadonlyMap<string, string>): string {
  return template.split('\n').map((line) => {
    const match = USES_LINE.exec(line)
    if (match === null) return line
    const [, prefix = '', name = ''] = match
    const pin = pins.get(name)
    return pin === undefined ? line : `${prefix}${name}@${pin}`
  }).join('\n')
}

/**
ワークフローごとに、同じ名前の写しの版を書き写す。書き換えたワークフローの名前を返す。写しの無いワークフローは飛ばす
*/
export function syncPins(source: string = SOURCE, workflows: string = WORKFLOWS): string[] {
  const copies = new Set(readdirSync(workflows))
  const changed: string[] = []
  const templates = readdirSync(source).filter(file => file.endsWith('.yml')).toSorted((a, b) => a.localeCompare(b))
  for (const name of templates) {
    if (!copies.has(name)) continue
    const file = path.join(source, name)
    const template = readFileSync(file, 'utf8')
    const pins = pinsOf(readFileSync(path.join(workflows, name), 'utf8'))
    const updated = withPins(template, pins)
    if (updated === template) continue
    writeFileSync(file, updated)
    changed.push(name)
  }
  return changed
}

/**
file の `uses:` の行に、pinsFiles の同じ action の版を書き写す。同じ action が 2 つ以上のファイルにあれば、後のファイルの版にする。書き換えたファイルのパスを返す
*/
export function syncFilePins(file: string = SANDBOX_OPS, pinsFiles: readonly string[] = SANDBOX_OPS_PINS): string[] {
  const template = readFileSync(file, 'utf8')
  const pins = new Map(pinsFiles.flatMap(pinsFile => [...pinsOf(readFileSync(pinsFile, 'utf8'))]))
  const updated = withPins(template, pins)
  if (updated === template) return []
  writeFileSync(file, updated)
  return [file]
}

function main(mode: string | undefined): number {
  if (mode !== '--write') {
    process.stderr.write('error: usage: pnpm run sync-template-pins --write\n')
    return 2
  }
  for (const name of syncPins()) process.stdout.write(`updated: packages/pecot-actions/workflows/${name}\n`)
  writeCopies()
  for (const file of syncFilePins()) process.stdout.write(`updated: ${path.relative(ROOT, file)}\n`)
  return 0
}

const entryPoint = process.argv[1]
if (entryPoint !== undefined && realpathSync(entryPoint) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    process.exitCode = main(process.argv[2])
  }
  catch (error) {
    process.stderr.write(`error: ${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  }
}
