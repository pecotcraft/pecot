import { readdirSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

/**
ディレクトリの aws で始まるファイルを読み込み、ファイルが 1 つずつ export するツールごとの表の行を返す。
*/
export async function loadCases<T>(directory: string): Promise<readonly T[]> {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- 渡すのはテストのディレクトリの固定のパス
  const files = readdirSync(directory).filter(file => file.startsWith('aws') && file.endsWith('.ts'))
  const modules = await Promise.all(files.map(async (file) => {
    // eslint-disable-next-line no-restricted-syntax -- 値の型は、表のファイルの型注釈が確かめる
    return await import(pathToFileURL(path.join(directory, file)).href) as Readonly<Record<string, T>>
  }))
  return modules.flatMap(module => Object.values(module))
}
