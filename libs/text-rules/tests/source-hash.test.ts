/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリとパッケージルート配下で、利用者入力ではない。 */
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { globSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { attachOutput } from '../../../tools/living-docs/src/vitest/attach.js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { givenStep, givenStepSync, thenStep, thenStepSync, whenStep } from '../../../tools/living-docs/src/vitest/step.js'
import { explains } from './helpers/explains.js'
import { testFeature } from './helpers/test-feature.js'

testFeature('PV-ALL-MAINTENANCE')

const execFileAsync = promisify(execFile)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const script = path.join(root, 'bin/source-hash.mjs')
const scriptUrl = pathToFileURL(script).href

// .mjs を TypeScript から直接 import すると型解決と lint が落ちるので、子プロセスで呼ぶ。
async function evaluate(target: string, expression: string): Promise<string> {
  const code = `import { sourceFiles, sourceHash } from ${JSON.stringify(scriptUrl)}\nconst root = ${JSON.stringify(target)}\nconsole.log(${expression})`
  const { stdout, stderr } = await execFileAsync(process.execPath, ['--input-type=module', '-e', code])
  attachOutput(`node --input-type=module -e ${expression}`, 0, stdout, stderr)
  return stdout.trim()
}

const hashOf = (target: string): Promise<string> => evaluate(target, 'sourceHash(root)')
function toStrings(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every((item): item is string => typeof item === 'string')) throw new TypeError('文字列の配列ではありません')
  return value
}

const filesOf = async (target: string): Promise<string[]> => toStrings(JSON.parse(await evaluate(target, 'JSON.stringify(sourceFiles(root))')))

async function put(base: string, relative: string, content: string): Promise<void> {
  const file = path.join(base, relative)
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, content)
}

