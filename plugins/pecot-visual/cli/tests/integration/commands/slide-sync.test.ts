// commands/slidev-project/sync.ts の integration test。移行前の Slidev のプロジェクト（テンプレートのコピーを持つ形）を tmp 配下に用意し、実ファイル・実 symlink で sync を実行する。
// plugin/node_modules を realpath で解決する。
// そのため cli/package.json の install で、plugin root の node_modules が存在する前提とする。

/* eslint-disable security/detect-non-literal-fs-filename */
import {
  cpSync,
  existsSync,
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
import { mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { loadConfigFromFile } from 'vite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { isRecord } from '../../_helpers/records.js'
import { compareStrings } from '../../../src/domain/_shared/compare-strings.js'
import { START_SCRIPT_SOURCE, viteConfigSource } from '../../../src/domain/slidev-project/generated-files.js'
import {
  errorToReason,
  executeSlideSync,
  runSlideSyncDirectly,
} from '../../../src/commands/slidev-project/sync.js'
import type { SlideSyncDependencies } from '../../../src/commands/slidev-project/sync.js'
import { runSlideCreate } from '../../../src/commands/slidev-project/create.js'
import { ThemeFetchError, themeStoreDirectory } from '../../../src/domain/slidev-theme/store-layout.js'
import { ensureProjectThemeLinked, linkedThemeDefaultDependencies } from '../../../src/commands/slidev-project/linked-theme.js'
import { createLegacyProjectDirectory, makeStream } from '../../_helpers/project-directory.js'
import { copyFixtureTheme } from '../../_helpers/theme-fixtures.js'
import { FIXTURE_THEME_NAME } from '../../_helpers/theme-repository.js'
import { rejectionOf } from '../../_helpers/rejection.js'
import { verifies } from '../../_helpers/verifies.js'
import { themeErrorReason } from '../../../src/domain/slidev-theme/error-reason.js'
import { readOutput } from '../../_helpers/attach.js'
import type { CapturedStream } from '../../_helpers/project-directory.js'
import { explains } from '../../_helpers/explains.js'
import { givenStep, givenStepSync, thenStepSync, whenStep } from '../../_helpers/step.js'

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

// 移行先に使うテーマ。`file:` の絶対パスで指す。
const THEME_NAME = FIXTURE_THEME_NAME
// fixture テーマの layout のうち、hidden を除いた数。
// 内訳は cover / end / link / section / legacy-panel / marked / panel / plain。
const FIXTURE_LAYOUT_COUNT = 8
function themeSpec(): string {
  return `file:${state.themeDirectory}`
}

function plainDependencies(): SlideSyncDependencies {
  return { pluginRoot: PLUGIN_ROOT, stdout: asStream(makeStream()), stderr: asStream(makeStream()) }
}

// 移行の取得先。実 git には出ず、置き場は一時 dir にする。
function migrateDependencies(): SlideSyncDependencies {
  return {
    pluginRoot: PLUGIN_ROOT,
    stdout: asStream(makeStream()),
    stderr: asStream(makeStream()),
    themeStoreRoot: () => path.join(state.temporaryRoot, 'store'),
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

function withoutGeneratedFiles(snapshot: ReadonlyMap<string, string>): Map<string, string> {
  return new Map([...snapshot].filter(([name]) => name !== 'vite.config.ts' && name !== 'start.mjs'))
}

// 移行前の Slidev のプロジェクト（テンプレートのコピーを持つ形）。`slide create` はコピーしないため、helper で写す。
async function setupProjectDirectory(): Promise<string> {
  return await createLegacyProjectDirectory(state.temporaryRoot)
}

describe('runSlideSyncDirectly (smoke)', () => {
  it('移行前の Slidev のプロジェクトに --theme を指定すると、テーマを参照する形へ移し、作品と生成物と .gitignore は残す', async (context) => {
    await verifies(context, 'PV-SLIDE-SYNC-02')
    await explains('`slide sync --theme` による移行のテストです。テンプレートのコピーを持つ Slidev のプロジェクトを移行した場合に、コピーした名前が削除され、`slides.md` の `theme:` の行だけが変わることを確認します。')
    const project = await givenStep('テンプレートのコピーを持つ移行前の Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory())
    const before = await givenStep('作品・生成物・旧名・手直しした生成ファイルが足され、移行前の状態が控えられている', async () => {
      // 作品と生成物
      writeFileSync(path.join(project, 'pages', '_user.md'), 'USER MARKER')
      await mkdir(path.join(project, 'pages', '_custom'), { recursive: true })
      writeFileSync(path.join(project, 'pages', '_custom', 'mine.md'), 'MINE')
      await mkdir(path.join(project, 'public', 'slides', 'images'), { recursive: true })
      writeFileSync(path.join(project, 'public', 'slides', 'images', '_user.png'), 'PNG')
      await mkdir(path.join(project, 'pptx', 'cache'), { recursive: true })
      writeFileSync(path.join(project, 'pptx', 'cache', 'manifest.json'), '{"envHash":"DECK"}')
      // 移行前の写しに残っている名前
      writeFileSync(path.join(project, 'eslint.config.js'), '// legacy')
      writeFileSync(path.join(project, 'deck-lint.config.js'), '// legacy')
      writeFileSync(path.join(project, 'package-lock.json'), '{}')
      // 生成ファイルの手直し
      writeFileSync(path.join(project, 'vite.config.ts'), '// USER PATCH')
      writeFileSync(path.join(project, 'start.mjs'), '// USER PATCH')
      return {
        gitignore: readOutput(path.join(project, '.gitignore')),
        namesBefore: new Set(readdirSync(project)),
        slidesBefore: readOutput(path.join(project, 'slides.md')),
      }
    })

    const summary = await whenStep('--theme を指定して移行前の Slidev のプロジェクトを同期する', async () => await runSlideSyncDirectly(project, { nodeModulesOnly: false, theme: themeSpec() }, migrateDependencies()))

    thenStepSync('移行の種別と、削除した名前が移行前の写しの名前と一致する', () => {
      expect(summary.mode).toBe('migrate')
      // 消した名前は、移行前の写しにあった名前と一致する
      const expectedRemoved = [
        'components', 'composables', 'layouts', 'setup', 'styles', 'utils', 'scripts', 'patches', 'html-base', '.vite',
        'global-bottom.vue', 'eslint.config.js', 'deck-lint.config.js', '.npmrc',
        '.prettierrc.json', '.prettierignore', 'package-lock.json', 'pnpm-lock.yaml', 'pages/_references', 'public/assets',
      ].filter(name => name.includes('/') || before.namesBefore.has(name))
      expect([...summary.removed].toSorted(compareStrings)).toStrictEqual(expectedRemoved.toSorted(compareStrings))
      for (const name of summary.removed) {
        expect(existsSync(path.join(project, name)), `${name} が残っている`).toBe(false)
      }
    })
    thenStepSync('残ったファイルが作品・生成物・.gitignore・本体の書いたものだけになる', () => {
      // 残るのは作品・生成物・.gitignore・本体が書いたファイル・node_modules だけ
      expect(readdirSync(project).toSorted(compareStrings)).toStrictEqual(
        ['.gitignore', 'node_modules', 'package.json', 'pages', 'pptx', 'public', 'slides.md', 'start.mjs', 'vite.config.ts'],
      )
      expect(readFileSync(path.join(project, 'pages', '_user.md'), 'utf8')).toBe('USER MARKER')
      expect(readFileSync(path.join(project, 'pages', '_custom', 'mine.md'), 'utf8')).toBe('MINE')
      expect(readdirSync(path.join(project, 'pages')).toSorted(compareStrings)).toStrictEqual(
        ['_custom', '_user.md', 'cover.md', 'end.md', 'section.md'],
      )
      expect(readdirSync(path.join(project, 'public'))).toStrictEqual(['slides'])
      expect(readFileSync(path.join(project, 'public', 'slides', 'images', '_user.png'), 'utf8')).toBe('PNG')
      expect(readFileSync(path.join(project, 'pptx', 'cache', 'manifest.json'), 'utf8')).toBe('{"envHash":"DECK"}')
      expect(readOutput(path.join(project, '.gitignore'))).toBe(before.gitignore)
    })
    thenStepSync('slides.md の theme: の行だけが変わった', () => {
      // slides.md は theme: の行だけが変わる
      expect(readOutput(path.join(project, 'slides.md'))).toBe(
        before.slidesBefore.replace('theme: none', () => `theme: ${THEME_NAME}`),
      )
    })
    thenStepSync('package.json がテーマ 1 つだけの依存になった', () => {
      // package.json は Slidev のプロジェクトの名前と、テーマ 1 つだけの依存
      const migratedPackage: unknown = JSON.parse(readOutput(path.join(project, 'package.json')))
      expect(migratedPackage).toStrictEqual({
        name: 'demo',
        version: '0.0.0',
        private: true,
        type: 'module',
        dependencies: { [THEME_NAME]: `file:${path.relative(project, state.themeDirectory)}` },
      })
    })
    thenStepSync('手直しした vite.config.ts と start.mjs が本体の生成物に戻った', () => {
      // 生成ファイルは、手直しがあっても本体の生成物で書き直される。/theme/ の配信を含む
      expect(readOutput(path.join(project, 'vite.config.ts'))).toBe(viteConfigSource({ themeName: THEME_NAME }))
      expect(readOutput(path.join(project, 'start.mjs'))).toBe(START_SCRIPT_SOURCE)
    })
    thenStepSync('node_modules の相対 symlink が依存ルートとテーマを指す', () => {
      // node_modules が実ディレクトリで、項目ごとの相対 symlink が依存ルートとテーマを指す
      const nodeModules = path.join(project, 'node_modules')
      expect(lstatSync(nodeModules).isDirectory()).toBe(true)
      expect(lstatSync(nodeModules).isSymbolicLink()).toBe(false)
      const linkPath = path.join(nodeModules, 'vue')
      expect(lstatSync(linkPath).isSymbolicLink()).toBe(true)
      expect(readlinkSync(linkPath).startsWith('/')).toBe(false)
      expect(realpathSync(linkPath)).toBe(realpathSync(path.join(DEPENDENCY_NODE_MODULES, 'vue')))
      const themeLink = path.join(nodeModules, ...THEME_NAME.split('/'))
      expect(realpathSync(themeLink)).toBe(realpathSync(state.themeDirectory))
    })
  })

  it('移行前の Slidev のプロジェクトに --theme を指定しないと、theme-required のエラーで止まり、何も変更しない', async () => {
    await explains('`--theme` を指定しない移行のテストです。移行前の Slidev のプロジェクトを同期した場合に、`SlideSyncUsageError`（理由 `theme-required`）が発生することを確認します。`node_modules` 以外が変更されないことも確認します。')
    const project = await givenStep('テンプレートのコピーを持つ移行前の Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory())
    const before = givenStepSync('移行前のファイルと node_modules/vue のリンク先が控えられている', () => ({
      files: snapshotOutsideNodeModules(project),
      vueLink: readlinkSync(path.join(project, 'node_modules', 'vue')),
    }))

    const thrown = await whenStep('--theme なしで移行前の Slidev のプロジェクトを同期し、拒否された理由を受け取る', async () => await rejectionOf(runSlideSyncDirectly(project, { nodeModulesOnly: false }, migrateDependencies())))

    thenStepSync('SlideSyncUsageError が theme-required の理由で投げられ、Slidev のプロジェクトが変わらない', () => {
      expect(thrown).toMatchObject({ name: 'SlideSyncUsageError', reason: 'theme-required' })
    })
    thenStepSync('node_modules 以外のファイルとリンク先が変わっていない', () => {
      expect(snapshotOutsideNodeModules(project)).toStrictEqual(before.files)
      expect(readlinkSync(path.join(project, 'node_modules', 'vue'))).toBe(before.vueLink)
    })
  })

  it('取得できないテーマを指定すると、何も削除せずに止まる', async () => {
    await explains('存在しないテーマを指定した移行のテストです。取得できない `file:` のテーマを渡した場合に、テーマの取得エラーが発生し、Slidev のプロジェクトのファイルが何も変更されないことを確認します。')
    const project = await givenStep('テンプレートのコピーを持つ移行前の Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory())
    const before = givenStepSync('移行前のファイルが控えられている', () => snapshotOutsideNodeModules(project))

    const thrown = await whenStep('存在しないテーマを指定して同期し、拒否された理由を受け取る', async () => await rejectionOf(runSlideSyncDirectly(
      project,
      { nodeModulesOnly: false, theme: `file:${path.join(state.temporaryRoot, 'no-such-theme')}` },
      migrateDependencies(),
    )))

    thenStepSync('テーマの取得エラーが理由つきで投げられ、Slidev のプロジェクトが変わらない', () => {
      expect(thrown).toBeInstanceOf(Error)
      expect(themeErrorReason(thrown)).toBeDefined()
    })
    thenStepSync('Slidev のプロジェクトのファイルが変わっていない', () => {
      expect(snapshotOutsideNodeModules(project)).toStrictEqual(before)
    })
  })

  it('--node-modules-only を指定すると、ファイルには触れず、node_modules だけを作り直す', async () => {
    await explains('`--node-modules-only` の同期のテストです。`node_modules` を削除して同期した場合に、`node_modules` が作り直され、手を加えた `vite.config.ts`・`start.mjs`・`pages` は変更されないことを確認します。')
    const project = await givenStep('テンプレートのコピーを持つ移行前の Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory())
    const before = givenStepSync('生成ファイルが手直しされ、node_modules が削除されている', () => {
      // 生成ファイルを改変して、書き直されないことを見る
      writeFileSync(path.join(project, 'vite.config.ts'), '// USER PATCH')
      writeFileSync(path.join(project, 'start.mjs'), '// USER START')
      const snapshot = {
        vite: readOutput(path.join(project, 'vite.config.ts')),
        pages: readdirSync(path.join(project, 'pages')).toSorted(compareStrings),
      }
      // node_modules を消した状態で sync を呼ぶ
      rmSync(path.join(project, 'node_modules'), { recursive: true, force: true })
      return snapshot
    })

    await whenStep('node_modules を削除した Slidev のプロジェクトを --node-modules-only で同期する', async () => {
      await runSlideSyncDirectly(project, { nodeModulesOnly: true }, {
        pluginRoot: PLUGIN_ROOT,
        stdout: asStream(makeStream()),
        stderr: asStream(makeStream()),
      })
    })

    thenStepSync('手直しした生成ファイルと pages が変わっていない', () => {
      expect(readOutput(path.join(project, 'vite.config.ts'))).toBe(before.vite)
      expect(readdirSync(path.join(project, 'pages')).toSorted(compareStrings)).toStrictEqual(before.pages)
      expect(readFileSync(path.join(project, 'vite.config.ts'), 'utf8')).toBe('// USER PATCH')
      expect(readFileSync(path.join(project, 'start.mjs'), 'utf8')).toBe('// USER START')
    })
    thenStepSync('node_modules が実ディレクトリで vue の symlink を持つ', () => {
      expect(lstatSync(path.join(project, 'node_modules')).isDirectory()).toBe(true)
      expect(lstatSync(path.join(project, 'node_modules', 'vue')).isSymbolicLink()).toBe(true)
    })
  })

  it('旧形式の node_modules（symlink 1 本）は、実ディレクトリに置き換え、依存ルートの項目は削除しない', async () => {
    await explains('依存ルートへの symlink 1 本だった `node_modules` を同期する、テストです。2 回同期した場合に、`node_modules` が実ディレクトリになり、依存ルートの項目の数が変わらず、依存ルートの項目ごとのリンクが並ぶことを確認します。')
    const project = await givenStep('テンプレートのコピーを持つ移行前の Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory())
    const dependencyNodeModules = DEPENDENCY_NODE_MODULES
    const itemsBefore = givenStepSync('依存ルートの項目の数が控えられている', () => readdirSync(dependencyNodeModules).length)
    const wasSymlink = givenStepSync('node_modules が依存ルートへの symlink 1 本に置き換えられている', () => {
      rmSync(path.join(project, 'node_modules'), { recursive: true, force: true })
      symlinkSync(path.relative(project, realpathSync(dependencyNodeModules)), path.join(project, 'node_modules'), 'dir')
      return lstatSync(path.join(project, 'node_modules')).isSymbolicLink()
    })

    const shapes = await whenStep('--node-modules-only の同期を 2 回続け、各回の node_modules の形を控える', async () => {
      const collected: { isDirectory: boolean, isSymbolicLink: boolean }[] = []
      for (let run = 0; run < 2; run += 1) {
        await runSlideSyncDirectly(project, { nodeModulesOnly: true }, {
          pluginRoot: PLUGIN_ROOT,
          stdout: asStream(makeStream()),
          stderr: asStream(makeStream()),
        })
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
      const expected = [...readdirSync(dependencyNodeModules).filter(name => !name.startsWith('.')), '.bin']
      expect(linked.toSorted(compareStrings)).toStrictEqual(expected.toSorted(compareStrings))
    })
  })

  it('同期を 2 回続けて実行しても、同じ項目が同じ向きにリンクされる', async () => {
    await explains('同期を繰り返した場合の、`node_modules` のテストです。`--node-modules-only` を 2 回実行した場合に、`vue` のリンク先と `node_modules` の項目の一覧が、1 回目と変わらないことを確認します。')
    const project = await givenStep('テンプレートのコピーを持つ移行前の Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory())
    await givenStep('1 回目の --node-modules-only の同期が実行されている', async () => {
      await runSlideSyncDirectly(project, { nodeModulesOnly: true }, {
        pluginRoot: PLUGIN_ROOT,
        stdout: asStream(makeStream()),
        stderr: asStream(makeStream()),
      })
    })
    const first = givenStepSync('1 回目の vue のリンク先と項目の一覧が控えられている', () => ({
      target: readlinkSync(path.join(project, 'node_modules', 'vue')),
      items: readdirSync(path.join(project, 'node_modules')).toSorted(compareStrings),
    }))
    await whenStep('2 回目の --node-modules-only の同期を実行する', async () => {
      await runSlideSyncDirectly(project, { nodeModulesOnly: true }, {
        pluginRoot: PLUGIN_ROOT,
        stdout: asStream(makeStream()),
        stderr: asStream(makeStream()),
      })
    })
    thenStepSync('2 回目の vue のリンク先と項目の一覧が 1 回目と一致する', () => {
      const target2 = readlinkSync(path.join(project, 'node_modules', 'vue'))
      expect(first.target).toBe(target2)
      expect(readdirSync(path.join(project, 'node_modules')).toSorted(compareStrings)).toStrictEqual(first.items)
    })
  })

  it('移行を 2 回実行すると、2 回目はリンクの作り直しだけを行い、使わなかった --theme を警告に表示する', async () => {
    await explains('移行済みの Slidev のプロジェクトに、もう一度 `--theme` を指定する場合のテストです。2 回目の結果が `relink` になり、削除した名前が空で、`--theme was not used` の警告が 1 件表示され、`node_modules` 以外が変わらないことを確認します。')
    const project = await givenStep('テンプレートのコピーを持つ移行前の Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory())
    givenStepSync('作品のページ _user.md が足されている', () => {
      writeFileSync(path.join(project, 'pages', '_user.md'), 'USER MARKER')
    })
    await givenStep('--theme 付きで Slidev のプロジェクトが 1 回目に移行されている', async () => {
      await runSlideSyncDirectly(project, { nodeModulesOnly: false, theme: themeSpec() }, migrateDependencies())
    })
    const afterFirst = givenStepSync('1 回目の移行後のファイルと vue のリンク先が控えられている', () => ({
      files: snapshotOutsideNodeModules(project),
      vueLink: readlinkSync(path.join(project, 'node_modules', 'vue')),
    }))

    const second = await whenStep('同じ --theme で Slidev のプロジェクトを 2 回目に移行する', async () => await runSlideSyncDirectly(project, { nodeModulesOnly: false, theme: themeSpec() }, migrateDependencies()))

    thenStepSync('2 回目の結果が relink で、削除なし・警告 1 件を返す', () => {
      expect(second.mode).toBe('relink')
      expect(second.removed).toStrictEqual([])
      expect(second.warnings).toHaveLength(1)
      expect(second.warnings[0]).toContain('theme was not used')
    })
    thenStepSync('ファイルとリンクが 1 回目の移行後から変わっていない', () => {
      expect(snapshotOutsideNodeModules(project)).toStrictEqual(afterFirst.files)
      expect(readlinkSync(path.join(project, 'node_modules', 'vue'))).toBe(afterFirst.vueLink)
      const themeLink = path.join(project, 'node_modules', ...THEME_NAME.split('/'))
      expect(realpathSync(themeLink)).toBe(realpathSync(state.themeDirectory))
    })
  })

  it('node_modules が不正な絶対パスの symlink でも、実ディレクトリとして作り直す', async () => {
    await explains('不正な `node_modules` の同期のテストです。存在しない絶対パス `/abs/wrong` を指す symlink があった場合に、`--node-modules-only` で実ディレクトリに作り直され、項目が相対パスのリンクになることを確認します。')
    const project = await givenStep('テンプレートのコピーを持つ移行前の Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory())
    givenStepSync('node_modules が /abs/wrong への symlink に置き換わっている', () => {
      rmSync(path.join(project, 'node_modules'), { recursive: true, force: true })
      symlinkSync('/abs/wrong', path.join(project, 'node_modules'), 'dir')
    })
    await whenStep('不正な symlink の Slidev のプロジェクトを --node-modules-only で同期する', async () => {
      await runSlideSyncDirectly(project, { nodeModulesOnly: true }, {
        pluginRoot: PLUGIN_ROOT,
        stdout: asStream(makeStream()),
        stderr: asStream(makeStream()),
      })
    })
    thenStepSync('node_modules が実ディレクトリで、項目が相対パスのリンクになる', () => {
      expect(lstatSync(path.join(project, 'node_modules')).isDirectory()).toBe(true)
      expect(readlinkSync(path.join(project, 'node_modules', 'vue')).startsWith('/')).toBe(false)
    })
  })
})

describe('executeSlideSync (smoke)', () => {
  it('nodeModulesOnly の成功は slide.sync.done に dir と nodeModulesOnly を載せる', async () => {
    await explains('`executeSlideSync` の成功時の結果のテストです。`nodeModulesOnly` を指定して同期が成功した場合は、`slide.sync.done` のイベントへ `dir` と `nodeModulesOnly` が含まれることを確認します。')
    const project = await givenStep('テンプレートのコピーを持つ移行前の Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory())

    const { data } = await whenStep('slide_sync を nodeModulesOnly で実行する', async () => await executeSlideSync(
      { dir: project, nodeModulesOnly: true },
      plainDependencies(),
    ))

    thenStepSync('done のイベントが dir と nodeModulesOnly を返す', () => {
      expect(data).toMatchObject({ event: 'slide.sync.done', dir: project, nodeModulesOnly: true })
    })
  })

  it('存在しない dir は dir-not-found の失敗になる', async () => {
    await explains('`executeSlideSync` の `dir` の検証のテストです。存在しない `dir` を指定した場合に、例外が発生し、理由が `dir-not-found` になることを確認します。')
    const input = givenStepSync('executeSlideSync に渡す入力がある', () => [
      { dir: path.join(state.temporaryRoot, 'never-exists'), nodeModulesOnly: false },
      plainDependencies(),
    ] satisfies Parameters<typeof executeSlideSync>)
    const error = await whenStep('存在しない dir で slide_sync を実行し、拒否された理由を受け取る', async () => await rejectionOf(executeSlideSync(...input)))

    thenStepSync('失敗の理由が dir-not-found になる', () => {
      expect(errorToReason(error)).toBe('dir-not-found')
    })
  })

  it('移行すると、data に移行後のレイアウトの一覧と移行の情報を載せる', async () => {
    await explains('`executeSlideSync` の移行のテストです。移行前の Slidev のプロジェクトを `theme` つきで同期した場合に、結果へ移行後のレイアウトの一覧と、削除したファイルを含む移行の情報が含まれることを確認します。')
    const project = await givenStep('テンプレートのコピーを持つ移行前の Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory())

    const { data } = await whenStep('slide_sync を theme 付きで実行して移行する', async () => await executeSlideSync({ dir: project, theme: themeSpec(), nodeModulesOnly: false }, migrateDependencies()))

    thenStepSync('done のイベントがテーマ名と削除した名前を返す', () => {
      expect(data).toMatchObject({ event: 'slide.sync.done', theme: { name: THEME_NAME } })
      const migration = data['migration']
      const removed = isRecord(migration) ? migration['removed'] : undefined
      expect(Array.isArray(removed) ? removed : []).toStrictEqual(expect.arrayContaining(['layouts', 'pages/_references']))
    })
    thenStepSync('移行後のレイアウトの一覧と分類が空でない', () => {
      // 移行後はテーマを引けるので、一覧は空ではない。
      expect(data['categories']).not.toHaveLength(0)
      expect(data['layouts']).toHaveLength(FIXTURE_LAYOUT_COUNT)
    })
  })

  it('移行前の形のまま nodeModulesOnly を指すと、テーマを引けないため一覧は空で、stderr に理由を出す', async () => {
    await explains('`executeSlideSync` の移行前の Slidev のプロジェクトのテストです。テーマを参照していない Slidev のプロジェクトへ `nodeModulesOnly` を指定した場合に、レイアウトの一覧が空になり、標準エラー出力へ理由を表示することを確認します。')
    const project = await givenStep('テンプレートのコピーを持つ移行前の Slidev のプロジェクトが置かれている', async () => await setupProjectDirectory())
    const stderr = makeStream('stderr')

    const { data } = await whenStep('テーマを参照しない Slidev のプロジェクトを nodeModulesOnly で同期する', async () => await executeSlideSync(
      { dir: project, nodeModulesOnly: true },
      { ...plainDependencies(), stderr: asStream(stderr) },
    ))

    thenStepSync('レイアウトの一覧・分類・移行の情報が空になる', () => {
      expect(data['categories']).toEqual([])
      expect(data['layouts']).toEqual([])
      expect(data['migration']).toBeNull()
    })
    thenStepSync('標準エラーが読めない理由とテーマを参照しない旨を出力する', () => {
      expect(stderr.chunks.join('')).toContain('cannot read layout catalog')
      expect(stderr.chunks.join('')).toContain('does not reference a theme')
    })
  })
})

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

describe('slide_sync の node_modules_only (テーマを参照する Slidev のプロジェクト)', () => {
  it('node_modules を削除した Slidev のプロジェクトを同期すると、package.json の spec のテーマでリンクを作り直し、レイアウトの一覧を出力する', async (context) => {
    await verifies(context, 'PV-SLIDE-SYNC-05')
    await explains('テーマを参照する Slidev のプロジェクトに対する、`slide sync --node-modules-only --json` のテストです。`node_modules` を削除した場合に、テーマのリンクが作り直され、レイアウト 8 件が出力され、`slides.md` は変更されないことを確認します。')
    const project = await givenStep('テーマを参照する Slidev のプロジェクトが slide_create で作られている', async () => await createThemedProject())
    givenStepSync('node_modules が削除されている', () => {
      rmSync(path.join(project, 'node_modules'), { recursive: true, force: true })
    })

    const { data } = await whenStep('node_modules の無い Slidev のプロジェクトを nodeModulesOnly で同期する', async () => await executeSlideSync(
      { dir: project, nodeModulesOnly: true },
      plainDependencies(),
    ))

    thenStepSync('done のイベントがレイアウトの件数を返す', () => {
      expect(data).toMatchObject({ event: 'slide.sync.done', nodeModulesOnly: true })
      expect(data['layouts']).toHaveLength(FIXTURE_LAYOUT_COUNT)
    })
    thenStepSync('テーマのリンクが本体を指し、slides.md の theme: が更新される', () => {
      expect(realpathSync(path.join(project, 'node_modules', FIXTURE_THEME_NAME))).toBe(realpathSync(state.themeDirectory))
      // 作品領域は触らない。
      expect(readOutput(path.join(project, 'slides.md'))).toContain(`theme: ${THEME_NAME}`)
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

    const { data } = await whenStep('Slidev のプロジェクトを nodeModulesOnly で同期する', async () => await executeSlideSync(
      { dir: project, nodeModulesOnly: true },
      { ...plainDependencies(), stderr: asStream(stderr) },
    ))

    thenStepSync('done のイベントと空の一覧を返し、標準エラーに誤りのあるファイルのパスを出力する', () => {
      expect(data).toMatchObject({ event: 'slide.sync.done', layouts: [] })
      expect(stderr.chunks.join('')).toContain(`cannot read the layout reference yaml ${file}`)
    })
  })

  it('テーマの取得に失敗したら、theme-<reason> と文言で止まる', async () => {
    await explains('`executeSlideSync` のテーマの取得に失敗した場合のテストです。テーマの取得が失敗した場合に、例外が発生し、理由が `theme-tag` で、メッセージに原因の説明が含まれることを確認します。')
    const project = await givenStep('テーマを参照する Slidev のプロジェクトが slide_create で作られている', async () => await createThemedProject())

    const error = await whenStep('テーマの取得が tag で失敗する依存で同期し、拒否された理由を受け取る', async () => await rejectionOf(executeSlideSync(
      { dir: project, nodeModulesOnly: true },
      { ...plainDependencies(), ensureThemeLinked: () => Promise.reject(new ThemeFetchError('tag not found in the theme source: v9.9.9 (fix: check the tag name)', 'tag')) },
    )))

    thenStepSync('失敗が theme-tag の理由で投げられ、原因を示す文言を含む', () => {
      expect(errorToReason(error)).toBe('theme-tag')
      expect(error instanceof Error ? error.message : '').toContain('check the tag name')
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

describe('slide sync (移行済みの Slidev のプロジェクトで、依存の版を替えて通常の sync を打つ)', () => {
  const FIXTURE_THEME_NAME = 'slidev-theme-pecotv-test-declared'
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

    await whenStep('版を上げた Slidev のプロジェクトを通常の sync で同期する', async () => {
      await executeSlideSync({ dir: project, nodeModulesOnly: false }, buildDependencies())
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

  const REWRITE_CASES: readonly { name: string, nodeModulesOnly: boolean, id: string }[] = [
    { name: '通常の sync', nodeModulesOnly: false, id: 'PV-SLIDE-SYNC-04' },
    { name: '--node-modules-only', nodeModulesOnly: true, id: 'PV-SLIDE-SYNC-05' },
  ]
  it.for(REWRITE_CASES)('旧内容の生成ファイルがある移行済みの Slidev のプロジェクトは、$name で本体の今の内容に書き直す', { timeout: 120_000 }, async (row, context) => {
    await verifies(context, row.id)
    await explains(`生成ファイルが旧い内容の、移行済みの Slidev のプロジェクトに対する、\`slide sync\`（${row.name}）のテストです。\`vite.config.ts\` と \`start.mjs\` が本体の現在の内容に書き直され、\`start.mjs\` に実行権限が付き、ほかのファイルは変更されないことを確認します。`)
    const { nodeModulesOnly } = row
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
      await executeSlideSync({ dir: project, nodeModulesOnly }, buildDependencies())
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

  it('依存の版を書き換えて同期すると、新しい版のテーマでリンクを作り直し、node_modules 以外は変更しない', async (context) => {
    await verifies(context, 'PV-SLIDE-SYNC-03')
    await explains('`package.json` の依存の版を `v1.0.0` から `v1.0.1` へ書き換えた場合の、`slide sync --json` のテストです。`v1.0.1` のテーマの置き場へリンクされ、結果のイベントに新しい版が含まれ、`node_modules` 以外は変わらないことを確認します。')
    const url = givenStepSync('v1.0.0 と v1.0.1 のタグを持つテーマのリポジトリがある', () => createThemeRepository())
    const project = await givenStep('v1.0.0 のテーマを参照する Slidev のプロジェクトが slide_create で作られている', async () => await createProject(url))
    const before = givenStepSync('package.json の版が v1.0.1 に書き換えられ、同期前のファイルが控えられている', () => {
      const packagePath = path.join(project, 'package.json')
      writeFileSync(packagePath, readFileSync(packagePath, 'utf8').replace('#v1.0.0', '#v1.0.1'), 'utf8')
      return snapshotOutsideNodeModules(project)
    })
    const { data } = await whenStep('版を書き換えた Slidev のプロジェクトを通常の sync で同期する', async () => await executeSlideSync({ dir: project, nodeModulesOnly: false }, buildDependencies()))

    // eslint-disable-next-line no-restricted-syntax -- data の theme を検証用に narrowing
    const theme = data['theme'] as { name: string, spec: string, directory: string }
    thenStepSync('done のイベントが結果のテーマの名前・版・置き場を返す', () => {
      expect(data).toMatchObject({ event: 'slide.sync.done', nodeModulesOnly: false })
      expect(theme.name).toBe(FIXTURE_THEME_NAME)
      expect(theme.spec.endsWith('#v1.0.1')).toBe(true)
      const expectedDirectory = path.join(themeStoreDirectory(storeRoot(), { url, tag: 'v1.0.1' }), 'package')
      expect(theme.directory).toBe(expectedDirectory)
    })
    thenStepSync('node_modules のテーマのリンクが v1.0.1 の置き場を指す', () => {
      const expectedDirectory = path.join(themeStoreDirectory(storeRoot(), { url, tag: 'v1.0.1' }), 'package')
      expect(realpathSync(path.join(project, 'node_modules', FIXTURE_THEME_NAME))).toBe(realpathSync(expectedDirectory))
    })
    thenStepSync('node_modules 以外が変わらず、テーマの実体を複写していない', () => {
      // node_modules のほかは、内容と一覧が変わらない（自動 lint と一覧の読み取りを含む）。
      expect(snapshotOutsideNodeModules(project)).toStrictEqual(before)
      for (const copied of ['layouts', 'components', 'styles', 'setup', 'public/assets']) {
        expect(existsSync(path.join(project, copied)), `${copied} が複写されている`).toBe(false)
      }
    })
  }, 120_000)

  it('package.json が JSON として読めない移行済みの Slidev のプロジェクトは、theme-unlinked のエラーで止まり、何も書き換えない', async () => {
    await explains('`package.json` が不正な Slidev のプロジェクトに対する、`slide sync --json` のテストです。`slide.sync.error` のイベントに理由 `theme-unlinked` が含まれ、終了コードが 1 になり、ファイルが書き換わらないことを確認します。')
    const url = givenStepSync('v1.0.0 と v1.0.1 のタグを持つテーマのリポジトリがある', () => createThemeRepository())
    const project = await givenStep('v1.0.0 のテーマを参照する Slidev のプロジェクトが slide_create で作られている', async () => await createProject(url))
    const packagePath = path.join(project, 'package.json')
    const broken = '{ "dependencies": { "x": "1" '
    const before = givenStepSync('package.json が JSON として読めない中身になり、同期前のファイルが控えられている', () => {
      writeFileSync(packagePath, broken, 'utf8')
      return snapshotOutsideNodeModules(project)
    })
    const error = await whenStep('package.json が不正な Slidev のプロジェクトを同期し、拒否された理由を受け取る', async () => await rejectionOf(executeSlideSync({ dir: project, nodeModulesOnly: false }, buildDependencies())))

    thenStepSync('失敗の理由が theme-unlinked になる', () => {
      expect(errorToReason(error)).toBe('theme-unlinked')
    })
    thenStepSync('package.json とファイルが書き換わっていない', () => {
      expect(readFileSync(packagePath, 'utf8')).toBe(broken)
      expect(existsSync(path.join(project, 'layouts'))).toBe(false)
      expect(snapshotOutsideNodeModules(project)).toStrictEqual(before)
    })
  }, 120_000)
})
