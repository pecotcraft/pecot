// infra/_shared/dependency-root.ts の unit test。同梱と永続層（`${データ置き場}/mcp-dist`）の 2 つの依存ルートの切り替えを固定する。
// 依存ルートの判定は代表パッケージが引けるかで決まるので、一時ツリーにも実体を置く（tests/_helpers/dependency-probes.ts）。

/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリ配下のみ */
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  areRuntimeDependenciesInstalled,
  dataDirectory,
  dependencyRoots,
  existingDependencyNodeModules,
  isRuntimeLayerInstalled,
  pluginDependencyRoot,
  resolveDependency,
  resolveTalkDirectoryNodeModules,
  runtimeDependencyRoot,
  runtimeInstallStampPath,
  themeStoreRoot,
  stateFileDirectory,
} from '../../../src/infra/_shared/dependency-root.js'
import type * as PluginRoot from '../../../src/infra/_shared/plugin-root.js'
import { seedDependencyRoot } from '../../_helpers/dependency-probes.js'
import { stubNoDataDirectory } from '../../_helpers/no-data-directory.js'
import { useTemporaryDirectory } from '../../_helpers/temporary-directory.js'
import { explains } from '../../_helpers/explains.js'
import { givenStep, givenStepSync, thenStepSync, whenStepSync } from '../../_helpers/step.js'

const pluginRootOverride: { value?: string } = vi.hoisted(() => ({}))

vi.mock('../../../src/infra/_shared/plugin-root.js', async (importOriginal) => {
  const actual = await importOriginal<typeof PluginRoot>()
  return { resolvePluginRoot: () => pluginRootOverride.value ?? actual.resolvePluginRoot() }
})

/**
プラグインルート（resolvePluginRoot）を、このテストの間だけ差し替える。
*/
function stubPluginRoot(root: string): void {
  pluginRootOverride.value = root
}

const temporaryRoot = useTemporaryDirectory('pecotv-dependency-root-', { resolveRealPath: true })

afterEach(() => {
  vi.unstubAllEnvs()
  delete pluginRootOverride.value
  rmSync(temporaryRoot(), { recursive: true, force: true })
})

/**
`<temporaryRoot()>/<name>` を依存ルート (probe 入りの node_modules 付き) として作る。
*/
function createRoot(name: string, packages: readonly string[] = []): string {
  const root = temporaryRoot(name)
  seedDependencyRoot(root, packages)
  return root
}

/**
node_modules は在るが probe が 1 つも引けないルート。
*/
function createEmptyRoot(name: string): string {
  const root = temporaryRoot(name)
  mkdirSync(path.join(root, 'node_modules'), { recursive: true })
  return root
}

/**
永続層の実体 (`<データ置き場>/mcp-dist`) を作り、CLAUDE_PLUGIN_DATA を stub する。
*/
function createRuntimeRoot(packages: readonly string[] = []): string {
  const data = temporaryRoot('data')
  const runtime = path.join(data, 'mcp-dist')
  seedDependencyRoot(runtime, packages)
  vi.stubEnv('CLAUDE_PLUGIN_DATA', data)
  return runtime
}

/**
永続層に install stamp を置く。
*/
function writeStamp(stamp: string): void {
  const stampPath = runtimeInstallStampPath()
  if (stampPath === undefined) throw new Error('データ置き場を stub してから呼ぶこと')
  writeFileSync(stampPath, `${stamp}\n`, 'utf8')
}

