import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { AstBuilder, GherkinClassicTokenMatcher, Parser } from '@cucumber/gherkin'
import { IdGenerator } from '@cucumber/messages'
import type { DocumentLike, FeatureFile } from '../domain/requirements.js'
import { LoadError } from './load.js'

type Cache = Map<string, Promise<string | undefined>>
const run = promisify(execFile)
const FEATURE = /(?:^|\/)tests\/features\/[^/]+\.feature$/u
const TOP = /^(?:plugins|actions|libs)\//u

// リポで追跡している tests/features/*.feature（plugins/・actions/・libs/）を読む。
// 解析した文書と、上へたどった最初の project.json の name を返す
export async function loadFeatures(root: string): Promise<FeatureFile[]> {
  const { stdout } = await run('git', ['ls-files', '-z', '--', '*.feature'], { cwd: root, maxBuffer: 64 * 1024 * 1024 })
  const files = stdout.split('\0').filter(file => FEATURE.test(file) && TOP.test(file)).toSorted((a, b) => a.localeCompare(b))
  const owners: Cache = new Map()
  return await Promise.all(files.map(async file => ({
    path: file,
    owner: await ownerOf(root, path.posix.dirname(file), owners),
    document: await parse(root, file),
  })))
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

async function ownerOf(root: string, directory: string, cache: Cache): Promise<string> {
  let current = directory
  while (current !== '.' && current !== '') {
    const found = await projectName(root, current, cache)
    if (found !== undefined) return found
    current = path.posix.dirname(current)
  }
  throw new LoadError(`${directory}: no project.json above the .feature`)
}

function projectName(root: string, directory: string, cache: Cache): Promise<string | undefined> {
  const cached = cache.get(directory)
  if (cached !== undefined) return cached
  const pending = readName(path.join(root, directory, 'project.json'))
  cache.set(directory, pending)
  return pending
}

async function readName(file: string): Promise<string | undefined> {
  try {
    const data: unknown = JSON.parse(await readFile(file, 'utf8'))
    return typeof data === 'object' && data !== null && 'name' in data && typeof data.name === 'string' ? data.name : undefined
  }
  catch {
    return undefined
  }
}
