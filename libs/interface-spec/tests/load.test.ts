import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { LoadError, loadJson, loadSources, loadYaml } from '../src/infra/load.js'
import { materialize } from './helpers/repository.js'
import { givenStep, givenStepSync, thenStepSync, whenStep } from '../src/vitest/step.js'
import { explains } from '../src/vitest/explains.js'

// When の step で呼び出し、失敗の例外を受け取って Then の step で確かめる。成功したら undefined を返す。
async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise
  }
  catch (error: unknown) {
    return error
  }
  return undefined
}

describe('loadJson and loadYaml', () => {
  it('ファイルが存在しないと、missing の状態を返す', async () => {
    await explains('JSON と YAML のファイルを読み込む `loadJson` と `loadYaml` のテストです。ファイルが存在しない場合に、どちらも `{ kind: \'missing\' }` を返すことを確認します。')
    const root = await givenStep('JSON と YAML のファイルを持たないリポジトリがある', () => materialize('empty'))
    const { json, yaml } = await whenStep('存在しない JSON と YAML のファイルを読み込む', async () => ({
      json: await loadJson(path.join(root, 'none.json')),
      yaml: await loadYaml(path.join(root, 'none.yaml')),
    }))
    thenStepSync('どちらも missing の状態を返す', () => {
      expect(json).toEqual({ kind: 'missing' })
      expect(yaml).toEqual({ kind: 'missing' })
    })
  })

  it('ファイルが存在しない以外の読み取りエラーは、例外として投げる', async () => {
    await explains('JSON と YAML のファイルを読み込む `loadJson` と `loadYaml` のテストです。ファイルでなくディレクトリを渡した場合に、`EISDIR` を含む例外が発生することを確認します。')
    const root = await givenStep('読み込む対象のディレクトリがある', () => materialize('empty'))
    const thrown = await whenStep('ディレクトリを JSON のファイルとして読み込む', () => rejectionOf(loadJson(root)))
    thenStepSync('EISDIR を含む例外が発生する', () => {
      expect(() => {
        throw thrown
      }).toThrow(/EISDIR/u)
    })
  })

  it('json と yaml のファイルを読み込むと、ok の状態とパースしたデータを返す', async () => {
    await explains('JSON と YAML のファイルを読み込む `loadJson` と `loadYaml` のテストです。内容が正しい JSON と YAML のファイルを渡した場合に、どちらも `ok` の状態と、解析したデータを返すことを確認します。')
    const root = await givenStep('リポジトリに、内容の正しい JSON と YAML のファイルがある', async () => {
      const created = await materialize('empty')
      await writeFile(path.join(created, 'a.json'), '{"a":1}')
      await writeFile(path.join(created, 'a.yaml'), 'a: 1\n')
      return created
    })
    const { json, yaml } = await whenStep('JSON と YAML のファイルを読み込む', async () => ({
      json: await loadJson(path.join(root, 'a.json')),
      yaml: await loadYaml(path.join(root, 'a.yaml')),
    }))
    thenStepSync('どちらも ok の状態と、解析したデータを返す', () => {
      expect(json).toEqual({ kind: 'ok', data: { a: 1 } })
      expect(yaml).toEqual({ kind: 'ok', data: { a: 1 } })
    })
  })

  it('YAML に構文エラーが複数あると、すべてのエラーに行番号を付けて返す', async () => {
    await explains('JSON と YAML のファイルを読み込む `loadJson` と `loadYaml` のテストです。キーの重複と括弧の閉じ忘れが 1 つずつある YAML を渡した場合に、`syntax` の状態で、2 行目と 4 行目のエラーを返すことを確認します。')
    const root = await givenStep('リポジトリに、キーの重複と括弧の閉じ忘れのある YAML のファイルがある', async () => {
      const created = await materialize('empty')
      await writeFile(path.join(created, 'a.yaml'), 'a: 1\na: 2\nb: [\n')
      return created
    })
    const state = await whenStep('YAML のファイルを読み込む', () => loadYaml(path.join(root, 'a.yaml')))
    thenStepSync('syntax の状態を返す', () => {
      expect(state.kind).toBe('syntax')
    })
    if (state.kind !== 'syntax') return
    thenStepSync('2 行目と 4 行目のエラーを返す', () => {
      expect(state.problems.map(problem => problem.line)).toEqual([2, 4])
      expect(state.problems[0]?.message).toBe('map keys must be unique')
    })
  })
})

