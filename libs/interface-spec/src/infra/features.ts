import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { AstBuilder, GherkinClassicTokenMatcher, Parser } from '@cucumber/gherkin'
import { IdGenerator } from '@cucumber/messages'
import type { DocumentLike, FeatureFile } from '../domain/requirements.js'
import { LoadError } from './load.js'

const run = promisify(execFile)
const FEATURE = /(?:^|\/)tests\/features\/[^/]+\.feature$/u
const TOP = /^(?:plugins|actions|libs)\//u

// リポで追跡している tests/features/*.feature（plugins/・actions/・libs/）を読み、解析した文書を返す
export async function loadFeatures(root: string): Promise<FeatureFile[]> {
  const { stdout } = await run('git', ['ls-files', '-z', '--', '*.feature'], { cwd: root, maxBuffer: 64 * 1024 * 1024 })
  const files = stdout.split('\0').filter(file => FEATURE.test(file) && TOP.test(file)).toSorted((a, b) => a.localeCompare(b))
  return await Promise.all(files.map(async file => ({ path: file, document: await parse(root, file) })))
}

async function parse(root: string, file: string): Promise<DocumentLike> {
  const text = await readFile(path.join(root, file), 'utf8')
  try {
    return new Parser(new AstBuilder(IdGenerator.uuid()), new GherkinClassicTokenMatcher()).parse(text)
  }
  catch (error) {
    throw new LoadError(`${file}: cannot parse: ${error instanceof Error ? (error.message.split('\n', 1)[0] ?? 'unknown') : 'unknown'}`)
  }
}
