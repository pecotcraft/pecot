/**
作業ツリーの定義書を指す ref。git show の `<ref>:<path>` の ref と同じく、読む先を選びます
*/
export const WORKTREE = 'HEAD'

const SEMVER = /^\d+\.\d+\.\d+$/v

/**
サーバの接続の確かめに渡すもの
*/
export interface ServerToolsOptions {
  readonly plugin: string
  readonly server: string
  readonly tagPattern: string
  readonly readDefinition: (reference: string) => unknown
}

/**
確かめの結果。ref は比べた定義書のタグです
*/
export interface ServerToolsResult {
  readonly ref: string
  readonly missing: readonly string[]
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function arrayAt(value: unknown, key: string): readonly unknown[] {
  if (!isRecord(value)) return []
  const found = new Map(Object.entries(value)).get(key)
  return Array.isArray(found) ? found : []
}

/**
定義書の entries の MCP のツールの名前を並べます
*/
export function definitionTools(definition: unknown): string[] {
  return arrayAt(definition, 'entries')
    .map((entry) => {
      const mcp = isRecord(entry) && isRecord(entry['surfaces']) ? entry['surfaces']['mcp'] : undefined
      return isRecord(mcp) ? mcp['tool'] : undefined
    })
    .filter(tool => typeof tool === 'string')
}

function loadedVersion(init: unknown, plugin: string): string {
  const entry = arrayAt(init, 'plugins').find(item => isRecord(item) && item['name'] === plugin)
  if (!isRecord(entry)) {
    const names = arrayAt(init, 'plugins').map(item => (isRecord(item) ? String(item['name']) : '')).join(', ')
    throw new Error(`system/init の plugins に ${plugin} がありません: ${names || 'なし'}`)
  }
  const version = entry['version']
  if (typeof version !== 'string' || !SEMVER.test(version.split('-', 1)[0] ?? '')) {
    throw new Error(`system/init の plugins の ${plugin} の version が版の形でありません: ${JSON.stringify(version)}`)
  }
  return version
}

/**
system/init の tools に無い、読み込んだ版の定義書のツールを返します
*/
export function missingServerTools(init: unknown, options: Readonly<ServerToolsOptions>): ServerToolsResult {
  const version = loadedVersion(init, options.plugin)
  const reference = options.tagPattern.replace('{version}', () => version)
  const tools = arrayAt(init, 'tools').filter((name): name is string => typeof name === 'string' && name.includes(`${options.server}__`))
  const missing = definitionTools(options.readDefinition(reference)).filter(tool => tools.every(name => !name.endsWith(`__${tool}`)))
  return { ref: reference, missing }
}