describe('loadSources', () => {
  it('glob が指定されていないと、ソースを 1 件も読み込まない', async () => {
    await explains('plugin のソースファイルを読み込む `loadSources` のテストです。glob を 1 つも渡さなかった場合に、空の配列を返すことを確認します。')
    const root = await givenStep('ソースファイルのあるリポジトリがある', () => materialize('valid'))
    const sources = await whenStep('glob を渡さずにソースを読み込む', () => loadSources(root, 'plugins/pecot-workflow', []))
    thenStepSync('空の配列を返す', () => {
      expect(sources).toEqual([])
    })
  })

  it('glob に一致し、git が追跡しているファイルだけを、パスの順に読み込む', async () => {
    await explains('plugin のソースファイルを読み込む `loadSources` のテストです。追跡されていないファイルも一致する glob の場合、追跡されているファイルだけがパスの順に返り、内容も読み込まれることを確認します。')
    const root = await givenStep('ソースファイルのあるリポジトリがある', () => materialize('valid'))
    await givenStep('glob に一致し、git が追跡していないファイルを作成してある', async () => {
      await mkdir(path.join(root, 'plugins/pecot-workflow/cli/node_modules'), { recursive: true })
      await writeFile(path.join(root, 'plugins/pecot-workflow/cli/node_modules/ignored.py'), 'x = 1\n')
    })
    const sources = await whenStep('glob を渡してソースを読み込む', () => loadSources(root, 'plugins/pecot-workflow', ['cli/**/*.py']))
    thenStepSync('追跡しているファイルだけを、内容とともにパスの順に返す', () => {
      expect(sources.map(source => source.path)).toEqual(['plugins/pecot-workflow/cli/core/session.py'])
      expect(sources[0]?.text).toContain('PECOT_GITHUB_API_URL')
    })
  })

  it('glob が ../../ で plugin の外を指すと、リポジトリ内のライブラリのファイルも読み込む', async () => {
    await explains('plugin のソースファイルを読み込む `loadSources` のテストです。`../../libs/core/src/*.ts` のように plugin の外を指す glob を渡した場合に、リポジトリ内のライブラリのファイルも、パスの順に返ることを確認します。')
    const root = await givenStep('ソースファイルのあるリポジトリがある', () => materialize('valid'))
    await givenStep('リポジトリ内のライブラリのファイルを作成してある', async () => {
      await mkdir(path.join(root, 'libs/core/src/tests'), { recursive: true })
      await writeFile(path.join(root, 'libs/core/src/auth.ts'), 'export const name = 1\n')
      await writeFile(path.join(root, 'libs/core/src/tests/auth.test.ts'), 'export {}\n')
    })
    givenStepSync('ライブラリのファイルを git に追跡させてある', () => {
      execFileSync('git', ['add', '--all'], { cwd: root })
    })
    const sources = await whenStep('plugin の外を指す glob を含めてソースを読み込む', () => loadSources(root, 'plugins/pecot-workflow', ['cli/**/*.py', '../../libs/core/src/*.ts']))
    thenStepSync('ライブラリのファイルも、パスの順に返す', () => {
      expect(sources.map(source => source.path)).toEqual(['libs/core/src/auth.ts', 'plugins/pecot-workflow/cli/core/session.py'])
    })
  })

  it('glob がリポジトリの外を指すと、LoadError を投げる', async () => {
    await explains('plugin のソースファイルを読み込む `loadSources` のテストです。`../../../outside/*.ts` のようにリポジトリの外を指す glob を渡した場合に、`LoadError` が発生することを確認します。')
    const root = await givenStep('ソースファイルのあるリポジトリがある', () => materialize('valid'))
    const thrown = await whenStep('リポジトリの外を指す glob でソースを読み込む', () => rejectionOf(loadSources(root, 'plugins/pecot-workflow', ['../../../outside/*.ts'])))
    thenStepSync('LoadError が発生する', () => {
      expect(thrown).toBeInstanceOf(LoadError)
    })
  })
})