describe('ルートの解決', () => {
  it('永続層はデータ置き場の mcp-dist として返し、データ置き場を決められなければ undefined を返す', async () => {
    await explains('永続層（単体配布の依存を置く場所）のルートを返す `runtimeDependencyRoot` のテストです。`CLAUDE_PLUGIN_DATA` を指定すると、その下の `mcp-dist` を返し、データ置き場を決められない場合は `undefined` を返すことを確認します。')
    const dataPath = givenStepSync('データ置き場の候補 /fake/data', () => '/fake/data')

    const roots = whenStepSync('データ置き場を指定した場合と、決められない場合で、永続層のルートを求める', () => {
      vi.stubEnv('CLAUDE_PLUGIN_DATA', dataPath)
      const withData = runtimeDependencyRoot()

      stubNoDataDirectory()
      return { withData, withoutData: runtimeDependencyRoot() }
    })

    thenStepSync('データ置き場の下の mcp-dist を返し、決められなければ undefined を返す', () => {
      expect(roots.withData).toBe(path.join('/fake/data', 'mcp-dist'))
      expect(roots.withoutData).toBeUndefined()
    })
  })

  it('永続層のルートは、ディレクトリを作成せずに、パスだけを返す', async () => {
    await explains('`runtimeDependencyRoot` のテストです。存在しないデータ置き場を指定した場合に、`mcp-dist` のパスを返し、データ置き場のディレクトリは作成しないことを確認します。')
    const data = givenStepSync('存在しないデータ置き場のパス', () => {
      const data = temporaryRoot('not-created', 'data')
      vi.stubEnv('CLAUDE_PLUGIN_DATA', data)
      return data
    })

    const root = whenStepSync('永続層のルートを求める', () => runtimeDependencyRoot())

    thenStepSync('mcp-dist のパスを返し、データ置き場のディレクトリは作られない', () => {
      expect(root).toBe(path.join(data, 'mcp-dist'))
      expect(existsSync(data)).toBe(false)
    })
  })

  it('同梱の依存ルートは、プラグインルートと同じ場所を返す', async () => {
    await explains('`pluginDependencyRoot` のテストです。環境変数 `CLAUDE_PLUGIN_ROOT` を指定した場合に、同梱の依存ルートとしてプラグインルートと同じパスを返すことを確認します。')
    givenStepSync('プラグインルートが /plugins/pecot-visual', () => {
      stubPluginRoot('/plugins/pecot-visual')
    })

    const root = whenStepSync('同梱の依存ルートを求める', () => pluginDependencyRoot())

    thenStepSync('プラグインルートと同じパスを返す', () => {
      expect(root).toBe('/plugins/pecot-visual')
    })
  })

  it('依存ルートを探す順序は、プラグイン側、永続層の順にする', async () => {
    await explains('依存ルートの候補を返す `dependencyRoots` のテストです。`CLAUDE_PLUGIN_ROOT` と `CLAUDE_PLUGIN_DATA` を指定した場合に、プラグインのパス、永続層の `mcp-dist` の順に並べて返すことを確認します。')
    givenStepSync('プラグインルートと、データ置き場の指定', () => {
      stubPluginRoot('/plugins/pecot-visual')
      vi.stubEnv('CLAUDE_PLUGIN_DATA', '/fake/data')
    })

    const roots = whenStepSync('依存ルートの候補を求める', () => dependencyRoots())

    thenStepSync('プラグインのパス、永続層の mcp-dist の順に並べて返す', () => {
      expect(roots).toEqual([
        '/plugins/pecot-visual',
        path.join('/fake/data', 'mcp-dist'),
      ])
    })
  })

  it('永続層を決められなければ、プラグインのパスだけを返す', async () => {
    await explains('`dependencyRoots` のテストです。永続層のデータ置き場を決められない場合に、プラグインのパスだけを返すことを確認します。')
    givenStepSync('プラグインルートがあり、データ置き場を決められない状態', () => {
      stubPluginRoot('/plugins/pecot-visual')
      stubNoDataDirectory()
    })

    const roots = whenStepSync('依存ルートの候補を求める', () => dependencyRoots())

    thenStepSync('プラグインのパスだけを返す', () => {
      expect(roots).toEqual(['/plugins/pecot-visual'])
    })
  })

  it('インストール済みの印（install stamp）は永続層の直下に置き、場所を決められなければ undefined を返す', async () => {
    await explains('インストール済みの印のパスを返す `runtimeInstallStampPath` のテストです。永続層の直下の `.pecotv-runtime-stamp` を返し、データ置き場を決められない場合は `undefined` を返すことを確認します。')
    const dataPath = givenStepSync('データ置き場の候補 /fake/data', () => '/fake/data')

    const stamps = whenStepSync('データ置き場を指定した場合と、決められない場合で、印のパスを求める', () => {
      vi.stubEnv('CLAUDE_PLUGIN_DATA', dataPath)
      const withData = runtimeInstallStampPath()

      stubNoDataDirectory()
      return { withData, withoutData: runtimeInstallStampPath() }
    })

    thenStepSync('永続層の直下の .pecotv-runtime-stamp を返し、決められなければ undefined を返す', () => {
      expect(stamps.withData)
        .toBe(path.join('/fake/data', 'mcp-dist', '.pecotv-runtime-stamp'))
      expect(stamps.withoutData).toBeUndefined()
    })
  })
})

