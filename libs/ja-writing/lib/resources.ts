// 規則が使う外部の解析器と辞書（資源）の場所。資源は scripts/setup-resources.sh が導入先に組み立てる。
// 導入先は XDG Base Directory の XDG_CACHE_HOME の下。導入のスクリプトでいつでも作り直せるため、キャッシュとして扱う。
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import process from 'node:process'

// 導入が終わった資源の目印。導入のスクリプトが、組み立ての最後に版を書く。
export const VERSION_FILE = '.version'

export const SETUP_SCRIPT = 'libs/ja-writing/scripts/setup-resources.sh'

export function resourcesRoot(environment: Readonly<NodeJS.ProcessEnv> = process.env): string {
  const cache = environment['XDG_CACHE_HOME']
  const base = cache !== undefined && path.isAbsolute(cache) ? cache : path.join(homedir(), '.cache')
  return path.join(base, 'pecot', 'ja-writing')
}

export function resourcePath(name: string, environment: Readonly<NodeJS.ProcessEnv> = process.env): string {
  return path.join(resourcesRoot(environment), name)
}

// 導入が終わっていれば導入先を返し、終わっていなければ undefined を返す。
export function findResource(name: string, environment: Readonly<NodeJS.ProcessEnv> = process.env): string | undefined {
  const directory = resourcePath(name, environment)
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- 導入先は XDG_CACHE_HOME と資源の名前から決まる
  return existsSync(path.join(directory, VERSION_FILE)) ? directory : undefined
}

// 資源が無いときに、規則が報告する文。どの規則も同じ形にする。
export function missingMessage(label: string, name: string, environment: Readonly<NodeJS.ProcessEnv> = process.env): string {
  return `${label} is not installed, so this rule cannot check the document. Run \`bash ${SETUP_SCRIPT} ${name}\` at the repository root to install it in ${resourcePath(name, environment)}.`
}