describe('loadSources with a missing or broken repository', () => {
  it('git に登録されていても作業ツリーに存在しないファイルは、読み込みの対象から外す', async () => {
    await explains('plugin のソースファイルを読み込む `loadSources` のテストです。追跡されているファイルを作業ツリーから削除した場合に、そのファイルを読み込まず、空の配列を返すことを確認します。')
    const root = await givenStep('ソースファイルのあるリポジトリがある', () => materialize('valid'))
    await givenStep('git が追跡しているファイルを作業ツリーから削除してある', async () => {
      await rm(path.join(root, 'plugins/pecot-workflow/cli/core/session.py'))
    })
    const sources = await whenStep('glob を渡してソースを読み込む', () => loadSources(root, 'plugins/pecot-workflow', ['cli/**/*.py']))
    thenStepSync('空の配列を返す', () => {
      expect(sources).toEqual([])
    })
  })

  it('root が git リポジトリでないと、LoadError を投げる', async () => {
    await explains('plugin のソースファイルを読み込む `loadSources` のテストです。git リポジトリでないディレクトリを root に指定した場合、`LoadError` が発生することを確認します。')
    const root = await givenStep('git リポジトリでないディレクトリがある', () => mkdtemp(path.join(tmpdir(), 'interface-spec-nogit-')))
    try {
      const thrown = await whenStep('ディレクトリを root にしてソースを読み込む', () => rejectionOf(loadSources(root, 'plugins/pecot-workflow', ['**/*.py'])))
      thenStepSync('LoadError が発生する', () => {
        expect(thrown).toBeInstanceOf(LoadError)
      })
    }
    finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})

describe('syntax errors with a position', () => {
  it('不正な JSON は、エラーの行番号を付けて syntax の状態で返す', async () => {
    await explains('不正な JSON を読み込む `loadJson` のテストです。3 行目でカンマが抜けた JSON を渡した場合に、`syntax` の状態と、行番号 3 のエラーを返すことを確認します。')
    const root = await givenStep('リポジトリに、3 行目でカンマの抜けた JSON のファイルがある', async () => {
      const created = await materialize('empty')
      await writeFile(path.join(created, 'a.json'), '{\n"a": 1\n"b": 2}')
      return created
    })
    const state = await whenStep('JSON のファイルを読み込む', () => loadJson(path.join(root, 'a.json')))
    thenStepSync('syntax の状態と、行番号 3 のエラーを返す', () => {
      expect(state).toEqual({ kind: 'syntax', problems: [{ line: 3, message: 'is not valid JSON' }] })
    })
  })

  it('YAML の alias の展開が過大になると、例外を投げず syntax の状態で返す', async () => {
    await explains('YAML を読み込む `loadYaml` のテストです。1 つの配列を 200 回参照するように alias の展開が過大になる場合、例外を投げず `syntax` の状態を返すことを確認します。')
    const root = await givenStep('リポジトリに、1 つの配列を 200 回参照する YAML のファイルがある', async () => {
      const created = await materialize('empty')
      const item = Array.from({ length: 20 }, (_, index) => String(index)).join(', ')
      const references = Array.from({ length: 200 }, () => '*a').join(', ')
      await writeFile(path.join(created, 'a.yaml'), `a: &a [${item}]\nb: [${references}]\n`)
      return created
    })
    const state = await whenStep('YAML のファイルを読み込む', () => loadYaml(path.join(root, 'a.yaml')))
    thenStepSync('例外を投げず、syntax の状態を返す', () => {
      expect(state.kind).toBe('syntax')
    })
  })
})
