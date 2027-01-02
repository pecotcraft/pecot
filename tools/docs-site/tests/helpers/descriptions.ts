import { globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'

const entrySchema = z.object({ name: z.string() }).loose()
const namesSchema = z.object({ entries: z.array(entrySchema) }).loose()

function namesOf(file: string): readonly string[] {
  try {
    const parsed = namesSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')))
    return parsed.success ? parsed.data.entries.map(entry => entry.name) : []
  }
  catch {
    return []
  }
}

// 見本の製品ごとの、`.feature` のファイル名の先頭
const PREFIXES: Readonly<Record<string, string>> = { 'pecot-tools': 'pt-mcp', 'pecot-workflow': 'pw-mcp' }

// generated.json の項目ごとに、説明文だけの .feature を作成する。JSON として読めない見本は飛ばす
export function writeDescriptions(root: string): void {
  const files = globSync('plugins/*/interface/generated.json', { cwd: root })
  for (const file of files) {
    const plugin = path.dirname(path.dirname(file))
    const directory = path.join(root, plugin, 'features')
    const prefix = PREFIXES[path.basename(plugin)] ?? path.basename(plugin)
    const names = namesOf(path.join(root, file))
    for (const name of names) {
      mkdirSync(directory, { recursive: true })
      writeFileSync(path.join(directory, `${prefix}-${name.replaceAll(/[ _]/gu, '-')}.feature`), `Feature: ${name}\n\n  Describes the tool.\n`)
    }
  }
}
