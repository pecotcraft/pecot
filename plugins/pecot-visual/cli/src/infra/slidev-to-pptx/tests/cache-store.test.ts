/**
@module-tag component-integration
*/
// cache-store の実 FS テスト（モックなし）。失敗注入（rename / copyFile / writeFile）だけ deps 差し替えを使う。
// 対象モジュールと同じく、manifest の鍵 `envHash` と同じ名前を使うため name-replacements を disable する。
/* eslint-disable unicorn/name-replacements */

import { mkdtemp, mkdir, readdir, readFile, rm, stat, symlink, writeFile, copyFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'

import { createCacheManifest, parseCacheManifest, type SlideCacheEntry } from '../../../domain/slidev-to-pptx/cache-manifest.js'
import { defaultExportToPptxOptions } from '../../../domain/slidev-to-pptx/config.js'
import {
  cacheDirectoryOf,
  clearOrphanedCacheArtifacts,
  computeDeckCacheKeys,
  materializeCacheEntry,
  pruneCache,
  readCacheManifest,
  saveSlideToCache,
  writeCacheManifest,
  type DeckCacheKeyOptions,
  type DeckCacheKeys,
} from '../cache-store.js'
import { compareStrings } from '../../../domain/_shared/compare-strings.js'
import { rejectionOf } from '../../../../tests/_helpers/rejection.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStep, givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../../../tests/_helpers/step.js'

testFeature('PV-MCP-SLIDE_CONVERT')

const slidesMd = [
  '---',
  'theme: none',
  'title: テストデッキ',
  'canvasWidth: 960',
  'src: ./pages/cover.md',
  '---',
  '',
  '---',
  'src: ./pages/detail.md',
  '---',
  '',
  '---',
  'layout: default',
  '---',
  '',
  '# まとめ',
  '',
].join('\n')

const coverMd = [
  '---',
  'layout: cover',
  'title: 表紙',
  '---',
  '',
  '# 表紙',
  '',
].join('\n')

const detailMd = [
  '---',
  'layout: two-column',
  'title: 詳細',
  '---',
  '',
  '# 詳細ページ',
  '',
].join('\n')

const deckFiles: readonly (readonly [string, string])[] = [
  ['slides.md', slidesMd],
  ['pages/cover.md', coverMd],
  ['pages/detail.md', detailMd],
  ['layouts/cover.vue', '<template><div class="cover" /></template>\n'],
  ['layouts/nested/section.vue', '<template><div class="section" /></template>\n'],
  ['components/LCodeBlock.vue', '<script setup lang="ts"></script>\n'],
  ['composables/useDeck.ts', 'export const useDeck = () => 1\n'],
  ['utils/format.ts', 'export const format = (v: string) => v\n'],
  ['setup/main.ts', 'export default () => undefined\n'],
  ['styles/index.css', 'body { margin: 0 }\n'],
  ['patches/hy-vue-gantt.patch', 'diff --git a b\n'],
  ['vite.config.ts', 'export default {}\n'],
  ['package.json', '{"name":"deck","version":"0.0.0"}\n'],
]

// テストごとに中身を作り直し、終わったら消す。ディレクトリ自体はファイルで 1 つを使い回す。
const root = await mkdtemp(path.join(tmpdir(), 'pecotv-cache-store-'))
const deckDirectory = path.join(root, 'deck')
const bundlePath = path.join(root, 'lib', 'dom-to-pptx.bundle.js')
const outputDirectory = path.join(deckDirectory, 'pptx')
const cacheDirectory = cacheDirectoryOf(outputDirectory)
const slidesDirectory = path.join(outputDirectory, 'slides')

async function writeInto(base: string, relativePath: string, content: string): Promise<void> {
  const full = path.join(base, relativePath)
  await mkdir(path.dirname(full), { recursive: true })
  await writeFile(full, content)
}

async function buildDeck(
  target: string,
  files: readonly (readonly [string, string])[] = deckFiles,
): Promise<void> {
  for (const [relativePath, content] of files) {
    await writeInto(target, relativePath, content)
  }
}

function keyOptions(overrides: Partial<DeckCacheKeyOptions> = {}): DeckCacheKeyOptions {
  return {
    projectDirectory: deckDirectory,
    slidesPath: path.join(deckDirectory, 'slides.md'),
    domToPptxBundlePath: bundlePath,
    chromiumVersion: '141.0.7390.37',
    pluginVersion: '2.5.0',
    exportOptions: defaultExportToPptxOptions,
    route: 'single-pass',
    ...overrides,
  }
}

async function deckKeys(overrides: Partial<DeckCacheKeyOptions> = {}): Promise<DeckCacheKeys> {
  const result = await computeDeckCacheKeys(keyOptions(overrides))
  if (!result.ok) throw new Error(`キー算出に失敗しました: ${result.failure} ${result.message}`)
  return result.keys
}

async function envHashOf(overrides: Partial<DeckCacheKeyOptions> = {}): Promise<string> {
  const keys = await deckKeys(overrides)
  return keys.envHash
}

/**
ディレクトリ内容を名前順で読む（比較を決定論にする）。
*/
async function listDirectory(target: string): Promise<string[]> {
  const names = await readdir(target)
  return names.toSorted(compareStrings)
}

async function isExists(target: string): Promise<boolean> {
  try {
    await stat(target)
    return true
  }
  catch {
    return false
  }
}

/**
n 回成功したあと失敗する copyFile 実装（複製途中の中断を作る）。
*/
function copyFailingAfter(successes: number): (source: string, destination: string) => Promise<void> {
  let remaining = successes
  return async (source: string, destination: string) => {
    if (remaining <= 0) throw new Error('copy failed')
    remaining -= 1
    await copyFile(source, destination)
  }
}

/**
slides/ 側に変換成果物（pptx + prerender）が出来ている状態を作る。
*/
async function stageSlideArtifacts(stepIndex: number, prerenderNames: readonly string[] = []): Promise<void> {
  await mkdir(slidesDirectory, { recursive: true })
  await writeFile(path.join(slidesDirectory, `slide-${String(stepIndex)}.pptx`), `pptx-${String(stepIndex)}`)
  for (const name of prerenderNames) {
    await writeFile(path.join(slidesDirectory, name), `data-${name}`)
  }
}

function saveOptions(
  stepIndex: number,
  slideNumber: number,
  clickStep: number | null,
  hasExplicitAnimation = false,
) {
  return {
    cacheDirectory,
    slidesDirectory,
    stepIndex,
    slidePrefix: 'slide-',
    slideHash: `hash-${String(stepIndex)}`,
    slideNumber,
    clickStep,
    letterSpacingMap: { タイトル: { letterSpacing: '-0.02em', fontSize: '32px' } },
    hrefMap: { リンク: 'https://example.com' },
    hasExplicitAnimation,
  }
}

beforeEach(async () => {
  await buildDeck(deckDirectory)
  await writeInto(root, path.join('lib', 'dom-to-pptx.bundle.js'), 'export const VERSION = "1.1.10"\n')
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

afterAll(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('@slidev/parser のバージョン固定', () => {
  it('@slidev/parser の固定した版が @slidev/cli の要求する版と一致し、同じ実体へ解決される', async () => {
    await explains('`@slidev/parser` の版を固定するテストです。本パッケージで固定した版は `@slidev/cli` の要求する版と一致し、どちらから解決しても同じ実体になることを確認します。')
    givenStepSync('本パッケージと @slidev/cli の package.json がある', () => import.meta.dirname)
    const requireFromHere = createRequire(import.meta.url)
    const versions = await whenStep('本パッケージの固定版と @slidev/cli の要求版を読み出す', async () => {
      const ownPackageJson = JSON.parse(
        await readFile(path.join(import.meta.dirname, '..', '..', '..', '..', 'package.json'), 'utf8'),
      )
      const cliPackageJsonPath = requireFromHere.resolve('@slidev/cli/package.json')
      const cliPackageJson = requireFromHere('@slidev/cli/package.json')
      return {
        pinned: ownPackageJson.dependencies['@slidev/parser'],
        cliRequires: cliPackageJson.dependencies['@slidev/parser'],
        cliPackageJsonPath,
      }
    })
    thenStepSync('固定版が @slidev/cli の要求版と一致し、同じ実体へ解決されている', () => {
      // コメントでしか担保していなかった「@slidev/cli と同じ parser を使う」を実際の解決結果で固定する。
      expect(versions.pinned).toBe(versions.cliRequires)
      expect(requireFromHere('@slidev/parser/package.json').version).toBe(versions.pinned)
      // ビルド側（cli 側）と解析側（本 cli）で、別実体を掴んでいないこと。
      expect(createRequire(versions.cliPackageJsonPath).resolve('@slidev/parser/package.json'))
        .toBe(requireFromHere.resolve('@slidev/parser/package.json'))
    })
  })
})

describe('cacheDirectoryOf', () => {
  it('出力ディレクトリを渡した場合は、その配下の cache ディレクトリを返す', async () => {
    await explains('`cacheDirectoryOf` のテストです。`/tmp/deck/pptx` を渡した場合に、`/tmp/deck/pptx/cache` を返すことを確認します。')
    givenStepSync('出力ディレクトリのパスが決まっている', () => '/tmp/deck/pptx')
    const result = whenStepSync('出力ディレクトリから cache ディレクトリを求める', () => cacheDirectoryOf('/tmp/deck/pptx'))
    thenStepSync('キャッシュの場所が出力ディレクトリ配下の cache になっている', () => {
      expect(result).toBe(path.join('/tmp/deck/pptx', 'cache'))
    })
  })
})

describe('computeDeckCacheKeys', () => {
  it('デッキの環境全体のハッシュ envHash と、全スライドの slideHash を返す', async () => {
    await explains('環境全体のハッシュ `envHash` とスライド単位のハッシュ `slideHash` を算出するテストです。3 枚のデッキで、`envHash` が 64 桁の 16 進数になり、`slideHash` を 3 枚すべての分だけ返すことを確認します。')
    givenStepSync('3 枚のデッキと dom-to-pptx の bundle が作成されている', () => deckDirectory)
    const keys = await whenStep('3 枚のデッキのキーを算出する', async () => await deckKeys())
    thenStepSync('envHash が 64 桁で、slideHash が 3 枚分ある', () => {
      expect(keys.envHash).toMatch(/^[\da-f]{64}$/)
      expect(keys.slideHashes.keys().toArray()).toStrictEqual([1, 2, 3])
    })
  })

  it('同じファイル群なら、作成順とディレクトリの位置が違っても、envHash が一致する', async () => {
    await explains('環境ハッシュ `envHash` のテストです。同じ内容のファイルを逆順に作成し、別のディレクトリに置いた場合も、`envHash` が一致することを確認します。')
    givenStepSync('3 枚のデッキと dom-to-pptx の bundle が作成されている', () => deckDirectory)
    const first = await whenStep('元のデッキの envHash を算出する', async () => await envHashOf())
    const otherDeck = path.join(root, 'deck-reordered')
    await whenStep('同じファイルを逆順に別ディレクトリへ作成する', async () => {
      await buildDeck(otherDeck, deckFiles.toReversed())
    })
    const second = await whenStep('別ディレクトリのデッキの envHash を算出する', async () => await envHashOf({
      projectDirectory: otherDeck,
      slidesPath: path.join(otherDeck, 'slides.md'),
    }))
    thenStepSync('2 つの envHash が一致している', () => {
      expect(second).toBe(first)
    })
  })

  it('node_modules・dist・pptx の配下にファイルを追加しても、envHash は変わらない', async () => {
    await explains('`node_modules`、`dist`、`pptx` の配下にファイルを追加するテストです。環境ハッシュ `envHash` の材料から除外され、追加前と同じ値になることを確認します。')
    givenStepSync('3 枚のデッキと dom-to-pptx の bundle が作成されている', () => deckDirectory)
    const before = await whenStep('追加前の envHash を算出する', async () => await envHashOf())
    await whenStep('除外対象のディレクトリ配下にファイルを追加する', async () => {
      await writeInto(deckDirectory, 'components/node_modules/pkg/index.ts', 'export const x = 1\n')
      await writeInto(deckDirectory, 'components/dist/bundle.js', 'console.log(1)\n')
      await writeInto(deckDirectory, 'styles/pptx/cache/manifest.json', '{"schemaVersion":1}\n')
      await writeInto(deckDirectory, 'pptx/cache/manifest.json', '{"schemaVersion":1}\n')
      await writeInto(deckDirectory, 'node_modules/pkg/index.js', 'module.exports = 1\n')
    })
    const after = await whenStep('追加後の envHash を算出する', async () => await envHashOf())
    thenStepSync('envHash が追加の前後で変わっていない', () => {
      expect(after).toBe(before)
    })
  })

  it.each([
    ['components の変更', 'components/LCodeBlock.vue', '<script setup lang="ts">const a = 1</script>\n'],
    ['styles の変更', 'styles/index.css', 'body { margin: 8px }\n'],
    ['public/ の画像の差し替え', 'public/images/chart.png', 'blue'],
    ['画像の相対パスの参照先の変更', 'pages/chart.svg', '<svg><circle /></svg>\n'],
    ['snippets/ の変更', 'snippets/sample.ts', 'export const sample = 2\n'],
    ['index.html の追加', 'index.html', '<head><style>h1 { color: red }</style></head>\n'],
    ['global-top.vue の追加', 'global-top.vue', '<template><header /></template>\n'],
    ['patches の変更', 'patches/hy-vue-gantt.patch', 'diff --git c d\n'],
    ['package.json の変更', 'package.json', '{"name":"deck","version":"0.0.1"}\n'],
    ['vite.config.ts の変更', 'vite.config.ts', 'export default { base: "/" }\n'],
    ['デッキ設定（canvasWidth）の変更', 'slides.md', slidesMd.replace('canvasWidth: 960', 'canvasWidth: 1280')],
  ])('%s で envHash が変わる', async (_name, relativePath, content) => {
    await explains(`デッキの材料のひとつである \`${relativePath}\` を変更するテストです。環境ハッシュ \`envHash\` が変更前と異なる値になることを確認します。`)
    givenStepSync('3 枚のデッキと dom-to-pptx の bundle が作成されている', () => deckDirectory)
    const before = await whenStep('変更前の envHash を算出する', async () => await envHashOf())
    await whenStep('材料のファイルを書き換える', async () => {
      await writeInto(deckDirectory, relativePath, content)
    })
    const after = await whenStep('変更後の envHash を算出する', async () => await envHashOf())
    thenStepSync('envHash が変更の前後で異なっている', () => {
      expect(after).not.toBe(before)
    })
  })

  it('変換した PPTX・名前が . で始まるファイルを追加しても、envHash は変わらない', async () => {
    await explains('変換のたびに書き換わるファイルを追加するテストです。対象は、`.pptx` のファイルと、名前が `.` で始まるものです。追加した場合も、環境ハッシュ `envHash` が追加前と同じ値になることを確認します。')
    const before = await givenStep('追加前の envHash を算出する', async () => await envHashOf())
    await whenStep('変換のたびに書き換わるファイルを追加する', async () => {
      await writeInto(deckDirectory, 'output/talk.pptx', 'pptx')
      await writeInto(deckDirectory, '.slidev/state.json', '{}\n')
      await writeInto(deckDirectory, '.DS_Store', 'x')
    })
    const after = await whenStep('追加後の envHash を算出する', async () => await envHashOf())
    thenStepSync('envHash が追加の前後で変わっていない', () => {
      expect(after).toBe(before)
    })
  })

  it('symlink は、ファイルを指すものだけを材料にする', async () => {
    await explains('デッキ内の symlink のテストです。ディレクトリを指す symlink の先は辿らず、ファイルを指す symlink はリンク先の内容の変更で環境ハッシュ `envHash` が変わることを確認します。')
    const outside = path.join(root, 'outside')
    await givenStep('デッキ外のディレクトリとファイルを指す symlink がある', async () => {
      await writeInto(outside, 'directory/huge.vue', '<template><div /></template>\n')
      await writeInto(outside, 'linked.png', 'red')
      await symlink(path.join(outside, 'directory'), path.join(deckDirectory, 'components', 'linked'), 'dir')
      await mkdir(path.join(deckDirectory, 'public'), { recursive: true })
      await symlink(path.join(outside, 'linked.png'), path.join(deckDirectory, 'public', 'linked.png'), 'file')
    })
    const before = await whenStep('変更前の envHash を算出する', async () => await envHashOf())
    const afterDirectory = await whenStep('symlink が指すディレクトリの中を変更して envHash を算出する', async () => {
      await writeInto(outside, 'directory/huge.vue', '<template><div class="v2" /></template>\n')
      return await envHashOf()
    })
    const afterFile = await whenStep('symlink が指すファイルを変更して envHash を算出する', async () => {
      await writeInto(outside, 'linked.png', 'blue')
      return await envHashOf()
    })
    thenStepSync('ディレクトリの先の変更では変わらず、ファイルの変更では変わる', () => {
      expect(afterDirectory).toBe(before)
      expect(afterFile).not.toBe(before)
    })
  })

  it('テーマのファイルは、node_modules と名前が . で始まるものを除いて材料にする', async () => {
    await explains('テーマのファイルのテストです。テーマのレイアウトと `dist` の部品を変更した場合は環境ハッシュ `envHash` が変わり、`node_modules` と `.git` の中を変更した場合は変わらないことを確認します。')
    const themeDirectory = path.join(root, 'theme')
    await givenStep('レイアウトを持つテーマがある', async () => {
      await writeInto(themeDirectory, 'layouts/cover.vue', '<template><h1 /></template>\n')
    })
    const hashes = await whenStep('テーマを順に変更し、変更ごとに envHash を算出する', async () => {
      const before = await envHashOf({ themeDirectory })
      await writeInto(themeDirectory, 'node_modules/pkg/index.js', 'x')
      await writeInto(themeDirectory, '.git/HEAD', 'ref')
      const ignored = await envHashOf({ themeDirectory })
      await writeInto(themeDirectory, 'layouts/cover.vue', '<template><h1 class="v2" /></template>\n')
      const layout = await envHashOf({ themeDirectory })
      await writeInto(themeDirectory, 'dist/parts.js', 'x')
      const dist = await envHashOf({ themeDirectory })
      return { before, ignored, layout, dist }
    })
    thenStepSync('材料のファイルを変更したときだけ envHash が変わっている', () => {
      expect(hashes.ignored).toBe(hashes.before)
      expect(hashes.layout).not.toBe(hashes.before)
      expect(hashes.dist).not.toBe(hashes.layout)
    })
  })

  it('テーマの中に Slidev のプロジェクトを置いても、変換の成果物では envHash が変わらない', async () => {
    await explains('テーマのリポジトリの中に見本の Slidev のプロジェクトを置いた場合のテストです。変換の成果物を `pptx/cache/` に書き出しても、環境ハッシュ `envHash` が変わらないことを確認します。')
    const before = await givenStep('Slidev のプロジェクトの親をテーマとして envHash を算出する', async () => await envHashOf({ themeDirectory: root }))
    const after = await whenStep('変換の成果物を書き出して envHash を算出する', async () => {
      await writeInto(deckDirectory, 'pptx/cache/manifest.json', '{"schemaVersion":1}\n')
      return await envHashOf({ themeDirectory: root })
    })
    thenStepSync('envHash が書き出しの前後で変わっていない', () => {
      expect(after).toBe(before)
    })
  })

  it('共有ファイルを追加した場合は、envHash が変わる', async () => {
    await explains('`components` に新しい `.vue` ファイルを追加するテストです。環境ハッシュ `envHash` が追加前と異なる値になることを確認します。')
    givenStepSync('3 枚のデッキと dom-to-pptx の bundle が作成されている', () => deckDirectory)
    const before = await whenStep('追加前の envHash を算出する', async () => await envHashOf())
    await whenStep('components に新しい .vue ファイルを追加する', async () => {
      await writeInto(deckDirectory, 'components/LNew.vue', '<template><span /></template>\n')
    })
    const after = await whenStep('追加後の envHash を算出する', async () => await envHashOf())
    thenStepSync('envHash が追加の前後で異なっている', () => {
      expect(after).not.toBe(before)
    })
  })

  it('ロックファイルを変更した場合は、envHash が変わる（依存の版の変化を検出する）', async () => {
    await explains('`pnpm-lock.yaml` の解決済みの版だけを変更するテストです。`package.json` は変更しなくても、環境ハッシュ `envHash` が変更前と異なる値になることを確認します。')
    givenStepSync('3 枚のデッキと dom-to-pptx の bundle が作成されている', () => deckDirectory)
    // package.json はキャレット範囲宣言のため据え置きのまま、ロックファイルの
    // 解決済みバージョンだけが変わるケース（`pnpm install` 相当）を再現する。
    const before = await whenStep('ロックファイルを置いた状態の envHash を算出する', async () => {
      await writeInto(deckDirectory, 'pnpm-lock.yaml', 'lockfileVersion: 9.0\npackages:\n  foo@1.0.0: {}\n')
      return await envHashOf()
    })
    await whenStep('ロックファイルの解決済みの版だけを書き換える', async () => {
      await writeInto(deckDirectory, 'pnpm-lock.yaml', 'lockfileVersion: 9.0\npackages:\n  foo@1.1.0: {}\n')
    })
    const after = await whenStep('書き換え後の envHash を算出する', async () => await envHashOf())
    thenStepSync('envHash が書き換えの前後で異なっている', () => {
      expect(after).not.toBe(before)
    })
  })

  it('ロックファイルが存在しない場合も、失敗せずに envHash を算出する', async () => {
    await explains('デッキにロックファイルが存在しない場合のテストです。失敗せず、`envHash` が 64 桁の 16 進数で返ることを確認します。')
    givenStepSync('3 枚のデッキと dom-to-pptx の bundle が作成されている', () => deckDirectory)
    // 無いファイルは材料 0 件として扱う（sha256OfFile の undefined は読み飛ばす）。
    // 存在確認だけで失敗しない。
    const keys = await whenStep('ロックファイルの無いデッキのキーを算出する', async () => await deckKeys())
    thenStepSync('envHash が 64 桁の 16 進数になっている', () => {
      expect(keys.envHash).toMatch(/^[\da-f]{64}$/)
    })
  })

  it('bundle の実体、Chromium の版、プラグインの版が変わった場合は、envHash が変わる', async () => {
    await explains('`dom-to-pptx` の bundle ファイル、Chromium の版、プラグインの版を、それぞれ変更するテストです。どの場合も環境ハッシュ `envHash` が変更前と異なる値になることを確認します。')
    givenStepSync('3 枚のデッキと dom-to-pptx の bundle が作成されている', () => deckDirectory)
    const before = await whenStep('変更前の envHash を算出する', async () => await envHashOf())
    const hashes = await whenStep('Chromium の版・プラグインの版・bundle の実体を順に変えて envHash を算出する', async () => {
      const withChromium = await envHashOf({ chromiumVersion: '142.0.0.1' })
      const withPlugin = await envHashOf({ pluginVersion: '2.6.0' })
      // 宣言バージョンは据え置きで実体だけ変える。
      await writeInto(root, path.join('lib', 'dom-to-pptx.bundle.js'), 'export const VERSION = "1.1.10"\nexport const patched = true\n')
      const withBundle = await envHashOf()
      return { withChromium, withPlugin, withBundle }
    })
    thenStepSync('3 つの変更がいずれも envHash を変えている', () => {
      expect(hashes.withChromium).not.toBe(before)
      expect(hashes.withPlugin).not.toBe(before)
      expect(hashes.withBundle).not.toBe(before)
    })
  })

  it('exportToPptx のオプションを変更した場合は envHash が変わり、同じ設定なら一致する', async () => {
    await explains('`exportToPptx` のオプション（疑似要素やフォントの埋め込みなど）を変えたときの、`envHash` のテストです。同じ設定の値が一致し、疑似要素の無効化とフォントの追加で異なる値になることを確認します。')
    givenStepSync('3 枚のデッキと dom-to-pptx の bundle が作成されている', () => deckDirectory)
    // 疑似要素・フォント埋め込みの設定は、slides.md、共有クロージャ、bundle 実体のどれにも現れない。
    // 材料に含めないと、設定を変えても旧設定で作った pptx がヒットする。
    const base = defaultExportToPptxOptions
    const hashes = await whenStep('既定・同じ設定・疑似要素なし・フォント追加の envHash を算出する', async () => ({
      withDefaults: await envHashOf({ exportOptions: base }),
      withDefaultsAgain: await envHashOf({ exportOptions: { ...base } }),
      withoutPseudo: await envHashOf({ exportOptions: { ...base, includePseudoElements: false } }),
      withFont: await envHashOf({
        exportOptions: { ...base, fonts: [{ name: 'Display Sans', url: 'https://example.invalid/display.woff2' }] },
      }),
    }))
    thenStepSync('同じ設定の envHash は一致し、疑似要素の無効化とフォント追加は異なっている', () => {
      expect(hashes.withDefaultsAgain).toBe(hashes.withDefaults)
      expect(hashes.withoutPseudo).not.toBe(hashes.withDefaults)
      expect(hashes.withFont).not.toBe(hashes.withDefaults)
      expect(hashes.withFont).not.toBe(hashes.withoutPseudo)
    })
  })

  it('変換方式 route を変更した場合は envHash が変わり、同じ方式なら一致する', async () => {
    await explains('変換方式 `route` を変えたときの、環境ハッシュ `envHash` のテストです。`single-pass` を 2 回算出した値は一致し、`per-step` の値が異なることを確認します。')
    givenStepSync('3 枚のデッキと dom-to-pptx の bundle が作成されている', () => deckDirectory)
    const hashes = await whenStep('single-pass（2 回）と per-step の envHash を算出する', async () => ({
      singlePass: await envHashOf({ route: 'single-pass' }),
      singlePassAgain: await envHashOf({ route: 'single-pass' }),
      perStep: await envHashOf({ route: 'per-step' }),
    }))
    thenStepSync('同じ方式の envHash は一致し、別の方式は異なっている', () => {
      expect(hashes.singlePassAgain).toBe(hashes.singlePass)
      expect(hashes.perStep).not.toBe(hashes.singlePass)
    })
  })

  it('表紙の src を差し替えた場合は、全キャッシュを無効にせず、スライド 1 だけが変わる', async () => {
    await explains('表紙の `src:` 指定を別のファイルへ差し替えるテストです。`envHash` と 2・3 枚目の `slideHash` は変わらず、1 枚目の `slideHash` だけが変わることを確認します。')
    // headmatter はデッキ設定とスライド 1 の frontmatter を兼ねるため、src のような
    // スライド単位のキーを envHash に含めると表紙の差し替えだけで全変換になってしまう。
    const before = await givenStep('差し替え前のキーを算出する', async () => await deckKeys())
    await givenStep('表紙の src を別ファイルへ差し替える', async () => {
      await writeInto(deckDirectory, 'pages/cover2.md', coverMd.replace('# 表紙', '# 新しい表紙'))
      await writeInto(deckDirectory, 'slides.md', slidesMd.replace('src: ./pages/cover.md', 'src: ./pages/cover2.md'))
    })
    const after = await whenStep('差し替え後のキーを算出する', async () => await deckKeys())
    thenStepSync('envHash と 2・3 枚目の slideHash は同じで、1 枚目だけ異なっている', () => {
      expect(after.envHash).toBe(before.envHash)
      expect(after.slideHashes.get(1)).not.toBe(before.slideHashes.get(1))
      expect(after.slideHashes.get(2)).toBe(before.slideHashes.get(2))
      expect(after.slideHashes.get(3)).toBe(before.slideHashes.get(3))
    })
  })

  it('headmatter のスライド単位のキー（clicks など）を変更しても、envHash は変わらない', async () => {
    await explains('先頭スライドの設定（headmatter）に、スライド単位の `clicks: 3` を追加するテストです。デッキ全体の設定ではないため、`envHash` が変わらないことを確認します。')
    givenStepSync('3 枚のデッキと dom-to-pptx の bundle が作成されている', () => deckDirectory)
    const before = await whenStep('変更前の envHash を算出する', async () => await envHashOf())
    await whenStep('headmatter に clicks: 3 を追加する', async () => {
      await writeInto(deckDirectory, 'slides.md', slidesMd.replace('src: ./pages/cover.md', 'src: ./pages/cover.md\nclicks: 3'))
    })
    const after = await whenStep('追加後の envHash を算出する', async () => await envHashOf())
    thenStepSync('envHash が追加の前後で変わっていない', () => {
      expect(after).toBe(before)
    })
  })

  it('テーマ独自のキーを含むデッキ設定のキーを変更した場合は、envHash が変わる', async () => {
    await explains('`slides.md` の設定に、テーマ独自の未知のキー `sensitivity` を追加するテストです。どのスライドからも読めるため、`envHash` が変わることを確認します。')
    givenStepSync('3 枚のデッキと dom-to-pptx の bundle が作成されている', () => deckDirectory)
    // テーマは $slidev.configs.<任意キー> で独自キーを全スライドから読めるため、
    // 未知のキーは材料に残す（allowlist にしない）。
    const before = await whenStep('変更前の envHash を算出する', async () => await envHashOf())
    await whenStep('デッキ設定に未知のキー sensitivity を追加する', async () => {
      await writeInto(deckDirectory, 'slides.md', slidesMd.replace('theme: none', 'theme: none\nsensitivity: Example Internal'))
    })
    const after = await whenStep('追加後の envHash を算出する', async () => await envHashOf())
    thenStepSync('envHash が追加の前後で異なっている', () => {
      expect(after).not.toBe(before)
    })
  })

  it('src で分離したスライドの本文を編集した場合は、そのスライドの slideHash だけが変わる', async () => {
    await explains('`pages/detail.md` の本文を編集するテストです。2 枚目の `slideHash` だけが変わり、`envHash` と他のスライドの `slideHash` は変わらないことを確認します。')
    givenStepSync('3 枚のデッキと dom-to-pptx の bundle が作成されている', () => deckDirectory)
    const before = await whenStep('編集前のキーを算出する', async () => await deckKeys())
    await whenStep('pages/detail.md の本文を編集する', async () => {
      await writeInto(deckDirectory, 'pages/detail.md', detailMd.replace('# 詳細ページ', '# 詳細ページ（改訂）'))
    })
    const after = await whenStep('編集後のキーを算出する', async () => await deckKeys())
    thenStepSync('2 枚目の slideHash だけが変わっている', () => {
      expect(after.envHash).toBe(before.envHash)
      expect(after.slideHashes.get(1)).toBe(before.slideHashes.get(1))
      expect(after.slideHashes.get(2)).not.toBe(before.slideHashes.get(2))
      expect(after.slideHashes.get(3)).toBe(before.slideHashes.get(3))
    })
  })

  it('末尾にスライドを追加した場合も、既存のスライドの slideHash は変わらない', async () => {
    await explains('`slides.md` の末尾に 4 枚目のスライドを追加するテストです。スライド数が 4 になり、既存の 3 枚の `slideHash` が変わらないことを確認します。')
    givenStepSync('3 枚のデッキと dom-to-pptx の bundle が作成されている', () => deckDirectory)
    const before = await whenStep('追加前のキーを算出する', async () => await deckKeys())
    await whenStep('slides.md の末尾に 4 枚目を追加する', async () => {
      await writeInto(deckDirectory, 'slides.md', `${slidesMd}\n---\nlayout: default\n---\n\n# 追加ページ\n`)
    })
    const after = await whenStep('追加後のキーを算出する', async () => await deckKeys())
    thenStepSync('スライド数が 4 になり、既存 3 枚の slideHash が変わっていない', () => {
      expect(after.slideHashes.size).toBe(4)
      for (const slideNumber of [1, 2, 3]) {
        expect(after.slideHashes.get(slideNumber)).toBe(before.slideHashes.get(slideNumber))
      }
    })
  })

  it('コードフェンス内の --- はスライドの区切りにならず、編集はそのスライドの slideHash だけを変える', async () => {
    await explains('コードフェンスの中に `---` を含むスライドのテストです。`---` は区切りとして扱われず、スライド数が 4 のまま、編集した 4 枚目の `slideHash` だけが変わることを確認します。')
    givenStepSync('3 枚のデッキと dom-to-pptx の bundle が作成されている', () => deckDirectory)
    const fenced = [
      slidesMd,
      '',
      '---',
      'layout: default',
      '---',
      '',
      '# コード例',
      '',
      '```md',
      '---',
      'layout: cover',
      '---',
      '',
      'フェンス内の区切り',
      '```',
      '',
    ].join('\n')
    const before = await whenStep('コードフェンス内に --- を含むデッキのキーを算出する', async () => {
      await writeInto(deckDirectory, 'slides.md', fenced)
      return await deckKeys()
    })
    const after = await whenStep('フェンス内の文言を編集してキーを算出し直す', async () => {
      await writeInto(deckDirectory, 'slides.md', fenced.replace('フェンス内の区切り', 'フェンス内の区切り（編集）'))
      return await deckKeys()
    })
    thenStepSync('スライド数が 4 のままで、4 枚目の slideHash だけが変わっている', () => {
      expect(before.slideHashes.size).toBe(4)
      expect(after.slideHashes.size).toBe(4)
      expect(after.envHash).toBe(before.envHash)
      for (const slideNumber of [1, 2, 3]) {
        expect(after.slideHashes.get(slideNumber)).toBe(before.slideHashes.get(slideNumber))
      }
      expect(after.slideHashes.get(4)).not.toBe(before.slideHashes.get(4))
    })
  })

  it('layouts や patches が存在しない最小構成でも成功する', async () => {
    await explains('`slides.md` だけの最小構成のデッキのテストです。算出に成功し、`slideHash` を 1 件だけ返すことを確認します。')
    const minimal = path.join(root, 'minimal')
    await givenStep('slides.md だけの最小構成のデッキがある', async () => {
      await buildDeck(minimal, [['slides.md', '---\ntheme: none\n---\n\n# 1 枚だけ\n']])
    })
    const keys = await whenStep('最小構成のデッキのキーを算出する', async () => await deckKeys({
      projectDirectory: minimal,
      slidesPath: path.join(minimal, 'slides.md'),
    }))
    thenStepSync('envHash が 64 桁で、slideHash が 1 件ある', () => {
      expect(keys.envHash).toMatch(/^[\da-f]{64}$/)
      expect(keys.slideHashes.size).toBe(1)
    })
  })

  it('slides.md を読み込めない場合は、failure が slides-load-failed になる', async () => {
    await explains('存在しない `missing.md` を指定した場合のテストです。算出に失敗し、`failure` は `slides-load-failed` になり、メッセージにファイル名が含まれることを確認します。')
    givenStepSync('3 枚のデッキと dom-to-pptx の bundle が作成されている', () => deckDirectory)
    const result = await whenStep('存在しない missing.md を指定してキーを算出する', async () => await computeDeckCacheKeys(keyOptions({
      slidesPath: path.join(deckDirectory, 'missing.md'),
    })))
    thenStepSync('算出が slides-load-failed で失敗し、メッセージにファイル名が含まれている', () => {
      expect(result.ok).toBe(false)
      if (result.ok) throw new Error('unreachable')
      expect(result.failure).toBe('slides-load-failed')
      expect(result.message).toContain('missing.md')
    })
  })

  it('src の参照先が存在しない slides.md の場合は、failure が slides-has-errors になる', async () => {
    await explains('`src:` の参照先 `pages/nope.md` が存在しない場合のテストです。算出に失敗し、`failure` は `slides-has-errors` になり、メッセージにファイル名が含まれることを確認します。')
    givenStepSync('3 枚のデッキと dom-to-pptx の bundle が作成されている', () => deckDirectory)
    // load() は parse エラーを throw せず errors に積み、当該スライドを通知なしで落とす。
    await whenStep('存在しない src を参照するスライドを追加する', async () => {
      await writeInto(deckDirectory, 'slides.md', `${slidesMd}\n---\nsrc: ./pages/nope.md\n---\n`)
    })
    const result = await whenStep('キーを算出する', async () => await computeDeckCacheKeys(keyOptions()))
    thenStepSync('算出が slides-has-errors で失敗し、メッセージにファイル名が含まれている', () => {
      expect(result.ok).toBe(false)
      if (result.ok) throw new Error('unreachable')
      expect(result.failure).toBe('slides-has-errors')
      expect(result.message).toContain('nope.md')
    })
  })

  it('デッキの外を src で参照した場合も、拒否されずに算出できる', async () => {
    await explains('デッキの外にあるファイルを `src:` で参照する場合のテストです。拒否されず、算出に成功し、4 枚分の `slideHash` が返ることを確認します。')
    givenStepSync('3 枚のデッキと dom-to-pptx の bundle が作成されている', () => deckDirectory)
    // load() に allowedRoots を渡すと解決範囲がビルド側より狭くなるため省略している（cache-store.ts の load() 呼び出し前のコメント参照）。
    // その結果、projectDirectory の外の src: も errors に積まれず読めることを固定する。
    await whenStep('デッキの外のファイルを src で参照するスライドを追加する', async () => {
      const outside = path.join(root, 'shared-pages')
      await writeInto(outside, 'appendix.md', '---\nlayout: default\ntitle: 付録\n---\n\n# 付録\n')
      await writeInto(deckDirectory, 'slides.md', `${slidesMd}\n---\nsrc: ../shared-pages/appendix.md\n---\n`)
    })
    const result = await whenStep('キーを算出する', async () => await computeDeckCacheKeys(keyOptions()))
    thenStepSync('算出に成功し、4 枚分の slideHash を返している', () => {
      expect(result.ok).toBe(true)
      if (!result.ok) throw new Error('unreachable')
      expect(result.keys.slideHashes.keys().toArray()).toStrictEqual([1, 2, 3, 4])
    })
  })

  it('bundle の実体を読み込めない場合は、failure が bundle-unreadable になる', async () => {
    await explains('存在しない bundle ファイルを指定した場合のテストです。算出に失敗し、`failure` が `bundle-unreadable` になることを確認します。')
    givenStepSync('3 枚のデッキと dom-to-pptx の bundle が作成されている', () => deckDirectory)
    const result = await whenStep('存在しない bundle を指定してキーを算出する', async () => await computeDeckCacheKeys(keyOptions({
      domToPptxBundlePath: path.join(root, 'lib', 'missing.bundle.js'),
    })))
    thenStepSync('算出が bundle-unreadable で失敗している', () => {
      expect(result.ok).toBe(false)
      if (result.ok) throw new Error('unreachable')
      expect(result.failure).toBe('bundle-unreadable')
    })
  })

  it.each([
    ['chromiumVersion が空', { chromiumVersion: '' }],
    ['chromiumVersion が空白のみ', { chromiumVersion: '  ' }],
    ['pluginVersion が空', { pluginVersion: '' }],
  ])('%s の場合は、failure が invalid-environment になる（環境の情報が欠けたままキャッシュを使わない）', async (_name, overrides) => {
    await explains(`環境の版として \`${JSON.stringify(overrides)}\` を指定した場合のテストです。算出に失敗し、\`failure\` が \`invalid-environment\` になることを確認します。`)
    givenStepSync('3 枚のデッキと dom-to-pptx の bundle が作成されている', () => deckDirectory)
    const result = await whenStep('欠けた環境の版を指定してキーを算出する', async () => await computeDeckCacheKeys(keyOptions(overrides)))
    thenStepSync('算出が invalid-environment で失敗している', () => {
      expect(result.ok).toBe(false)
      if (result.ok) throw new Error('unreachable')
      expect(result.failure).toBe('invalid-environment')
    })
  })
})

describe('manifest の読み書き', () => {
  const entry: SlideCacheEntry = {
    slideHash: 'h'.repeat(64),
    slideNumber: 1,
    clickStep: null,
    pptxFile: 'slide-100.pptx',
    prerenderFiles: [],
    letterSpacingMap: {},
    hrefMap: {},
    hasExplicitAnimation: false,
  }

  it('manifest を書き込んだ後に読み込むと、同じ内容を取得できる', async () => {
    await explains('`writeCacheManifest` と `readCacheManifest` のテストです。書き込んだ manifest を読み込むと、状態 `ok` で同じ内容が返ることを確認します。')
    const manifest = givenStepSync('1 件のエントリを持つ manifest がある', () => createCacheManifest('e'.repeat(64), new Map([[100, entry]])))
    await whenStep('manifest を書き込む', async () => {
      await writeCacheManifest(cacheDirectory, manifest)
    })
    const read = await whenStep('manifest を読み込む', async () => await readCacheManifest(cacheDirectory))
    thenStepSync('書き込んだ内容が status ok で返っている', () => {
      expect(read).toStrictEqual({ status: 'ok', manifest })
    })
  })

  it('manifest.json が存在しない場合は、status が missing になる', async () => {
    await explains('`manifest.json` が存在しない場合のテストです。`readCacheManifest` が状態 `missing` を返すことを確認します。')
    givenStepSync('デッキと cache ディレクトリの置き場が決まっている', () => cacheDirectory)
    const read = await whenStep('存在しない manifest を読み込む', async () => await readCacheManifest(cacheDirectory))
    thenStepSync('status が missing になっている', () => {
      expect(read).toStrictEqual({ status: 'missing' })
    })
  })

  it('manifest.json の内容が不正な場合は、存在しない場合と区別して status が invalid になる', async () => {
    await explains('`manifest.json` が途中で切れた不正な JSON になっている場合のテストです。`readCacheManifest` が `missing` ではなく、状態 `invalid` を返すことを確認します。')
    await givenStep('途中で切れた JSON の manifest.json がある', async () => {
      await mkdir(cacheDirectory, { recursive: true })
      await writeFile(path.join(cacheDirectory, 'manifest.json'), '{"schemaVersion":1,"envHash":')
    })
    const read = await whenStep('manifest を読み込む', async () => await readCacheManifest(cacheDirectory))
    thenStepSync('status が invalid になっている', () => {
      expect(read).toStrictEqual({ status: 'invalid' })
    })
  })

  it('rename に失敗した場合は、旧 manifest を保ち、最終パスに途中までの JSON を残さない', async () => {
    await explains('`writeCacheManifest` で名前の変更（`rename`）に失敗する場合のテストです。例外が発生し、旧 manifest の内容は変わらず、一時ファイルも残らないことを確認します。')
    givenStepSync('デッキと cache ディレクトリの置き場が決まっている', () => cacheDirectory)
    const { old, oldText, next } = await givenStep('旧 manifest が書き込まれ、これから書く新しい manifest がある', async () => {
      const old = createCacheManifest('old'.repeat(20), new Map([[100, entry]]))
      await writeCacheManifest(cacheDirectory, old)
      const oldText = await readFile(path.join(cacheDirectory, 'manifest.json'), 'utf8')
      const next = createCacheManifest('new'.repeat(20), new Map([[200, { ...entry, slideNumber: 2, pptxFile: 'slide-200.pptx' }]]))
      return { old, oldText, next }
    })
    const error = await whenStep('rename が失敗する状態で新しい manifest を書き込む', async () => await rejectionOf(writeCacheManifest(cacheDirectory, next, {
      renameImpl: async () => { throw new Error('rename failed') },
    })))

    const after = await whenStep('旧 manifest と残ったファイルを読み出す', async () => ({
      text: await readFile(path.join(cacheDirectory, 'manifest.json'), 'utf8'),
      read: await readCacheManifest(cacheDirectory),
      remaining: await listDirectory(cacheDirectory),
    }))
    thenStepSync('rename failed で拒否され、旧 manifest が旧内容のままで、一時ファイルが残っていない', () => {
      expect(error).toEqual(expect.objectContaining({ message: expect.stringContaining('rename failed') }))
      // (a) 旧 manifest が旧内容のまま読める
      expect(after.text).toBe(oldText)
      expect(after.read).toStrictEqual({ status: 'ok', manifest: old })
      // (b) 最終パスに部分 JSON が残っていない
      expect(parseCacheManifest(oldText)?.envHash).toBe(old.envHash)
      // 一時ファイルは後始末される
      expect(after.remaining.filter(name => name.startsWith('manifest.json.tmp-'))).toStrictEqual([])
    })
  })

  it('書き込みに失敗した場合も、一時ファイルを残さず、旧 manifest を変更しない', async () => {
    await explains('`writeCacheManifest` が途中まで書いて失敗する場合のテストです。例外が発生し、一時ファイルを残さず、旧 manifest の内容も変わらないことを確認します。')
    givenStepSync('デッキと cache ディレクトリの置き場が決まっている', () => cacheDirectory)
    const old = await givenStep('旧 manifest が書き込まれている', async () => {
      const old = createCacheManifest('old'.repeat(20), new Map([[100, entry]]))
      await writeCacheManifest(cacheDirectory, old)
      return old
    })

    const error = await whenStep('途中まで書いて失敗する状態で書き込む', async () => await rejectionOf(writeCacheManifest(cacheDirectory, old, {
      writeFileImpl: async (filePath: string) => {
        // 途中まで書けた状態で失敗するケースを再現する。
        await writeFile(filePath, '{"schemaVersion":1,"envHa')
        throw new Error('write failed')
      },
    })))

    const after = await whenStep('残ったファイルと manifest を読み出す', async () => ({
      remaining: await listDirectory(cacheDirectory),
      read: await readCacheManifest(cacheDirectory),
    }))
    thenStepSync('write failed で拒否され、一時ファイルが残らず、旧 manifest が変わらない', () => {
      expect(error).toEqual(expect.objectContaining({ message: expect.stringContaining('write failed') }))
      expect(after.remaining.filter(name => name.startsWith('manifest.json.tmp-'))).toStrictEqual([])
      expect(after.read).toStrictEqual({ status: 'ok', manifest: old })
    })
  })

  it('一時ファイルが残っていても、次回の読み込みは成功する', async () => {
    await explains('`manifest.json.tmp-leftover` という一時ファイルが残っている場合のテストです。`readCacheManifest` が、状態 `ok` で正しい内容を返すことを確認します。')
    const manifest = createCacheManifest('e'.repeat(64), new Map([[100, entry]]))
    await givenStep('manifest と残骸の一時ファイルがある', async () => {
      await writeCacheManifest(cacheDirectory, manifest)
      await writeFile(path.join(cacheDirectory, 'manifest.json.tmp-leftover'), '{"schemaVersion":1,"envHash":')
    })
    const read = await whenStep('manifest を読み込む', async () => await readCacheManifest(cacheDirectory))
    thenStepSync('正しい内容が status ok で返っている', () => {
      expect(read).toStrictEqual({ status: 'ok', manifest })
    })
  })
})

describe('saveSlideToCache / materializeCacheEntry', () => {
  it('明示指定のアニメーションのフラグを保存して復元すると、同じ値で往復する', async () => {
    await explains('`saveSlideToCache` と `materializeCacheEntry` のテストです。明示的に指定したアニメーションのフラグ `hasExplicitAnimation` が、保存して復元した後も `true` のままであることを確認します。')
    givenStepSync('変換成果物の置き場と cache ディレクトリの置き場が決まっている', () => ({ slidesDirectory, cacheDirectory }))
    // #1070: ヒットしたステップでも p:timing の除去判定に使うため、エントリに載って復元される。
    const entry = await whenStep('フラグを立てたスライドを保存する', async () => {
      await stageSlideArtifacts(400, [])
      return await saveSlideToCache(saveOptions(400, 4, null, true))
    })
    const materialized = await whenStep('slides ディレクトリを消して復元する', async () => {
      await rm(slidesDirectory, { recursive: true, force: true })
      return await materializeCacheEntry(
        { cacheDirectory, slidesDirectory, stepIndex: 400, slidePrefix: 'slide-' },
        entry!,
      )
    })
    thenStepSync('保存した時点と復元した後の hasExplicitAnimation が true になっている', () => {
      expect(entry?.hasExplicitAnimation).toBe(true)
      expect(materialized?.hasExplicitAnimation).toBe(true)
    })
  })

  it('PNG と meta の対を保存して復元すると、同じ内容が往復する', async () => {
    await explains('PNG 画像とそのメタ情報（`.meta.json`）の対を保存して復元するテストです。保存した内容が `slides` ディレクトリに元の名前で復元され、`letterSpacingMap` と `hrefMap` も一致することを確認します。')
    givenStepSync('変換成果物の置き場と cache ディレクトリの置き場が決まっている', () => ({ slidesDirectory, cacheDirectory }))
    const entry = await whenStep('PNG と meta の対を持つスライドを保存する', async () => {
      await stageSlideArtifacts(100, ['prerender-slide100-0.png', 'prerender-slide100-0.meta.json'])
      return await saveSlideToCache(saveOptions(100, 1, null))
    })
    const materialized = await whenStep('slides ディレクトリを消して復元する', async () => {
      await rm(slidesDirectory, { recursive: true, force: true })
      return await materializeCacheEntry(
        { cacheDirectory, slidesDirectory, stepIndex: 100, slidePrefix: 'slide-' },
        entry!,
      )
    })
    const restored = await whenStep('復元先のファイル名を読み出す', async () => await listDirectory(slidesDirectory))
    thenStepSync('保存したエントリが pptx ファイルと prerender ファイル 2 件を持っている', () => {
      expect(entry?.pptxFile).toBe('slide-100.pptx')
      expect(entry?.prerenderFiles).toStrictEqual([
        'prerender-slide100-0.meta.json',
        'prerender-slide100-0.png',
      ])
    })
    thenStepSync('復元した内容が元のマップと値を持ち、元の名前のファイルが復元されている', () => {
      expect(materialized?.letterSpacingMap).toStrictEqual({ タイトル: { letterSpacing: '-0.02em', fontSize: '32px' } })
      expect(materialized?.hrefMap).toStrictEqual({ リンク: 'https://example.com' })
      expect(materialized?.hasExplicitAnimation).toBe(false)
      expect(restored).toStrictEqual([
        'prerender-slide100-0.meta.json',
        'prerender-slide100-0.png',
        'slide-100.pptx',
      ])
    })
  })

  it('meta がなく PNG だけの場合も、保存して復元できる', async () => {
    await explains('メタ情報がなく、PNG 画像だけを用意した場合のテストです。PNG のみが保存され、復元後の `slides` ディレクトリにも PNG と pptx だけが存在することを確認します。')
    givenStepSync('変換成果物の置き場と cache ディレクトリの置き場が決まっている', () => ({ slidesDirectory, cacheDirectory }))
    // boundingBox が null の要素では PNG だけが書かれる。
    const entry = await whenStep('PNG だけを持つスライドを保存する', async () => {
      await stageSlideArtifacts(200, ['prerender-slide200-0.png'])
      return await saveSlideToCache(saveOptions(200, 2, null))
    })
    const materialized = await whenStep('slides ディレクトリを消して復元する', async () => {
      await rm(slidesDirectory, { recursive: true, force: true })
      return await materializeCacheEntry(
        { cacheDirectory, slidesDirectory, stepIndex: 200, slidePrefix: 'slide-' },
        entry!,
      )
    })
    const restored = await whenStep('復元先のファイル名を読み出す', async () => await listDirectory(slidesDirectory))
    thenStepSync('PNG だけが保存・復元されている', () => {
      expect(entry?.prerenderFiles).toStrictEqual(['prerender-slide200-0.png'])
      expect(materialized).toBeDefined()
      expect(restored).toStrictEqual([
        'prerender-slide200-0.png',
        'slide-200.pptx',
      ])
    })
  })

  it('prerender の画像が 0 件の場合も、保存して復元できる', async () => {
    await explains('スライドの描画済み画像（prerender）が 0 件の場合のテストです。`prerenderFiles` が空になり、復元後の `slides` ディレクトリに pptx だけが存在することを確認します。')
    givenStepSync('変換成果物の置き場と cache ディレクトリの置き場が決まっている', () => ({ slidesDirectory, cacheDirectory }))
    const entry = await whenStep('画像が 0 件のスライドを保存する', async () => {
      await stageSlideArtifacts(300)
      return await saveSlideToCache(saveOptions(300, 3, null))
    })
    const materialized = await whenStep('slides ディレクトリを消して復元する', async () => {
      await rm(slidesDirectory, { recursive: true, force: true })
      return await materializeCacheEntry(
        { cacheDirectory, slidesDirectory, stepIndex: 300, slidePrefix: 'slide-' },
        entry!,
      )
    })
    const restored = await whenStep('復元先のファイル名を読み出す', async () => await listDirectory(slidesDirectory))
    thenStepSync('prerenderFiles が空で、pptx だけが復元されている', () => {
      expect(entry?.prerenderFiles).toStrictEqual([])
      expect(materialized).toBeDefined()
      expect(restored).toStrictEqual(['slide-300.pptx'])
    })
  })

  it('復元先のファイル名は、復元時に指定した slidePrefix で決まる', async () => {
    await explains('保存時とは異なる `slidePrefix`（`page-`）を指定して復元するテストです。復元先のファイル名が `page-100.pptx` になることを確認します。')
    givenStepSync('変換成果物の置き場と cache ディレクトリの置き場が決まっている', () => ({ slidesDirectory, cacheDirectory }))
    const entry = await whenStep('slide- を接頭辞としてスライドを保存する', async () => {
      await stageSlideArtifacts(100)
      return await saveSlideToCache(saveOptions(100, 1, null))
    })
    await whenStep('接頭辞 page- を指定して復元する', async () => {
      await rm(slidesDirectory, { recursive: true, force: true })
      await materializeCacheEntry(
        { cacheDirectory, slidesDirectory, stepIndex: 100, slidePrefix: 'page-' },
        entry!,
      )
    })
    const restored = await whenStep('復元先のファイル名を読み出す', async () => await listDirectory(slidesDirectory))
    thenStepSync('復元したファイル名が page-100.pptx になっている', () => {
      expect(restored).toStrictEqual(['page-100.pptx'])
    })
  })

  it('prerender の判定は区切りまで含めるため、スライド 5 と 50 を取り違えない', async () => {
    await explains('`stepIndex` が 500 と 5000 のように、同じ数字で始まるファイルが存在する場合のテストです。それぞれのエントリが、自分の番号の prerender 画像だけを含むことを確認します。')
    await givenStep('500 と 5000 の成果物を slides ディレクトリに用意する', async () => {
      await stageSlideArtifacts(500, ['prerender-slide500-0.png'])
      await writeFile(path.join(slidesDirectory, 'slide-5000.pptx'), 'pptx-5000')
      await writeFile(path.join(slidesDirectory, 'prerender-slide5000-0.png'), 'data-5000')
    })
    const entries = await whenStep('500 と 5000 をそれぞれ保存する', async () => ({
      entry500: await saveSlideToCache(saveOptions(500, 5, 0)),
      entry5000: await saveSlideToCache(saveOptions(5000, 50, 0)),
    }))
    thenStepSync('それぞれが自分の番号の画像だけを含んでいる', () => {
      expect(entries.entry500?.prerenderFiles).toStrictEqual(['prerender-slide500-0.png'])
      expect(entries.entry5000?.prerenderFiles).toStrictEqual(['prerender-slide5000-0.png'])
    })
  })

  it('slides ディレクトリに pptx が存在しない場合は、保存しない', async () => {
    await explains('`slides` ディレクトリに pptx が存在しない場合のテストです。`saveSlideToCache` が `undefined` を返し、保存しないことを確認します。')
    await givenStep('pptx の無い空の slides ディレクトリがある', async () => {
      await mkdir(slidesDirectory, { recursive: true })
    })
    const saved = await whenStep('スライドの保存を試みる', async () => await saveSlideToCache(saveOptions(100, 1, null)))
    thenStepSync('保存されず undefined が返っている', () => {
      expect(saved).toBeUndefined()
    })
  })

  it('slides ディレクトリの pptx が 0 バイトの場合は、保存しない', async () => {
    await explains('`slides` ディレクトリの pptx のサイズが 0 バイトの場合のテストです。`saveSlideToCache` が `undefined` を返すことを確認します。')
    await givenStep('0 バイトの pptx を slides ディレクトリに置く', async () => {
      await mkdir(slidesDirectory, { recursive: true })
      await writeFile(path.join(slidesDirectory, 'slide-100.pptx'), '')
    })
    const saved = await whenStep('スライドの保存を試みる', async () => await saveSlideToCache(saveOptions(100, 1, null)))
    thenStepSync('保存されず undefined が返っている', () => {
      expect(saved).toBeUndefined()
    })
  })

  it('保存が中断された場合も、既存のキャッシュを保ち、書きかけのファイルを残さない', async () => {
    await explains('既存のキャッシュを上書き保存する途中で、`rename` が失敗する場合のテストです。`undefined` を返し、既存のファイルの内容が変わらず、書きかけのファイルも残らないことを確認します。')
    givenStepSync('変換成果物の置き場と cache ディレクトリの置き場が決まっている', () => ({ slidesDirectory, cacheDirectory }))
    // 1 回目の保存を成功させ、2 回目（上書き）を rename 直前で失敗させる。
    const cachedPptx = path.join(cacheDirectory, 'slide-100.pptx')
    const first = await whenStep('1 回目の保存を成功させる', async () => {
      await stageSlideArtifacts(100, ['prerender-slide100-0.png'])
      return await saveSlideToCache(saveOptions(100, 1, null))
    })
    const originalContent = await whenStep('保存済みの pptx の内容を控える', async () => await readFile(cachedPptx, 'utf8'))

    const failed = await whenStep('pptx を書き換えて、rename が失敗する状態で上書き保存する', async () => {
      await writeFile(path.join(slidesDirectory, 'slide-100.pptx'), 'pptx-100-updated-and-longer')
      return await saveSlideToCache(saveOptions(100, 1, null), {
        renameImpl: async () => { throw new Error('rename failed') },
      })
    })
    const after = await whenStep('キャッシュの pptx とディレクトリ内容を読み出す', async () => ({
      content: await readFile(cachedPptx, 'utf8'),
      names: await listDirectory(cacheDirectory),
    }))
    thenStepSync('上書きが失敗し、旧内容のままで書きかけが残っていない', () => {
      expect(first).toBeDefined()
      expect(failed).toBeUndefined()
      // 上書き対象は旧内容のまま（途中サイズのファイルが正規名に現れない）
      expect(after.content).toBe(originalContent)
      expect(after.names).toStrictEqual([
        'prerender-slide100-0.png',
        'slide-100.pptx',
      ])
    })
  })

  it('prerender の複製の途中で失敗した場合は、書き込み済みのファイルを撤去して undefined を返す', async () => {
    await explains('pptx の複製だけ成功し、prerender の 1 枚目で失敗する場合のテストです。`undefined` を返し、キャッシュに書いた分が残らないことを確認します。')
    await givenStep('pptx と prerender 2 枚がある', async () => {
      await stageSlideArtifacts(100, ['prerender-slide100-0.png', 'prerender-slide100-1.png'])
    })
    // pptx の複製だけ成功させ、prerender の 1 枚目で失敗させる。
    const saved = await whenStep('prerender の 1 枚目の複製に失敗させて保存する', async () => await saveSlideToCache(saveOptions(100, 1, null), {
      copyFileImpl: copyFailingAfter(1),
    }))
    const names = await whenStep('キャッシュのディレクトリ内容を読み出す', async () => await listDirectory(cacheDirectory))
    thenStepSync('undefined が返り、キャッシュに書いた分が残っていない', () => {
      expect(saved).toBeUndefined()
      expect(names).toStrictEqual([])
    })
  })

  it.each([
    ['pptx のみ削除', 'slide-100.pptx'],
    ['PNG を 1 つ削除', 'prerender-slide100-1.png'],
    ['meta のみ削除', 'prerender-slide100-0.meta.json'],
  ])('キャッシュの実体が欠けている場合（%s）は、キャッシュを使わない扱いにする', async (_name, removedName) => {
    await explains(`キャッシュに保存した \`${removedName}\` を削除した場合のテストです。\`materializeCacheEntry\` が \`undefined\` を返し、\`slides\` ディレクトリは作成されないことを確認します。`)
    givenStepSync('変換成果物の置き場と cache ディレクトリの置き場が決まっている', () => ({ slidesDirectory, cacheDirectory }))
    const entry = await whenStep('3 つの成果物を持つスライドを保存する', async () => {
      await stageSlideArtifacts(100, [
        'prerender-slide100-0.png',
        'prerender-slide100-0.meta.json',
        'prerender-slide100-1.png',
      ])
      return await saveSlideToCache(saveOptions(100, 1, null))
    })
    await whenStep('キャッシュの成果物を 1 つ削除し、slides ディレクトリを消す', async () => {
      await rm(path.join(cacheDirectory, removedName))
      await rm(slidesDirectory, { recursive: true, force: true })
    })
    const materialized = await whenStep('欠けたキャッシュの復元を試みる', async () => await materializeCacheEntry(
      { cacheDirectory, slidesDirectory, stepIndex: 100, slidePrefix: 'slide-' },
      entry!,
    ))
    const isCreated = await whenStep('slides ディレクトリが作成されたかを調べる', async () => await isExists(slidesDirectory))
    thenStepSync('復元が undefined で、slides ディレクトリが作成されていない', () => {
      expect(materialized).toBeUndefined()
      expect(isCreated).toBe(false)
    })
  })

  it('キャッシュの実体が 0 バイトの場合も、キャッシュを使わない扱いにする', async () => {
    await explains('キャッシュに保存した PNG 画像を 0 バイトにした場合のテストです。`materializeCacheEntry` が `undefined` を返すことを確認します。')
    givenStepSync('変換成果物の置き場と cache ディレクトリの置き場が決まっている', () => ({ slidesDirectory, cacheDirectory }))
    const entry = await whenStep('PNG を持つスライドを保存する', async () => {
      await stageSlideArtifacts(100, ['prerender-slide100-0.png'])
      return await saveSlideToCache(saveOptions(100, 1, null))
    })
    await whenStep('キャッシュの PNG を 0 バイトにし、slides ディレクトリを消す', async () => {
      await writeFile(path.join(cacheDirectory, 'prerender-slide100-0.png'), '')
      await rm(slidesDirectory, { recursive: true, force: true })
    })
    const materialized = await whenStep('0 バイトのキャッシュの復元を試みる', async () => await materializeCacheEntry(
      { cacheDirectory, slidesDirectory, stepIndex: 100, slidePrefix: 'slide-' },
      entry!,
    ))
    thenStepSync('復元が undefined になっている', () => {
      expect(materialized).toBeUndefined()
    })
  })

  it('復元の途中で失敗した場合は、部分的な復元を残さず、ヒットしない扱いにする', async () => {
    await explains('復元の途中（3 件のうち 2 件の複製の後）で失敗する場合のテストです。`undefined` を返し、`slides` ディレクトリにファイルが残らないことを確認します。')
    givenStepSync('変換成果物の置き場と cache ディレクトリの置き場が決まっている', () => ({ slidesDirectory, cacheDirectory }))
    // 部分復元を残すと、再変換で生成される枚数が少ない場合に、古い prerender が残る。
    // 古い prerender は findPrerenderImages の連番走査に拾われ、気づかれないまま取り込まれる。
    const entry = await whenStep('prerender 2 枚を持つスライドを保存する', async () => {
      await stageSlideArtifacts(100, ['prerender-slide100-0.png', 'prerender-slide100-1.png'])
      return await saveSlideToCache(saveOptions(100, 1, null))
    })
    const materialized = await whenStep('2 件の複製の後に失敗する状態で復元する', async () => {
      await rm(slidesDirectory, { recursive: true, force: true })
      return await materializeCacheEntry(
        { cacheDirectory, slidesDirectory, stepIndex: 100, slidePrefix: 'slide-' },
        entry!,
        { copyFileImpl: copyFailingAfter(2) },
      )
    })
    const restored = await whenStep('復元先のファイル名を読み出す', async () => await listDirectory(slidesDirectory))
    thenStepSync('復元が undefined で、slides ディレクトリにファイルが残っていない', () => {
      expect(materialized).toBeUndefined()
      expect(restored).toStrictEqual([])
    })
  })

  it('並列で保存した後に manifest を 1 回書くと、全エントリが含まれる', async () => {
    await explains('4 件のスライドを並列に保存し、最後に `manifest.json` を 1 回だけ書き込むテストです。読み込んだ manifest は 4 件すべてのエントリを含み、各ファイルがキャッシュのディレクトリに揃っていることを確認します。')
    const steps = [100, 200, 300, 401]
    await givenStep('4 件のスライドの成果物がある', async () => {
      for (const stepIndex of steps) {
        await stageSlideArtifacts(stepIndex, [`prerender-slide${String(stepIndex)}-0.png`])
      }
    })

    const saved = await whenStep('4 件のスライドを並列に保存し、manifest を 1 回書き込む', async () => {
      const results = await Promise.all(steps.map(async stepIndex => ({
        stepIndex,
        entry: await saveSlideToCache(saveOptions(stepIndex, Math.floor(stepIndex / 100), stepIndex % 100)),
      })))
      const entries = new Map<number, SlideCacheEntry>()
      for (const { stepIndex, entry } of results) {
        if (entry) entries.set(stepIndex, entry)
      }
      await writeCacheManifest(cacheDirectory, createCacheManifest('e'.repeat(64), entries))
      return results
    })

    const after = await whenStep('manifest とキャッシュのディレクトリ内容を読み出す', async () => ({
      read: await readCacheManifest(cacheDirectory),
      names: await listDirectory(cacheDirectory),
    }))
    thenStepSync('manifest が 4 件のエントリを含み、ファイルが揃っている', () => {
      for (const { entry } of saved) {
        expect(entry).toBeDefined()
      }
      const readEntries = after.read.status === 'ok' ? after.read.manifest.entries : {}
      expect(Object.keys(readEntries).toSorted(compareStrings)).toStrictEqual(['100', '200', '300', '401'])
      expect(after.names).toStrictEqual([
        'manifest.json',
        'prerender-slide100-0.png',
        'prerender-slide200-0.png',
        'prerender-slide300-0.png',
        'prerender-slide401-0.png',
        'slide-100.pptx',
        'slide-200.pptx',
        'slide-300.pptx',
        'slide-401.pptx',
      ])
    })
  })
})

describe('clearOrphanedCacheArtifacts', () => {
  it('既知の命名のファイルだけを削除し、manifest.json と一時ファイルは残す', async () => {
    await explains('`clearOrphanedCacheArtifacts` のテストです。`slide-100.pptx` や `prerender-slide100-0.png` などの既知の名前だけを削除し、`manifest.json` と `.tmp-` を含む一時ファイルは残すことを確認します。')
    await givenStep('既知の名前のファイルと、manifest・一時ファイルがある', async () => {
      await mkdir(cacheDirectory, { recursive: true })
      await writeFile(path.join(cacheDirectory, 'slide-100.pptx'), 'pptx-100')
      await writeFile(path.join(cacheDirectory, 'prerender-slide100-0.png'), 'png-100')
      await writeFile(path.join(cacheDirectory, 'prerender-slide100-0.meta.json'), '{}')
      await writeFile(path.join(cacheDirectory, 'manifest.json'), '{"schemaVersion":1,"envHash":')
      await writeFile(path.join(cacheDirectory, 'manifest.json.tmp-abc123'), '{"schemaVersion":1')
      await writeFile(path.join(cacheDirectory, 'prerender-slide200-0.png.tmp-def456'), 'partial')
    })

    await whenStep('孤立した成果物を削除する', async () => {
      await clearOrphanedCacheArtifacts(cacheDirectory)
    })

    const names = await whenStep('残ったファイル名を読み出す', async () => await listDirectory(cacheDirectory))
    thenStepSync('manifest.json と一時ファイルだけが残っている', () => {
      expect(names).toStrictEqual([
        'manifest.json',
        'manifest.json.tmp-abc123',
        'prerender-slide200-0.png.tmp-def456',
      ])
    })
  })

  it('cache ディレクトリが存在しない場合も、失敗しない', async () => {
    await explains('`cache` ディレクトリが存在しない場合のテストです。`clearOrphanedCacheArtifacts` が例外を発生させずに完了することを確認します。')
    const directory = givenStepSync('存在しない cache ディレクトリのパスがある', () => cacheDirectory)
    const error = await whenStep('存在しない cache ディレクトリの孤立成果物を削除する', async () => await rejectionOf(clearOrphanedCacheArtifacts(directory)))
    thenStepSync('例外が発生しない', () => {
      expect(error).toBeUndefined()
    })
  })
})

describe('pruneCache', () => {
  it('スキャン結果に存在しないエントリの成果物だけを削除する', async () => {
    await explains('`pruneCache` のテストです。生存する `stepIndex` として 100 だけを渡し、200 のエントリと成果物だけが削除され、100 の分は残ることを確認します。')
    givenStepSync('変換成果物の置き場と cache ディレクトリの置き場が決まっている', () => ({ slidesDirectory, cacheDirectory }))
    const manifest = await whenStep('100 と 200 を保存し、manifest を書き込む', async () => {
      await stageSlideArtifacts(100, ['prerender-slide100-0.png'])
      await stageSlideArtifacts(200, ['prerender-slide200-0.png', 'prerender-slide200-0.meta.json'])
      const kept = await saveSlideToCache(saveOptions(100, 1, null))
      const removed = await saveSlideToCache(saveOptions(200, 2, null))
      const created = createCacheManifest('e'.repeat(64), new Map([[100, kept!], [200, removed!]]))
      await writeCacheManifest(cacheDirectory, created)
      return created
    })

    const pruned = await whenStep('生存する stepIndex を 100 だけにして prune する', async () => {
      const result = await pruneCache(cacheDirectory, manifest, { fullScan: true, stepIndexes: [100] })
      await writeCacheManifest(cacheDirectory, result)
      return result
    })

    const after = await whenStep('残ったファイル名と manifest を読み出す', async () => ({
      names: await listDirectory(cacheDirectory),
      read: await readCacheManifest(cacheDirectory),
    }))
    thenStepSync('100 のエントリと成果物だけが残っている', () => {
      expect(Object.keys(pruned.entries)).toStrictEqual(['100'])
      expect(after.names).toStrictEqual([
        'manifest.json',
        'prerender-slide100-0.png',
        'slide-100.pptx',
      ])
      expect(after.read).toStrictEqual({ status: 'ok', manifest: pruned })
    })
  })

  it('すべての stepIndex が生存している場合は、何も削除しない', async () => {
    await explains('`pruneCache` に、保存済みのすべての `stepIndex` を生存として渡す場合のテストです。manifest が変わらず、ファイルも削除されないことを確認します。')
    const manifest = await givenStep('100 を保存して manifest がある', async () => {
      await stageSlideArtifacts(100, ['prerender-slide100-0.png'])
      const entry = await saveSlideToCache(saveOptions(100, 1, null))
      return createCacheManifest('e'.repeat(64), new Map([[100, entry!]]))
    })

    const pruned = await whenStep('保存済みの stepIndex をすべて生存として prune する', async () => await pruneCache(cacheDirectory, manifest, { fullScan: true, stepIndexes: [100] }))
    const names = await whenStep('キャッシュのディレクトリ内容を読み出す', async () => await listDirectory(cacheDirectory))
    thenStepSync('manifest が変わらず、ファイルが削除されていない', () => {
      expect(pruned).toStrictEqual(manifest)
      expect(names).toStrictEqual([
        'prerender-slide100-0.png',
        'slide-100.pptx',
      ])
    })
  })

  it('渡した集合に存在しない stepIndex はすべて削除する（部分的なスキャン結果を渡してはならない）', async () => {
    await explains('`pruneCache` に、`stepIndex` として 200 だけを渡す場合のテストです。渡した集合にない 100 のエントリと成果物がすべて削除されることを確認します。')
    // `--only` / `--onlySteps` の結果で呼ぶとキャッシュがほぼ全消去されるのは仕様。
    // そのため呼び出し側には、型（FullScanSteps の fullScan: true）で全走査であることを明示させている。
    const manifest = await givenStep('100 と 200 を保存して manifest がある', async () => {
      await stageSlideArtifacts(100, ['prerender-slide100-0.png'])
      await stageSlideArtifacts(200)
      const first = await saveSlideToCache(saveOptions(100, 1, null))
      const second = await saveSlideToCache(saveOptions(200, 2, null))
      return createCacheManifest('e'.repeat(64), new Map([[100, first!], [200, second!]]))
    })

    const pruned = await whenStep('生存する stepIndex を 200 だけにして prune する', async () => await pruneCache(cacheDirectory, manifest, { fullScan: true, stepIndexes: [200] }))
    const names = await whenStep('キャッシュのディレクトリ内容を読み出す', async () => await listDirectory(cacheDirectory))
    thenStepSync('200 のエントリと成果物だけが残っている', () => {
      expect(Object.keys(pruned.entries)).toStrictEqual(['200'])
      expect(names).toStrictEqual(['slide-200.pptx'])
    })
  })
})