describe('themeStoreRoot', () => {
  it('CLAUDE_PLUGIN_DATA が指定されていれば、その下の themes をテーマの置き場として返す', async () => {
    await explains('テーマの置き場を返す `themeStoreRoot` のテストです。`CLAUDE_PLUGIN_DATA` を指定した場合に、その下の `themes` を返すことを確認します。')
    givenStepSync('CLAUDE_PLUGIN_DATA の指定', () => {
      vi.stubEnv('CLAUDE_PLUGIN_DATA', '/fake/data')
    })

    const root = whenStepSync('テーマの置き場を求める', () => themeStoreRoot())

    thenStepSync('CLAUDE_PLUGIN_DATA の下の themes を返す', () => {
      expect(root).toBe(path.join('/fake/data', 'themes'))
    })
  })

  it('CLAUDE_PLUGIN_DATA が空で PLUGIN_DATA が指定されていれば、その下の themes を返す', async () => {
    await explains('`themeStoreRoot` のテストです。`CLAUDE_PLUGIN_DATA` が空で、`PLUGIN_DATA` を指定した場合に、`PLUGIN_DATA` の下の `themes` を返すことを確認します。')
    givenStepSync('空の CLAUDE_PLUGIN_DATA と、PLUGIN_DATA の指定', () => {
      vi.stubEnv('CLAUDE_PLUGIN_DATA', '')
      vi.stubEnv('PLUGIN_DATA', '/fake/standalone')
    })

    const root = whenStepSync('テーマの置き場を求める', () => themeStoreRoot())

    thenStepSync('PLUGIN_DATA の下の themes を返す', () => {
      expect(root).toBe(path.join('/fake/standalone', 'themes'))
    })
  })

  it('どちらの環境変数も指定されず、置き場を決められなければ undefined を返す', async () => {
    await explains('`themeStoreRoot` のテストです。データ置き場を決められない場合に、`undefined` を返すことを確認します。')
    givenStepSync('データ置き場の環境変数がすべて無い状態', () => {
      stubNoDataDirectory()
    })

    const root = whenStepSync('テーマの置き場を求める', () => themeStoreRoot())

    thenStepSync('undefined を返す', () => {
      expect(root).toBeUndefined()
    })
  })
})
describe('resolvePluginRoot', () => {
  it('CLAUDE_PLUGIN_ROOT があっても読まず、自身の置き場所から求める', async () => {
    await explains('`resolvePluginRoot` のテストです。環境変数 `CLAUDE_PLUGIN_ROOT` を指定していても、その値は使わず、自身の置き場所から求めたパスを返すことを確認します。')
    const { actual, testDirectory } = await givenStep('CLAUDE_PLUGIN_ROOT を差し替えた状態と、本物のプラグインルートの解決', async () => {
      const actual = await vi.importActual<typeof PluginRoot>('../../../src/infra/_shared/plugin-root.js')
      stubPluginRoot('/plugins/installed/pecot-visual')

      const testDirectory = path.dirname(fileURLToPath(import.meta.url))
      return { actual, testDirectory }
    })

    const root = whenStepSync('プラグインルートを求める', () => actual.resolvePluginRoot())

    thenStepSync('差し替えた値ではなく、自身の置き場所から求めたパスを返す', () => {
      expect(root).toBe(path.resolve(testDirectory, '../../../..'))
    })
  })
})

describe('stateFileDirectory', () => {
  it('プラグインルートの node_modules が実在すればそこを返す', async () => {
    await explains('`stateFileDirectory` のテストです。プラグインルートの `node_modules` が存在する場合に、そのパスを返すことを確認します。')
    const pluginRoot = givenStepSync('node_modules のあるプラグインルート', () => {
      const pluginRoot = createRoot('plugin')
      stubPluginRoot(pluginRoot)
      vi.stubEnv('CLAUDE_PLUGIN_DATA', temporaryRoot('empty-data'))
      return pluginRoot
    })

    const directory = whenStepSync('状態ファイルの置き場を求める', () => stateFileDirectory())

    thenStepSync('プラグインルートの node_modules を返す', () => {
      expect(directory).toBe(path.join(pluginRoot, 'node_modules'))
    })
  })
})

describe('existingDependencyNodeModules', () => {
  // ここだけは「実在するか」で選ぶ。取得ロック (flock) の置き場所を決めるためで、
  // flock(1) は親ディレクトリが無いとロックファイルを作れない。

  it('プラグイン側の node_modules が存在すれば、それを返す', async () => {
    await explains('存在する依存の `node_modules` を返す `existingDependencyNodeModules` のテストです。プラグイン側と永続層の両方に依存があるときに、プラグイン側の `node_modules` を返すことを確認します。')
    const pluginRoot = givenStepSync('プラグイン側と永続層の両方にある依存', () => {
      const pluginRoot = createRoot('plugin')
      stubPluginRoot(pluginRoot)
      createRuntimeRoot()
      return pluginRoot
    })

    const directory = whenStepSync('存在する依存の node_modules を求める', () => existingDependencyNodeModules())

    thenStepSync('プラグイン側の node_modules を返す', () => {
      expect(directory).toBe(path.join(pluginRoot, 'node_modules'))
    })
  })

  it('プラグイン側に依存が存在しなければ、永続層の node_modules を返す', async () => {
    await explains('`existingDependencyNodeModules` のテストです。プラグイン側にパッケージがなく、永続層だけにある場合は、永続層の `node_modules` を返すことを確認します。')
    const runtime = givenStepSync('パッケージのないプラグイン側と、依存のある永続層', () => {
      stubPluginRoot(temporaryRoot('absent'))
      return createRuntimeRoot()
    })

    const directory = whenStepSync('存在する依存の node_modules を求める', () => existingDependencyNodeModules())

    thenStepSync('永続層の node_modules を返す', () => {
      expect(directory).toBe(path.join(runtime, 'node_modules'))
    })
  })

  it('どちらにも依存が存在しなければ、undefined を返す', async () => {
    await explains('`existingDependencyNodeModules` のテストです。プラグイン側と永続層のどちらにも依存が存在しない場合は、`undefined` を返すことを確認します。')
    givenStepSync('プラグイン側と永続層の両方に依存が無い状態', () => {
      stubPluginRoot(temporaryRoot('absent'))
      vi.stubEnv('CLAUDE_PLUGIN_DATA', temporaryRoot('empty-data'))
    })

    const directory = whenStepSync('存在する依存の node_modules を求める', () => existingDependencyNodeModules())

    thenStepSync('undefined を返す', () => {
      expect(directory).toBeUndefined()
    })
  })
})

