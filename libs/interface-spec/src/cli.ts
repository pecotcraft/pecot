import { realpathSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { checkCommandsMd, writeCommandsMd } from './commands-md.js'
import { BORROWED_MAP, POSIX_MAP } from './domain/field-map.js'
import { buildRequirements } from './domain/requirements.js'
import { loadFeatures } from './infra/features.js'
import { loadSubjects } from './infra/subjects.js'
import { LoadError } from './infra/load.js'
import { linkRepository } from './links-repository.js'
import { validateRepository } from './validate-repository.js'

export interface Output {
  readonly stdout: (text: string) => void
  readonly stderr: (text: string) => void
}

const USAGE = 'usage: interface-spec validate [--root <dir>]\n       interface-spec links [--root <dir>]\n       interface-spec commands-md (--check | --write) [--root <dir>]\n       interface-spec requirements [--root <dir>]\n       interface-spec field-map'

export function defaultRoot(): string {
  return path.resolve(import.meta.dirname, '../../..')
}

function parseArguments(rest: readonly string[], flags: readonly string[]): { root: string, flag?: string } | undefined {
  let root = defaultRoot()
  const found: string[] = []
  for (let index = 0; index < rest.length; index++) {
    const argument = rest[index] ?? ''
    if (argument === '--root') {
      const value = rest[index + 1]
      if (value === undefined) return undefined
      root = path.resolve(value)
      index++
    }
    else if (flags.includes(argument)) found.push(argument)
    else return undefined
  }
  if (flags.length === 0) return found.length === 0 ? { root } : undefined
  const [flag] = found
  return flag !== undefined && found.length === 1 ? { root, flag } : undefined
}

export async function run(argv: readonly string[], output: Output): Promise<number> {
  const [command, ...rest] = argv
  if (command === 'field-map' && rest.length === 0) {
    output.stdout(`${JSON.stringify({ posix: POSIX_MAP, borrowed: BORROWED_MAP }, undefined, 2)}\n`)
    return 0
  }
  const parsed = command === 'validate' || command === 'links' || command === 'commands-md' || command === 'requirements'
    ? parseArguments(rest, command === 'commands-md' ? ['--check', '--write'] : [])
    : undefined
  if (parsed === undefined) {
    output.stderr(`${USAGE}\n`)
    return 2
  }
  try {
    if (command === 'requirements') {
      const { requirements, problems } = buildRequirements(await loadFeatures(parsed.root), await loadSubjects(parsed.root))
      for (const line of problems) output.stderr(`${line}\n`)
      if (problems.length > 0) return 1
      output.stdout(`${JSON.stringify(requirements, undefined, 2)}\n`)
      return 0
    }
    if (command === 'commands-md' && parsed.flag === '--write') {
      const written = await writeCommandsMd(parsed.root)
      for (const line of written) output.stdout(`${line}\n`)
      return 0
    }
    const lines = await check(command, parsed.root)
    for (const line of lines) output.stderr(`${line}\n`)
    return lines.length === 0 ? 0 : 1
  }
  catch (error) {
    output.stderr(`error: ${describeFailure(error)}\n`)
    return 2
  }
}

async function check(command: string | undefined, root: string): Promise<string[]> {
  if (command === 'validate') return validateRepository(root)
  if (command === 'links') return linkRepository(root)
  return checkCommandsMd(root)
}

// 読み込みの失敗は LoadError が `<path>: <code>` を持つ。終了コード 1（指摘あり）と見分けるため 2 で終わる。
function describeFailure(error: unknown): string {
  if (error instanceof LoadError) return error.message
  if (error instanceof Error && 'code' in error && typeof error.code === 'string') return error.code
  return error instanceof Error ? (error.message.split('\n', 1)[0] ?? 'unknown') : 'unknown'
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await run(process.argv.slice(2), {
    stdout: text => process.stdout.write(text),
    stderr: text => process.stderr.write(text),
  })
}
