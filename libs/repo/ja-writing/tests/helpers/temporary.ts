// テスト用の一時ディレクトリと、その中のファイルを作る。
import { chmod, mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

export function temporaryDirectory(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), 'pecot-ja-writing-'))
}

export async function writeIn(directory: string, relative: string, content: string | Readonly<Buffer>, mode = 0o644): Promise<string> {
  const file = path.join(directory, relative)
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- テスト用に作った一時ディレクトリの中のパス
  await mkdir(path.dirname(file), { recursive: true })
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- 同上
  await writeFile(file, content)
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- 同上
  await chmod(file, mode)
  return file
}