describe('resolveTalkDirectoryNodeModules', () => {
  // talk-dir の symlink 先。create / sync が deps で受けた依存ルートと食い違わせないため、引数で受ける。
  // create / sync が deps 経由で受け取った値と食い違わせないため。
  it('引数の依存ルートを優先し、プラグインルートは見ない', async () => {
    await explains('`resolveTalkDirectoryNodeModules` のテストです。依存ルートを引数で渡した場合に、プラグインルートは参照せず、引数の依存ルートの `node_modules` を返すことを確認します。')
    const pluginRoot = givenStepSync('引数にする依存ルートと、別のプラグインルートと永続層', () => {
      const pluginRoot = createRoot('plugin')
      stubPluginRoot(temporaryRoot('other'))
      createRuntimeRoot()
      return pluginRoot
    })

    const directory = whenStepSync('その依存ルートを引数に、talk-dir の node_modules を求める', () => resolveTalkDirectoryNodeModules(pluginRoot))

    thenStepSync('引数の依存ルートの node_modules を返す', () => {
      expect(directory).toBe(path.join(pluginRoot, 'node_modules'))
    })
  })

  it('プラグインルートに node_modules が存在しなければ、永続層の node_modules を返す', async () => {
    await explains('`resolveTalkDirectoryNodeModules` のテストです。単体配布のようにプラグインルートに依存がなく、永続層だけにある場合は、永続層の `node_modules` を返すことを確認します。')
    const runtime = givenStepSync('依存のある永続層だけ', () => createRuntimeRoot())

    const directory = whenStepSync('プラグインルートに依存のない配布先を引数に、talk-dir の node_modules を求める', () => resolveTalkDirectoryNodeModules(temporaryRoot('dist-pkg')))

    thenStepSync('永続層の node_modules を返す', () => {
      expect(directory).toBe(path.join(runtime, 'node_modules'))
    })
  })

  it('node_modules が存在しても代表のパッケージを解決できなければ、次の候補のルートを使う', async () => {
    // npm が版衝突で `<配布パッケージ>/node_modules` を掘った場合。存在だけで選ぶと
    // symlink が依存を含まないツリーを指し、runtime_setup が永続層へ install した実体と食い違う。
    await explains('`resolveTalkDirectoryNodeModules` のテストです。プラグインルートの `node_modules` が空で、永続層に依存がある場合に、存在だけで選ばず、永続層の `node_modules` を返すことを確認します。')
    const { pluginRoot, runtime } = givenStepSync('依存の引けない浅い node_modules と、依存のある永続層', () => {
      const pluginRoot = createEmptyRoot('plugin-shallow')
      const runtime = createRuntimeRoot()
      return { pluginRoot, runtime }
    })

    const directory = whenStepSync('浅い node_modules を引数に、talk-dir の node_modules を求める', () => resolveTalkDirectoryNodeModules(pluginRoot))

    thenStepSync('存在だけで選ばず、次の候補の永続層の node_modules を返す', () => {
      expect(directory).toBe(path.join(runtime, 'node_modules'))
    })
  })

  it('どの候補でも代表のパッケージを解決できなければ、undefined を返す', async () => {
    await explains('`resolveTalkDirectoryNodeModules` のテストです。プラグインルートの `node_modules` が空で、永続層も存在しない場合に、`undefined` を返すことを確認します。')
    const pluginRoot = givenStepSync('依存の引けない空の node_modules と、空のデータ置き場', () => {
      vi.stubEnv('CLAUDE_PLUGIN_DATA', temporaryRoot('empty-data'))
      return createEmptyRoot('plugin-empty')
    })

    const directory = whenStepSync('talk-dir の node_modules を求める', () => resolveTalkDirectoryNodeModules(pluginRoot))

    thenStepSync('undefined を返す', () => {
      expect(directory).toBeUndefined()
    })
  })

  it('データ置き場を決められなければ、永続層を候補に入れず、プラグインルートだけを使う', async () => {
    // 場所を決められない永続層を候補に混ぜると undefined を join して不正なパスを掘る。
    await explains('`resolveTalkDirectoryNodeModules` のテストです。データ置き場を決められない場合に、プラグインルートに依存があればその `node_modules` を返し、なければ `undefined` を返すことを確認します。')
    const { pluginRoot, emptyRoot } = givenStepSync('依存のあるプラグインルートと、依存の引けない空のルートがあり、データ置き場を決められない状態', () => {
      const pluginRoot = createRoot('plugin-only')
      const emptyRoot = createEmptyRoot('plugin-empty-no-home')
      stubNoDataDirectory()
      return { pluginRoot, emptyRoot }
    })

    const directories = whenStepSync('それぞれのルートを引数に、talk-dir の node_modules を求める', () => ({
      withPackages: resolveTalkDirectoryNodeModules(pluginRoot),
      empty: resolveTalkDirectoryNodeModules(emptyRoot),
    }))

    thenStepSync('依存のあるルートだけが使われ、空のルートは undefined になる', () => {
      expect(directories.withPackages).toBe(path.join(pluginRoot, 'node_modules'))
      expect(directories.empty).toBeUndefined()
    })
  })
})