describe('source-hash', () => {
  let directory = ''

  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'source-hash-'))
    await put(directory, 'package.json', '{}')
    await put(directory, 'index.ts', 'export {}')
    await put(directory, 'src/a.ts', 'a')
    await put(directory, 'bin/b.ts', 'b')
  })

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it('同じソースから 2 回求めると、同じハッシュになる', async () => {
    await explains('パッケージのソースファイルのハッシュを求める `sourceHash` のテストです。同じディレクトリから 2 回求めた場合に、どちらも同じ値になることを確認します。')
    const target = givenStepSync('ソースファイルを置いた一時のディレクトリがある', () => directory)
    const hashes = await whenStep('同じディレクトリのハッシュを 2 回求める', async () => [await hashOf(target), await hashOf(target)])
    thenStepSync('2 回のハッシュが同じ値になる', () => {
      expect(hashes[0]).toBe(hashes[1])
    })
  })

  it('src のファイルの内容が変わると、ハッシュが変わる', async () => {
    await explains('パッケージのソースファイルのハッシュを求める `sourceHash` のテストです。`src/a.ts` の内容を書き換えた場合に、書き換える前と違う値になることを確認します。')
    const before = await givenStep('変更前のハッシュを求めてある', () => hashOf(directory))
    const after = await whenStep('src/a.ts の内容を書き換えて、ハッシュを求める', async () => {
      await put(directory, 'src/a.ts', 'changed')
      return await hashOf(directory)
    })
    thenStepSync('書き換えた後のハッシュが、変更前と違う値になる', () => {
      expect(after).not.toBe(before)
    })
  })

  it('ソースのファイルが増えると、ハッシュが変わる', async () => {
    await explains('パッケージのソースファイルのハッシュを求める `sourceHash` のテストです。`bin/c.mjs` を追加した場合に、追加する前と違う値になることを確認します。')
    const before = await givenStep('変更前のハッシュを求めてある', () => hashOf(directory))
    const after = await whenStep('bin/c.mjs を追加して、ハッシュを求める', async () => {
      await put(directory, 'bin/c.mjs', 'c')
      return await hashOf(directory)
    })
    thenStepSync('追加した後のハッシュが、変更前と違う値になる', () => {
      expect(after).not.toBe(before)
    })
  })

  it('ファイルの名前だけが変わっても、ハッシュが変わる', async () => {
    await explains('パッケージのソースファイルのハッシュを求める `sourceHash` のテストです。内容を変えずに `src/a.ts` の名前を変更した場合に、変更する前と違う値になることを確認します。')
    const before = await givenStep('変更前のハッシュを求めてある', () => hashOf(directory))
    const after = await whenStep('src/a.ts の名前だけを変更して、ハッシュを求める', async () => {
      await rename(path.join(directory, 'src/a.ts'), path.join(directory, 'src/renamed.ts'))
      return await hashOf(directory)
    })
    thenStepSync('名前を変更した後のハッシュが、変更前と違う値になる', () => {
      expect(after).not.toBe(before)
    })
  })

  it('隣り合うファイルの間で内容の一部を移すと、ハッシュが変わる', async () => {
    await explains('パッケージのソースファイルのハッシュを求める `sourceHash` のテストです。2 つのファイルを連結した内容が同じになるように境界をずらした場合に、ずらす前と違う値になることを確認します。')
    const before = await givenStep('src/a.ts と lib/b.ts を置き、ハッシュを求めてある', async () => {
      await put(directory, 'src/a.ts', 'ab')
      await put(directory, 'src/b.ts', 'c')
      return await hashOf(directory)
    })
    const after = await whenStep('連結した内容を変えずに境界をずらして、ハッシュを求める', async () => {
      await put(directory, 'src/a.ts', 'a')
      await put(directory, 'src/b.ts', 'bc')
      return await hashOf(directory)
    })
    thenStepSync('境界をずらした後のハッシュが、ずらす前と違う値になる', () => {
      expect(after).not.toBe(before)
    })
  })

  it('ファイルへのシンボリックリンクは、ハッシュの対象に含める', async () => {
    await explains('ハッシュの対象のファイルを求める `sourceFiles` のテストです。`src/link.ts` が実ファイルへのシンボリックリンクの場合に、対象の一覧に含まれることを確認します。')
    await givenStep('実ファイルへのシンボリックリンク src/link.ts がある', async () => {
      await put(directory, 'real.txt', 'real')
      await symlink(path.join(directory, 'real.txt'), path.join(directory, 'src/link.ts'))
    })
    const files = await whenStep('ハッシュの対象のファイルを取得する', () => filesOf(directory))
    thenStepSync('対象の一覧に src/link.ts が含まれる', () => {
      expect(files).toContain('src/link.ts')
    })
  })

  it('tests・dist・node_modules・coverage の下にファイルを追加しても、ハッシュは変わらない', async () => {
    await explains('パッケージのソースファイルのハッシュを求める `sourceHash` のテストです。これらのディレクトリの下にファイルを追加した場合に、ハッシュが変わらず、対象の一覧にも含まれないことを確認します。')
    const before = await givenStep('変更前のハッシュを求めてある', () => hashOf(directory))
    const result = await whenStep('除外されるディレクトリの下にファイルを追加して、ハッシュと対象のファイルを取得する', async () => {
      await put(directory, 'tests/x.test.ts', 'x')
      await put(directory, 'dist/y.js', 'y')
      await put(directory, 'node_modules/z/index.js', 'z')
      await put(directory, 'coverage/w.json', 'w')
      return { hash: await hashOf(directory), files: await filesOf(directory) }
    })
    thenStepSync('ハッシュが変わらず、追加したファイルが対象の一覧に含まれない', () => {
      expect(result.hash).toBe(before)
      expect(result.files).toEqual(['bin/b.ts', 'index.ts', 'package.json', 'src/a.ts'])
    })
  })

  it('対象のファイルやディレクトリが存在しなくても、空の一覧を返す', async () => {
    await explains('ハッシュの対象のファイルを求める `sourceFiles` のテストです。ソースを 1 つも持たない空のディレクトリを渡した場合に、エラーにならず空の配列を返すことを確認します。')
    const empty = await givenStep('ソースを 1 つも持たない空のディレクトリがある', () => mkdtemp(path.join(tmpdir(), 'source-hash-empty-')))
    try {
      const files = await whenStep('ハッシュの対象のファイルを取得する', () => filesOf(empty))
      thenStepSync('空の配列を返す', () => {
        expect(files).toEqual([])
      })
    }
    finally {
      await rm(empty, { recursive: true, force: true })
    }
  })

  it('実際のパッケージで、ビルドの対象のファイルがすべてハッシュの対象に含まれる', async () => {
    await explains('ハッシュの対象のファイルを求める `sourceFiles` のテストです。`index.ts` および `src`・`bin` の下に実在するファイルが、すべて対象の一覧に含まれることを確認します。')
    // git は使わない。pre-push の hook は GIT_DIR を子プロセスへ渡し、cwd を変えた git ls-files が空になる。
    const expected = givenStepSync('tsconfig.build.json の include に当たる実在のファイルがある', () => globSync(['index.ts', 'src/**/*', 'bin/**/*'], { cwd: root })
      .filter(name => statSync(path.join(root, name)).isFile()))
    const files = await whenStep('実際のパッケージのハッシュの対象のファイルを取得する', () => filesOf(root))
    thenStepSync('ビルドの対象のファイルがすべて対象の一覧に含まれる', () => {
      expect(expected.length).toBeGreaterThan(0)
      for (const name of expected) expect(files).toContain(name)
    })
  })

  it('スクリプトを直接実行すると、64 桁の 16 進数を 1 行で出力し、パッケージのハッシュと一致する', async () => {
    await explains('`source-hash.mjs` を直接実行するテストです。実行した場合に、64 桁の 16 進数を 1 行で標準出力へ出力し、その値が `sourceHash` の結果と一致することを確認します。')
    const file = givenStepSync('ハッシュを求めるスクリプトがある', () => script)
    const { stdout, stderr } = await whenStep('スクリプトを直接実行する', () => execFileAsync(process.execPath, [file]))
    attachOutput('node bin/source-hash.mjs', 0, stdout, stderr)
    await thenStep('64 桁の 16 進数を 1 行で出力し、パッケージのハッシュと一致する', async () => {
      expect(stdout).toMatch(/^[0-9a-f]{64}\n$/)
      expect(stdout.trim()).toBe(await hashOf(root))
    })
  })
})
