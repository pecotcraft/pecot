import { globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'

const namesSchema = z.object({ entries: z.array(z.object({ name: z.string() }).loose()) }).loose()

function namesOf(file: string): readonly string[] {
  try {
    const parsed = namesSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')))
    return parsed.success ? parsed.data.entries.map(entry => entry.name) : []
  }
  catch {
    return []
  }
}

// generated.json の項目ごとに、説明文だけの .feature を作成する。JSON として読めない見本は飛ばす
export function writeDescriptions(root: string): void {
  for (const file of globSync('plugins/*/interface/generated.json', { cwd: root })) {
    const directory = path.join(root, path.dirname(path.dirname(file)), 'features')
    for (const name of namesOf(path.join(root, file))) {
      mkdirSync(directory, { recursive: true })
      writeFileSync(path.join(directory, `${name.replaceAll(' ', '-')}.feature`), `Feature: ${name}\n\n  Describes the tool.\n`)
    }
  }
}