/**
開発ツリーの形（<repository>/plugins/pecot-visual）を作る。依存は repository の node_modules にだけ置く。
*/
function createWorkspace(packages: readonly string[]): { repository: string, plugin: string } {
  const repository = createRoot('repository')
  writeFileSync(path.join(repository, 'pnpm-workspace.yaml'), `packages:\n${packages.map(entry => `  - '${entry}'`).join('\n')}\n`, 'utf8')
  const plugin = temporaryRoot('repository', 'plugins', 'pecot-visual')
  mkdirSync(plugin, { recursive: true })
  return { repository, plugin }
}

describe('開発ツリーの workspace root', () => {
  it('上位の workspace が対象のルートを packages に含む場合は、その workspace の node_modules を返す', async () => {
    await explains('開発ツリーの workspace root を使う場合の `resolveTalkDirectoryNodeModules` のテストです。上位の `packages` が `plugins/pecot-visual` を含むと、その上位の `node_modules` を返すことを確認します。')
    const { repository, plugin } = givenStepSync('plugins/pecot-visual を packages に含む上位の workspace', () => {
      const { repository, plugin } = createWorkspace(['libs/*', 'plugins/pecot-visual'])
      vi.stubEnv('CLAUDE_PLUGIN_DATA', temporaryRoot('no-data'))
      return { repository, plugin }
    })

    const directory = whenStepSync('対象のルートを引数に、talk-dir の node_modules を求める', () => resolveTalkDirectoryNodeModules(plugin))

    thenStepSync('上位の workspace の node_modules を返す', () => {
      expect(directory).toBe(path.join(repository, 'node_modules'))
    })
  })

  it('packages に glob を指定した場合も、対象のルートに一致すれば、その workspace を使う', async () => {
    await explains('`resolveTalkDirectoryNodeModules` のテストです。上位の `packages` が `plugins/*` のような glob で、対象のルートと一致すると、その上位の `node_modules` を返すことを確認します。')
    const { repository, plugin } = givenStepSync('packages が plugins/* の glob の上位の workspace', () => createWorkspace(['plugins/*']))

    const directory = whenStepSync('対象のルートを引数に、talk-dir の node_modules を求める', () => resolveTalkDirectoryNodeModules(plugin))

    thenStepSync('上位の workspace の node_modules を返す', () => {
      expect(directory).toBe(path.join(repository, 'node_modules'))
    })
  })

  it('対象のルートを含まない上位の workspace は使わず、undefined を返す', async () => {
    await explains('`resolveTalkDirectoryNodeModules` のテストです。上位の `packages` が `other/*` で対象のルートを含まない場合は、その `node_modules` を使わず `undefined` を返すことを確認します。')
    const plugin = givenStepSync('packages が other/* で、対象のルートを含まない上位の workspace', () => {
      const { plugin } = createWorkspace(['other/*'])
      vi.stubEnv('CLAUDE_PLUGIN_DATA', temporaryRoot('no-data'))
      return plugin
    })

    const directory = whenStepSync('対象のルートを引数に、talk-dir の node_modules を求める', () => resolveTalkDirectoryNodeModules(plugin))

    thenStepSync('undefined を返す', () => {
      expect(directory).toBeUndefined()
    })
  })

  it('packages から除外されたルートは、その workspace を使わず、undefined を返す', async () => {
    await explains('`resolveTalkDirectoryNodeModules` のテストです。上位の `packages` に `!plugins/pecot-visual` のような除外の指定がある場合に、その `node_modules` を使わず `undefined` を返すことを確認します。')
    const plugin = givenStepSync('対象のルートを否定の指定（plugins/pecot-visual）で除外した上位の workspace', () => {
      const { plugin } = createWorkspace(['plugins/*', '!plugins/pecot-visual'])
      vi.stubEnv('CLAUDE_PLUGIN_DATA', temporaryRoot('no-data'))
      return plugin
    })

    const directory = whenStepSync('対象のルートを引数に、talk-dir の node_modules を求める', () => resolveTalkDirectoryNodeModules(plugin))

    thenStepSync('undefined を返す', () => {
      expect(directory).toBeUndefined()
    })
  })
})

