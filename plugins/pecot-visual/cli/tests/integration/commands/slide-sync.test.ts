/**
@module-tag component-integration
*/
// commands/slidev-project/sync.ts の integration test。実ファイル・実 symlink で sync を実行する。
// plugin/node_modules を realpath で解決するので、plugin root の node_modules がインストール済みである前提とする。

/* eslint-disable security/detect-non-literal-fs-filename */
import {
  cpSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'

import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { loadConfigFromFile } from 'vite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { isRecord } from '../../_helpers/records.js'
import { compareStrings } from '../../../src/domain/_shared/compare-strings.js'
import { START_SCRIPT_SOURCE } from '../../../src/domain/slidev-project/generated-files.js'
import {
  executeSlideSync,
} from '../../../src/commands/slidev-project/sync.js'
import type { SlideSyncDependencies } from '../../../src/commands/slidev-project/sync.js'
import { runSlideCreate } from '../../../src/commands/slidev-project/create.js'
import { ensureProjectThemeLinked, linkedThemeDefaultDependencies } from '../../../src/commands/slidev-project/linked-theme.js'
import { makeStream } from '../../_helpers/project-directory.js'
import { copyFixtureTheme } from '../../_helpers/theme-fixtures.js'
import { FIXTURE_THEME_NAME } from '../../_helpers/theme-repository.js'
import { readOutput } from '../../_helpers/attach.js'
import type { CapturedStream } from '../../_helpers/project-directory.js'
import { explains } from '../../_helpers/explains.js'
import { testFeature } from '../../_helpers/test-feature.js'
import { givenStep, givenStepSync, thenStepSync, whenStep } from '../../_helpers/step.js'

testFeature('PV-MCP-SLIDE_SYNC')

const HERE = import.meta.dirname
const PLUGIN_ROOT = path.resolve(HERE, '..', '..', '..', '..')
const DEPENDENCY_NODE_MODULES = path.resolve(PLUGIN_ROOT, '..', '..', 'node_modules')

// write を持つ stub をそのまま使う。
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
function asStream(captured: CapturedStream): NodeJS.WritableStream {
  // eslint-disable-next-line no-restricted-syntax -- test 内 stub を NodeJS.WritableStream に narrowing
  return captured as unknown as NodeJS.WritableStream
}

// themeDirectory は、各テストの一時ディレクトリに写した fixture テーマ。
const state = { temporaryRoot: '', themeDirectory: '' }

beforeEach(() => {
  state.temporaryRoot = mkdtempSync(path.join(tmpdir(), 'pecotv-slide-sync-'))
  state.themeDirectory = copyFixtureTheme('with-declaration', path.join(state.temporaryRoot, 'theme-src')).directory
})

afterEach(() => {
  rmSync(state.temporaryRoot, { recursive: true, force: true })
})

function themeSpec(): string {
  return `file:${state.themeDirectory}`
}

function plainDependencies(): SlideSyncDependencies {
  return { pluginRoot: PLUGIN_ROOT, stdout: asStream(makeStream()), stderr: asStream(makeStream()) }
}

function withoutGeneratedFiles(snapshot: ReadonlyMap<string, string>): Map<string, string> {
  return new Map([...snapshot].filter(([name]) => name !== 'vite.config.ts' && name !== 'start.mjs'))
}

async function createThemedProject(): Promise<string> {
  const project = path.join(state.temporaryRoot, 'themed')
  await runSlideCreate(
    project,
    { theme: themeSpec(), force: false },
    {
      pluginRoot: PLUGIN_ROOT,
      stdout: asStream(makeStream()),
      stderr: asStream(makeStream()),
      now: () => 0,
      themeStoreRoot: () => path.join(state.temporaryRoot, 'store'),
    },
  )
  return project
}

describe('executeSlideSync の node_modules', () => {
  it('旧形式の node_modules（symlink 1 本）は、実ディレクトリに置き換え、依存ルートの項目は削除しない', async () => {
    await explains('依存ルートへの symlink 1 本だった `node_modules` を同期する、テストです。2 回同期した場合に、`node_modules` が実ディレクトリになり、依存ルートの項目の数が変わらず、依存ルートの項目ごとのリンクが並ぶことを確認します。')
    const project = await givenStep('テーマを参照する Slidev のプロジェクトが slide_create で作られている', async () => await createThemedProject())
    const dependencyNodeModules = DEPENDENCY_NODE_MODULES
    const itemsBefore = givenStepSync('依存ルートの項目の数が控えられている', () => readdirSync(dependencyNodeModules).length)
    const wasSymlink = givenStepSync('node_modules が依存ルートへの symlink 1 本に置き換えられている', () => {
      rmSync(path.join(project, 'node_modules'), { recursive: true, force: true })
      symlinkSync(path.relative(project, realpathSync(dependencyNodeModules)), path.join(project, 'node_modules'), 'dir')
      return lstatSync(path.join(project, 'node_modules')).isSymbolicLink()
    })

    const shapes = await whenStep('同期を 2 回続け、各回の node_modules の形を控える', async () => {
      const collected: { isDirectory: boolean, isSymbolicLink: boolean }[] = []
      for (let run = 0; run < 2; run += 1) {
        await executeSlideSync(project, plainDependencies())
        const stat = lstatSync(path.join(project, 'node_modules'))
        collected.push({ isDirectory: stat.isDirectory(), isSymbolicLink: stat.isSymbolicLink() })
      }
      return collected
    })

    thenStepSync('同期のたび、node_modules が symlink でなく実ディレクトリになる', () => {
      expect(wasSymlink).toBe(true)
      expect(shapes).toStrictEqual([
        { isDirectory: true, isSymbolicLink: false },
        { isDirectory: true, isSymbolicLink: false },
      ])
    })
    thenStepSync('依存ルートの項目の数が変わらず、項目ごとのリンクが並ぶ', () => {
      expect(readdirSync(dependencyNodeModules).length).toBe(itemsBefore)
      const linked = readdirSync(path.join(project, 'node_modules')).filter(name => name !== '.pecotv-link.json')
      const expected = [...readdirSync(dependencyNodeModules).filter(name => !name.startsWith('.')), '.bin', FIXTURE_THEME_NAME]
      expect(linked.toSorted(compareStrings)).toStrictEqual(expected.toSorted(compareStrings))
    })
  })

  it('レイアウトの仕様に yaml の誤りがあっても同期は成功し、一覧は空で、stderr に誤りのあるファイルを出す', async () => {
    await explains('`executeSlideSync` のレイアウトの仕様の誤りのテストです。`references/sales.yaml` に構文の誤りがある場合に、同期は成功し、レイアウトの一覧が空になり、標準エラー出力へファイルのパスを表示することを確認します。')
    const project = await givenStep('テーマを参照する Slidev のプロジェクトが slide_create で作られている', async () => await createThemedProject())
    const file = givenStepSync('references/sales.yaml の引用符が閉じていない', () => {
      const file = path.join(project, 'references', 'sales.yaml')
      mkdirSync(path.dirname(file), { recursive: true })
      writeFileSync(file, 'layout: sales\ndescription: "sales\n')
      return file
    })
    const stderr = makeStream('stderr')

    const { data } = await whenStep('Slidev のプロジェクトを同期する', async () => await executeSlideSync(
      project,
      { ...plainDependencies(), stderr: asStream(stderr) },
    ))

    thenStepSync('done のイベントと空の一覧を返し、標準エラーに誤りのあるファイルのパスを出力する', () => {
      expect(data).toMatchObject({ event: 'slide.sync.done', layouts: [] })
      expect(stderr.chunks.join('')).toContain(`cannot read the layout reference yaml ${file}`)
    })
  })

  it('同期を 2 回続けて実行しても、同じ項目が同じ向きにリンクされる', async () => {
    await explains('同期を繰り返した場合の、`node_modules` のテストです。同期を 2 回実行した場合に、`vue` のリンク先と `node_modules` の項目の一覧が、1 回目と変わらないことを確認します。')
    const project = await givenStep('テーマを参照する Slidev のプロジェクトが slide_create で作られている', async () => await createThemedProject())
    await givenStep('1 回目の 同期が実行されている', async () => {
      await executeSlideSync(project, plainDependencies())
    })
    const first = givenStepSync('1 回目の vue のリンク先と項目の一覧が控えられている', () => ({
      target: readlinkSync(path.join(project, 'node_modules', 'vue')),
      items: readdirSync(path.join(project, 'node_modules')).toSorted(compareStrings),
    }))
    await whenStep('2 回目の 同期を実行する', async () => {
      await executeSlideSync(project, plainDependencies())
    })
    thenStepSync('2 回目の vue のリンク先と項目の一覧が 1 回目と一致する', () => {
      const target2 = readlinkSync(path.join(project, 'node_modules', 'vue'))
      expect(first.target).toBe(target2)
      expect(readdirSync(path.join(project, 'node_modules')).toSorted(compareStrings)).toStrictEqual(first.items)
    })
  })

  it('node_modules が不正な絶対パスの symlink でも、実ディレクトリとして作り直す', async () => {
    await explains('不正な `node_modules` の同期のテストです。存在しない絶対パス `/abs/wrong` を指す symlink があった場合に、同期で実ディレクトリに作り直され、項目が相対パスのリンクになることを確認します。')
    const project = await givenStep('テーマを参照する Slidev のプロジェクトが slide_create で作られている', async () => await createThemedProject())
    givenStepSync('node_modules が /abs/wrong への symlink に置き換わっている', () => {
      rmSync(path.join(project, 'node_modules'), { recursive: true, force: true })
      symlinkSync('/abs/wrong', path.join(project, 'node_modules'), 'dir')
    })
    await whenStep('不正な symlink の Slidev のプロジェクトを同期する', async () => {
      await executeSlideSync(project, plainDependencies())
    })
    thenStepSync('node_modules が実ディレクトリで、項目が相対パスのリンクになる', () => {
      expect(lstatSync(path.join(project, 'node_modules')).isDirectory()).toBe(true)
      expect(readlinkSync(path.join(project, 'node_modules', 'vue')).startsWith('/')).toBe(false)
    })
  })
})

function git(cwd: string, ...arguments_: readonly string[]): void {
  const environment = { ...process.env }
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) Reflect.deleteProperty(environment, name)
  execFileSync(
    'git',
    ['-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...arguments_],
    { cwd, env: environment, stdio: 'pipe' },
  )
}

describe('executeSlideSync の生成ファイル', () => {
  const THEMES = path.join(HERE, '..', '..', 'fixtures', 'themes')

  /**
  fixture `with-declaration` から、v1.0.0 / v1.0.1 の注釈付きタグを持つ bare リポジトリを作り、その url を返す。
  タグ間で変わるのは `layouts/plain.vue` の 1 行と、v1.0.1 の `peerDependencies` に足した `@vueuse/core` だけ。
  */
  function createThemeRepository(): string {
    const source = path.join(state.temporaryRoot, 'theme-src')
    cpSync(path.join(THEMES, 'with-declaration'), source, { recursive: true })
    const manifestPath = path.join(source, 'package.json')
    writeFileSync(
      manifestPath,
      readFileSync(manifestPath, 'utf8').replace('file:../theme-only-dep', () => `file:${path.join(THEMES, 'theme-only-dep')}`),
      'utf8',
    )
    git(source, 'init', '-q')
    for (const tag of ['v1.0.0', 'v1.0.1']) {
      const layoutPath = path.join(source, 'layouts', 'plain.vue')
      const original = readFileSync(layoutPath, 'utf8').replace(/<p class="version-mark">.*<\/p>\n?/u, '')
      writeFileSync(layoutPath, original.replace('<slot />', () => `<p class="version-mark">mark-${tag}</p>\n    <slot />`), 'utf8')
      if (tag === 'v1.0.1') {
        const manifest = readFileSync(manifestPath, 'utf8')
        writeFileSync(manifestPath, manifest.replace('"vue": "^3.5.44"', () => '"vue": "^3.5.44",\n    "@vueuse/core": "^10.0.0"'), 'utf8')
      }
      git(source, 'add', '-A')
      git(source, 'commit', '-q', '-m', tag)
      git(source, 'tag', '-a', tag, '-m', tag)
    }
    const bare = path.join(state.temporaryRoot, 'theme.git')
    git(state.temporaryRoot, 'clone', '-q', '--bare', source, bare)
    return `file://${bare}`
  }

  const storeRoot = (): string => path.join(state.temporaryRoot, 'store')

  async function createProject(url: string): Promise<string> {
    const project = path.join(state.temporaryRoot, 'versioned')
    await runSlideCreate(
      project,
      { theme: `git+${url}#v1.0.0`, force: false },
      {
        pluginRoot: PLUGIN_ROOT,
        stdout: asStream(makeStream()),
        stderr: asStream(makeStream()),
        now: () => 0,
        themeStoreRoot: storeRoot,
      },
    )
    return project
  }

  function buildDependencies(): SlideSyncDependencies {
    return {
      pluginRoot: PLUGIN_ROOT,
      stdout: asStream(makeStream()),
      stderr: asStream(makeStream()),
      // 取得の置き場を create と揃える。
      ensureThemeLinked: directory => ensureProjectThemeLinked(directory, { ...linkedThemeDefaultDependencies(PLUGIN_ROOT), storeRoot }),
    }
  }

  /**
  node_modules を除く全ファイルの相対パスと内容（symlink は向き先）。
  */
  function snapshotOutsideNodeModules(directory: string): Map<string, string> {
    const entries = new Map<string, string>()
    const walk = (current: string): void => {
      const children = readdirSync(current, { withFileTypes: true })
      for (const entry of children) {
        const target = path.join(current, entry.name)
        const relative = path.relative(directory, target)
        if (relative === 'node_modules') continue
        if (entry.isSymbolicLink()) entries.set(relative, `-> ${readlinkSync(target)}`)
        else if (entry.isDirectory()) {
          entries.set(relative, '<dir>')
          walk(target)
        }
        else entries.set(relative, readFileSync(target, 'utf8'))
      }
    }
    walk(directory)
    return entries
  }

  /**
  生成した設定を vite が設定を読むときと同じ関数で評価し、`resolve.dedupe` を取り出す。
  設定の読み込みは一時ファイルを作るため、スナップショットの比較の後に呼ぶ。
  */
  async function loadDedupe(project: string): Promise<unknown> {
    const loaded = await loadConfigFromFile({ command: 'serve', mode: 'development' }, path.join(project, 'vite.config.ts'), project)
    const resolve: unknown = loaded === null ? undefined : Reflect.get(loaded.config, 'resolve')
    return isRecord(resolve) ? resolve['dedupe'] : undefined
  }

  it('テーマの版を上げて同期すると、vite.config.ts は変わらず、テーマが追加した peer が次の読み込みで dedupe に入る', async () => {
    await explains('テーマの版を `v1.0.0` から `v1.0.1` へ上げた場合の、`slide sync` のテストです。`vite.config.ts` と `node_modules` 以外のファイルが変わらず、`v1.0.1` が追加した `@vueuse/core` が `resolve.dedupe` に加わることを確認します。')
    const url = givenStepSync('v1.0.0 と v1.0.1 のタグを持つテーマのリポジトリがある', () => createThemeRepository())
    const project = await givenStep('v1.0.0 のテーマを参照する Slidev のプロジェクトが slide_create で作られている', async () => await createProject(url))
    const dedupeBefore = await givenStep('同期前の vite.config.ts の resolve.dedupe が読まれている', async () => await loadDedupe(project))
    const configPath = path.join(project, 'vite.config.ts')
    const before = givenStepSync('package.json の版が v1.0.1 へ書き換えられ、同期前のファイルが控えられている', () => {
      const packagePath = path.join(project, 'package.json')
      writeFileSync(packagePath, readFileSync(packagePath, 'utf8').replace('#v1.0.0', '#v1.0.1'), 'utf8')
      return { config: readFileSync(configPath), files: snapshotOutsideNodeModules(project) }
    })

    await whenStep('版を上げた Slidev のプロジェクトを同期する', async () => {
      await executeSlideSync(project, buildDependencies())
    })
    const dedupeAfter = await whenStep('同期後の vite.config.ts の resolve.dedupe を読む', async () => await loadDedupe(project))

    thenStepSync('vite.config.ts と node_modules 以外のファイルが変わっていない', () => {
      expect(readFileSync(configPath).equals(before.config)).toBe(true)
      expect(snapshotOutsideNodeModules(project)).toStrictEqual(before.files)
    })
    thenStepSync('同期前の dedupe は @slidev/client と vue だけで、同期後は v1.0.1 が追加した @vueuse/core が加わる', () => {
      expect(dedupeBefore).toStrictEqual(['@slidev/client', 'vue'])
      expect(dedupeAfter).toStrictEqual(['@slidev/client', 'vue', '@vueuse/core'])
    })
  }, 120_000)

  it('生成ファイルが旧い内容の Slidev のプロジェクトを同期すると、本体の今の内容に書き直す', { timeout: 120_000 }, async () => {
    await explains('生成ファイルが旧い内容の Slidev のプロジェクトに対する、`slide_sync` のテストです。`vite.config.ts` と `start.mjs` が本体の現在の内容に書き直され、`start.mjs` に実行権限が付き、ほかのファイルは変更されないことを確認します。')
    const url = givenStepSync('v1.0.0 と v1.0.1 のタグを持つテーマのリポジトリがある', () => createThemeRepository())
    const project = await givenStep('v1.0.0 のテーマを参照する Slidev のプロジェクトが slide_create で作られている', async () => await createProject(url))
    const configPath = path.join(project, 'vite.config.ts')
    const startPath = path.join(project, 'start.mjs')
    const fixture = givenStepSync('生成ファイルが旧い内容に書き換えられ、同期前のファイルが控えられている', () => {
      const expectedConfig = readOutput(configPath)
      writeFileSync(configPath, 'export default {} // OLD', 'utf8')
      writeFileSync(startPath, 'OLD-START', { mode: 0o644 })
      return { expectedConfig, before: snapshotOutsideNodeModules(project) }
    })

    await whenStep('旧内容の生成ファイルを持つ Slidev のプロジェクトを同期する', async () => {
      await executeSlideSync(project, buildDependencies())
    })

    thenStepSync('vite.config.ts と start.mjs が本体の今の内容に戻り、start.mjs が実行可能になる', () => {
      expect(readOutput(configPath)).toBe(fixture.expectedConfig)
      expect(readOutput(startPath)).toBe(START_SCRIPT_SOURCE)
      expect(statSync(startPath).mode & 0o777).toBe(0o755)
    })
    thenStepSync('生成ファイル以外が変わっていない', () => {
      expect(withoutGeneratedFiles(snapshotOutsideNodeModules(project))).toStrictEqual(withoutGeneratedFiles(fixture.before))
    })
  })
})
