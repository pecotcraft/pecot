import { execFileSync } from 'node:child_process'

// サーバを作る target。build-cli を持たない project は build を使う
const BUILD_TARGETS: readonly string[] = ['build-cli', 'build']

function isObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function nxJson(repositoryRoot: string, arguments_: readonly string[]): unknown {
  const output = execFileSync('pnpm', ['exec', 'nx', ...arguments_, '--json'], { cwd: repositoryRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 })
  return JSON.parse(output)
}

/**
project の build-cli か build の入力のファイル（nx show target inputs の files）。どちらも無ければ undefined
*/
export function buildTargetInputs(repositoryRoot: string, project: string): string[] | undefined {
  const shown = nxJson(repositoryRoot, ['show', 'project', project])
  const targets = isObject(shown) && isObject(shown['targets']) ? shown['targets'] : {}
  const target = BUILD_TARGETS.find(name => Object.hasOwn(targets, name))
  if (target === undefined) return undefined
  const inputs = nxJson(repositoryRoot, ['show', 'target', 'inputs', `${project}:${target}`])
  const files = isObject(inputs) ? inputs['files'] : undefined
  if (!Array.isArray(files)) throw new TypeError(`nx show target inputs の files を読めません: ${project}:${target}`)
  return files.filter((file): file is string => typeof file === 'string')
}