describe('resolveDependency', () => {
  it('依存ルートに置いたパッケージを解決する', async () => {
    await explains('パッケージのパスを求める `resolveDependency` のテストです。プラグイン側の依存ルートに `pkg-a` がある場合に、その `node_modules/pkg-a/index.js` のパスを返すことを確認します。')
    const pluginRoot = givenStepSync('pkg-a を置いたプラグインルート', () => {
      const pluginRoot = createRoot('plugin', ['pkg-a'])
      stubPluginRoot(pluginRoot)
      vi.stubEnv('CLAUDE_PLUGIN_DATA', temporaryRoot('empty-data'))
      return pluginRoot
    })

    const resolved = whenStepSync('pkg-a を解決する', () => resolveDependency('pkg-a'))

    thenStepSync('プラグインルートの node_modules/pkg-a/index.js のパスを返す', () => {
      expect(resolved).toBe(path.join(pluginRoot, 'node_modules', 'pkg-a', 'index.js'))
    })
  })

  it('プラグイン側にパッケージが存在しなければ、永続層から解決する', async () => {
    await explains('`resolveDependency` のテストです。プラグイン側に `pkg-b` がなく、永続層だけにある場合は、永続層の `node_modules/pkg-b/index.js` のパスを返すことを確認します。')
    const runtime = givenStepSync('プラグイン側になく、永続層にある pkg-b', () => {
      stubPluginRoot(createRoot('plugin'))
      return createRuntimeRoot(['pkg-b'])
    })

    const resolved = whenStepSync('pkg-b を解決する', () => resolveDependency('pkg-b'))

    thenStepSync('永続層の node_modules/pkg-b/index.js のパスを返す', () => {
      expect(resolved).toBe(path.join(runtime, 'node_modules', 'pkg-b', 'index.js'))
    })
  })

  it('fromUrl を渡した場合は、その位置からの解決を先に試す', async () => {
    // プラグイン側と開発時の hoist 構成で、従来どおりの解決結果を保つための優先順。
    await explains('`resolveDependency` のテストです。テストファイル自身の位置を `fromUrl` に渡しても、その位置に `pkg-c` がないため、永続層の `node_modules/pkg-c/index.js` のパスを返すことを確認します。')
    const runtime = givenStepSync('永続層にある pkg-c', () => {
      const runtime = createRuntimeRoot(['pkg-c'])
      stubPluginRoot(createRoot('plugin'))
      return runtime
    })

    const resolved = whenStepSync('テストファイル自身の位置を fromUrl に渡して pkg-c を解決する', () => resolveDependency('pkg-c', import.meta.url))

    thenStepSync('テスト自身の位置には無いので、永続層の node_modules/pkg-c/index.js のパスを返す', () => {
      expect(resolved).toBe(path.join(runtime, 'node_modules', 'pkg-c', 'index.js'))
    })
  })

  it('どこにもパッケージが存在しなければ、例外を発生させず undefined を返す', async () => {
    await explains('`resolveDependency` のテストです。インストールされていないパッケージ名を渡した場合に、例外を発生させず、`undefined` を返すことを確認します。')
    givenStepSync('パッケージのないプラグインルートと、空のデータ置き場', () => {
      stubPluginRoot(createRoot('plugin'))
      vi.stubEnv('CLAUDE_PLUGIN_DATA', temporaryRoot('empty-data'))
    })

    const resolved = whenStepSync('インストールされていないパッケージ名を解決する', () => resolveDependency('@pecotv/definitely-not-installed'))

    thenStepSync('例外を発生させず、undefined を返す', () => {
      expect(resolved).toBeUndefined()
    })
  })
})

describe('areRuntimeDependenciesInstalled', () => {
  it('同梱の依存が本体の位置から解決できるなら、true を返す', async () => {
    // 「未取得」に倒れると、`runtime_setup` が 600MB の npm install を始める。
    await explains('依存がインストール済みかを返す `areRuntimeDependenciesInstalled` のテストです。環境変数を空にしても、同梱の依存を解決できるため `true` を返し、インストール済みの印が違っても `true` のままであることを確認します。')
    givenStepSync('空のデータ置き場', () => {
      vi.stubEnv('CLAUDE_PLUGIN_DATA', temporaryRoot('empty-data'))
    })

    const results = whenStepSync('印を渡さない場合と、どの印とも一致しない印を渡す場合で、インストール済みかを判定する', () => ({
      withoutStamp: areRuntimeDependenciesInstalled(),
      withStamp: areRuntimeDependenciesInstalled('どの stamp とも一致しない'),
    }))

    thenStepSync('同梱の依存を解決できるため、どちらも true を返し、印は見ない', () => {
      expect(results.withoutStamp).toBe(true)
      expect(results.withStamp, '同梱依存は stamp を見ない').toBe(true)
    })
  })
})

describe('isRuntimeLayerInstalled: 永続層の版判定', () => {
  // 単体配布側（永続層）の判定。テスト実行環境は常にプラグイン側なので、ここで直接確かめる。
  // 永続層は版を持たない固定パスで、解決可否だけでは前の版の残骸と区別できない。

  it('インストール済みの印が一致すれば、インストール済みとして扱う', async () => {
    await explains('永続層の版を判定する `isRuntimeLayerInstalled` のテストです。置いてある印が期待する印と一致する場合に、`true` を返すことを確認します。')
    givenStepSync('期待する印と一致する印を置いた永続層', () => {
      createRuntimeRoot()
      writeStamp('expected-stamp')
    })

    const isInstalled = whenStepSync('期待する印で永続層を判定する', () => isRuntimeLayerInstalled('expected-stamp'))

    thenStepSync('true を返す', () => {
      expect(isInstalled).toBe(true)
    })
  })

  it('インストール済みの印が違えば、未インストールとして扱う', async () => {
    // ここを通すと、依存が増えた新版でも runtime_setup が skip し、slidev build が実行時に失敗する。
    await explains('`isRuntimeLayerInstalled` のテストです。前の版で置かれた印のように、期待する印と異なる場合に、`false` を返すことを確認します。')
    givenStepSync('前の版の印を置いた永続層', () => {
      createRuntimeRoot()
      writeStamp('old-stamp')
    })

    const isInstalled = whenStepSync('期待する印で永続層を判定する', () => isRuntimeLayerInstalled('expected-stamp'))

    thenStepSync('false を返す', () => {
      expect(isInstalled).toBe(false)
    })
  })

  it('インストール済みの印が存在しなければ、未インストールとして扱う', async () => {
    await explains('`isRuntimeLayerInstalled` のテストです。永続層に印のファイルが存在しない場合に、`false` を返すことを確認します。')
    givenStepSync('印のファイルがない永続層', () => {
      createRuntimeRoot()
    })

    const isInstalled = whenStepSync('期待する印で永続層を判定する', () => isRuntimeLayerInstalled('expected-stamp'))

    thenStepSync('false を返す', () => {
      expect(isInstalled).toBe(false)
    })
  })

  it('印を指定しない場合は、依存を解決できるかだけで判定する', async () => {
    await explains('`isRuntimeLayerInstalled` のテストです。印を渡さず呼び出した場合は、永続層の依存を解決できれば `true` を返すことを確認します。')
    givenStepSync('依存のある永続層', () => {
      createRuntimeRoot()
    })

    const isInstalled = whenStepSync('印を渡さずに永続層を判定する', () => isRuntimeLayerInstalled())

    thenStepSync('依存を解決できるため true を返す', () => {
      expect(isInstalled).toBe(true)
    })
  })

  it('代表のパッケージを解決できない永続層は、印があっても未インストールとして扱う', async () => {
    await explains('`isRuntimeLayerInstalled` のテストです。永続層の `node_modules` が空で、印が一致していても、`false` を返すことを確認します。')
    givenStepSync('パッケージのない永続層と、一致する印', () => {
      const data = temporaryRoot('data-no-tree')
      mkdirSync(path.join(data, 'mcp-dist', 'node_modules'), { recursive: true })
      vi.stubEnv('CLAUDE_PLUGIN_DATA', data)
      writeStamp('expected-stamp')
    })

    const isInstalled = whenStepSync('期待する印で永続層を判定する', () => isRuntimeLayerInstalled('expected-stamp'))

    thenStepSync('false を返す', () => {
      expect(isInstalled).toBe(false)
    })
  })

  it('データ置き場を決められなければ、未インストールとして扱う', async () => {
    await explains('`isRuntimeLayerInstalled` のテストです。データ置き場を決められない場合に、`false` を返すことを確認します。')
    givenStepSync('データ置き場を決められない状態', () => {
      stubNoDataDirectory()
    })

    const isInstalled = whenStepSync('期待する印で永続層を判定する', () => isRuntimeLayerInstalled('expected-stamp'))

    thenStepSync('false を返す', () => {
      expect(isInstalled).toBe(false)
    })
  })
})

describe('dataDirectory の解決順', () => {
  interface Environment {
    readonly CLAUDE_PLUGIN_DATA?: string
    readonly PLUGIN_DATA?: string
    readonly XDG_DATA_HOME?: string
    readonly HOME?: string
  }

  /**
  入力に無いキーは未設定にして dataDirectory を呼ぶ。
  */
  function resolveWithTypeScript(environment: Readonly<Environment>): string | undefined {
    vi.stubEnv('CLAUDE_PLUGIN_DATA', environment.CLAUDE_PLUGIN_DATA)
    vi.stubEnv('PLUGIN_DATA', environment.PLUGIN_DATA)
    vi.stubEnv('XDG_DATA_HOME', environment.XDG_DATA_HOME)
    vi.stubEnv('HOME', environment.HOME)
    return dataDirectory()
  }

  const cases: readonly { readonly name: string, readonly environment: Environment, readonly expected: string | undefined }[] = [
    { name: 'CLAUDE_PLUGIN_DATA が最優先（実在しなくてもそのまま）', environment: { CLAUDE_PLUGIN_DATA: '/client/data', PLUGIN_DATA: '/plugin/data', XDG_DATA_HOME: '/xdg', HOME: '/home/u' }, expected: '/client/data' },
    { name: 'CLAUDE_PLUGIN_DATA が無効なら PLUGIN_DATA', environment: { CLAUDE_PLUGIN_DATA: 'relative', PLUGIN_DATA: '/plugin/data', HOME: '/home/u' }, expected: '/plugin/data' },
    { name: '展開されなかった ${…} は無効', environment: { CLAUDE_PLUGIN_DATA: '${CLAUDE_PLUGIN_DATA}', PLUGIN_DATA: '${PLUGIN_DATA}', HOME: '/home/u' }, expected: '/home/u/.local/share/pecot/pecot-visual' },
    { name: '空値は無効', environment: { CLAUDE_PLUGIN_DATA: '', PLUGIN_DATA: '', XDG_DATA_HOME: '', HOME: '/home/u' }, expected: '/home/u/.local/share/pecot/pecot-visual' },
    { name: '空白だけの値は絶対パスではないので無効', environment: { CLAUDE_PLUGIN_DATA: ' ', HOME: '/home/u' }, expected: '/home/u/.local/share/pecot/pecot-visual' },
    { name: '有効な XDG_DATA_HOME は HOME より優先', environment: { XDG_DATA_HOME: '/xdg/share', HOME: '/home/u' }, expected: '/xdg/share/pecot/pecot-visual' },
    { name: '相対パスの XDG_DATA_HOME は未設定として HOME へ', environment: { XDG_DATA_HOME: 'xdg/share', HOME: '/home/u' }, expected: '/home/u/.local/share/pecot/pecot-visual' },
    { name: '展開されなかった XDG_DATA_HOME（${...}）は未設定として HOME へ', environment: { XDG_DATA_HOME: '${XDG_DATA_HOME}', HOME: '/home/u' }, expected: '/home/u/.local/share/pecot/pecot-visual' },
    { name: 'XDG_DATA_HOME だけで HOME が無くても解決する', environment: { XDG_DATA_HOME: '/xdg/share' }, expected: '/xdg/share/pecot/pecot-visual' },
    { name: '末尾のスラッシュはそのまま連結する', environment: { XDG_DATA_HOME: '/xdg/share/', HOME: '/home/u/' }, expected: '/xdg/share//pecot/pecot-visual' },
    { name: 'HOME と有効な XDG_DATA_HOME のどちらも無ければ解決できない', environment: { XDG_DATA_HOME: 'relative' }, expected: undefined },
    { name: '相対パスの HOME は使わず、有効な XDG_DATA_HOME が無ければ解決できない', environment: { HOME: 'rel/home' }, expected: undefined },
    { name: '何も無ければ解決できない', environment: {}, expected: undefined },
  ]

  it.each(cases)('$name のとき、$expected を返す', async ({ environment, expected }) => {
    await explains('`dataDirectory` の解決順のテストです。環境変数 `CLAUDE_PLUGIN_DATA` などの組み合わせを渡した場合は、表の期待結果を返し、解決できなければ `undefined` を返すことを確認します。')
    const input = givenStepSync('環境変数の組', () => environment)

    const resolved = whenStepSync('データ置き場を求める', () => resolveWithTypeScript(input))

    thenStepSync('表の期待結果を返し、解決できなければ undefined を返す', () => {
      expect(resolved).toBe(expected)
    })
  })

  it('データ置き場の値の末尾にある改行と CR は、取り除く', async () => {
    await explains('bash の `plugin_data_dir_resolve` と TypeScript の `dataDirectory` のテストです。`CLAUDE_PLUGIN_DATA` の値の末尾に CRLF がある場合に、どちらも `/client/data` を返すことを確認します。')
    const environment = givenStepSync('末尾に CRLF のついた CLAUDE_PLUGIN_DATA', () => {
      const environment: Environment = { CLAUDE_PLUGIN_DATA: '/client/data\r\n' }
      return environment
    })

    const resolved = whenStepSync('データ置き場を求める', () => resolveWithTypeScript(environment))

    thenStepSync('改行と CR を取り除いた /client/data を返す', () => {
      expect(resolved).toBe('/client/data')
    })
  })
})
