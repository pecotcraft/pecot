/**
@module-tag component
*/
// lock の shiki / @shikijs/* / vite が各 1 版であること (#1233) を見る。
// あわせて、vite の範囲が catalog の 1 か所で @slidev/cli の範囲内にあること (#170) を見る。
// 永続層 (npm install) は実取得を伴うので、ここでは lock と宣言の範囲一致だけを見る。

/* eslint-disable security/detect-non-literal-fs-filename -- 触るのはリポジトリ内の追跡ファイルと install 済み manifest のみ */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'
import { parse, parseAllDocuments } from 'yaml'

import { compareStrings } from '../../../src/domain/_shared/compare-strings.js'
import { isRecord } from '../../../src/domain/_shared/json.js'
import { caretRangeOutside, caretRangeViolation } from '../../_helpers/caret-range.js'
import { explains } from '../../_helpers/explains.js'
import { testFeature } from '../../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../_helpers/step.js'

testFeature('PV-ALL-RUNTIME_ENVIRONMENT')

// tests/unit/infra → cli/
const CLI_ROOT = path.resolve(import.meta.dirname, '..', '..', '..')
const PLUGIN_ROOT = path.resolve(CLI_ROOT, '..')
// 依存と lock は repo root の 1 つの pnpm workspace が持つ (#113)。
const REPO_ROOT = path.resolve(PLUGIN_ROOT, '..', '..')
const LOCKFILE = path.join(REPO_ROOT, 'pnpm-lock.yaml')
// nodeLinker: hoisted なので workspace の依存は repo root の node_modules 直下に並ぶ。
const SLIDEV_CLI_MANIFEST = path.join(REPO_ROOT, 'node_modules', '@slidev', 'cli', 'package.json')
const RUNTIME_MANIFEST = path.join(PLUGIN_ROOT, 'assets', 'slidev', 'runtime', 'package.json')
const WORKSPACE = path.join(REPO_ROOT, 'pnpm-workspace.yaml')

// 固定の対象。`vite` は完全一致（`vite-plugin-*` / `vitefu` / `vitest` を巻き込まない）。`@slidev/types` は theme-default 経由で別の版が残るため対象にしない。
function isPinnedPackage(name: string): boolean {
  return name === 'shiki' || name === 'vite' || name.startsWith('@shikijs/')
}

/**
`packages` のキー (`name@version`) を名前と版に分ける。スコープ付き名の先頭 `@` を避けるため最後の `@` で切る。
*/
function splitPackageKey(key: string): { readonly name: string, readonly version: string } {
  const separator = key.lastIndexOf('@')
  return { name: key.slice(0, separator), version: key.slice(separator + 1) }
}

/**
lock の全文書の `packages` から、固定対象の名前ごとの版の集合を集める。
pnpm-lock.yaml は `---` 区切りの 2 文書なので `parse` ではなく `parseAllDocuments` で読む。
*/
function pinnedVersionsByPackage(lockfile: string): ReadonlyMap<string, ReadonlySet<string>> {
  const versions = new Map<string, Set<string>>()
  const documents = parseAllDocuments(readFileSync(lockfile, 'utf8'))
  for (const document of documents) {
    const contents: unknown = document.toJS()
    const packages = isRecord(contents) ? contents['packages'] : undefined
    if (!isRecord(packages)) continue
    for (const key of Object.keys(packages)) {
      const { name, version } = splitPackageKey(key)
      if (!isPinnedPackage(name)) continue
      const known = versions.get(name) ?? new Set<string>()
      known.add(version)
      versions.set(name, known)
    }
  }
  return versions
}

type ManifestField = 'dependencies' | 'devDependencies' | 'optionalDependencies'

/**
manifest の `field`（`ManifestField`）の欄を読む。ファイルが無い場合は `exists` を偽にして返す（呼び出したテストの Then が未 install として失敗させる）。
*/
function readManifestField(file: string, field: ManifestField): { readonly file: string, readonly exists: boolean, readonly entries: ReadonlyMap<string, string> } {
  if (!existsSync(file)) return { file, exists: false, entries: new Map() }
  // eslint-disable-next-line no-restricted-syntax -- JSON.parse 戻りの narrowing
  const manifest = JSON.parse(readFileSync(file, 'utf8')) as Partial<Record<ManifestField, Record<string, string>>>
  const section = Object.entries(manifest).find(([key]) => key === field)
  return { file, exists: true, entries: new Map(Object.entries(section?.[1] ?? {})) }
}

// 引数は (catalog.vite, @slidev/cli の宣言)。順を取り違えると判定が逆になる。
function catalogViteOutside(catalogVite: string, slidevVite: string): string | undefined {
  return caretRangeOutside(catalogVite, slidevVite)
}

describe('固定対象の単一版 (#1233)', () => {
  it('ロックファイルでは、shiki・@shikijs/*・vite が、パッケージごとに 1 つの版だけになる', async () => {
    await explains('`pnpm-lock.yaml` の `packages` を調べるテストです。`shiki`・`vite`・`@shikijs/` で始まるパッケージのそれぞれについて、版が 1 つだけになることを確認します。')
    const lockfile = givenStepSync('pnpm-lock.yaml がある', () => LOCKFILE)
    const versions = whenStepSync('lock の shiki・shikijs・vite の版を集める', () => pinnedVersionsByPackage(lockfile))

    thenStepSync('チェックが空振りせず、パッケージごとに版が 1 つだけになる', () => {
      // チェックが空振りしていないこと (キーの切り方が破損すると全件 0 件で通ってしまう)
      expect(versions.keys().toArray()).toEqual(expect.arrayContaining(['shiki', 'vite', '@shikijs/core', '@shikijs/langs']))

      const split = versions.entries()
        .filter(([, known]) => known.size > 1)
        .map(([name, known]) => `${name}: ${known.values().toArray().toSorted(compareStrings).join(' / ')}`)
        .toArray()
      expect(split, `版が割れているパッケージ:\n${split.join('\n')}`).toEqual([])
    })
  })

  it('固定した shiki 系の版が、@slidev/cli の宣言する範囲に収まる', async () => {
    await explains('実行時の依存の `package.json` のテストです。`shiki`・`@shikijs/langs`・`@shikijs/themes` の版が、`@slidev/cli` が宣言する `shiki` の範囲に収まることを確認します。')
    const manifests = givenStepSync('@slidev/cli と実行時の依存の package.json がある', () => ({ slidev: SLIDEV_CLI_MANIFEST, runtime: RUNTIME_MANIFEST }))
    const { slidevManifest, runtimeManifest, mismatches } = whenStepSync('manifest の shiki 系の範囲の外を集める', () => {
      // 永続層は lock なしの npm install で、shiki と兄弟は互いを同版の完全一致で引く。
      // 期待側が未宣言なら不一致として扱い、undefined 同士の比較で通らないようにする。
      const slidevManifest = readManifestField(manifests.slidev, 'dependencies')
      const runtimeManifest = readManifestField(manifests.runtime, 'dependencies')
      const slidev = slidevManifest.entries
      const runtime = runtimeManifest.entries
      const shikiRange = slidev.get('shiki')
      const shikiNames = ['shiki', '@shikijs/langs', '@shikijs/themes']

      const mismatches = shikiNames
        .map(name => ({ name, pinned: runtime.get(name) }))
        .filter(({ pinned }) => shikiRange === undefined || pinned === undefined || caretRangeViolation(pinned, shikiRange) !== undefined)
        .map(({ name, pinned = '(宣言なし)' }) =>
          `${name}: manifest=${pinned} / @slidev/cli の shiki=${shikiRange ?? '(宣言なし)'}`)
      return { slidevManifest, runtimeManifest, mismatches }
    })

    thenStepSync('両方の package.json が存在し、shiki・@shikijs/langs・@shikijs/themes の版が、@slidev/cli の宣言する範囲に収まる', () => {
      expect(slidevManifest.exists, `未 install または不在: ${slidevManifest.file}`).toBe(true)
      expect(runtimeManifest.exists, `未 install または不在: ${runtimeManifest.file}`).toBe(true)
      expect(mismatches, `範囲が食い違っている:\n${mismatches.join('\n')}`).toEqual([])
    })
  })
})

/**
pnpm-workspace.yaml を読み、`packages` と `catalog.vite` を生の値で返す。検証は呼び出し側の it で行う。
*/
function readWorkspace(file: string): { readonly packages: unknown, readonly catalogVite: unknown } {
  const workspace: unknown = parse(readFileSync(file, 'utf8'))
  const catalog = isRecord(workspace) ? workspace['catalog'] : undefined
  return {
    packages: isRecord(workspace) ? workspace['packages'] : undefined,
    catalogVite: isRecord(catalog) ? catalog['vite'] : undefined,
  }
}

describe('vite の範囲の一元化 (#170)', () => {
  it('workspace のすべてのメンバーで、vite は catalog: で参照する', async () => {
    await explains('`pnpm-workspace.yaml` の `packages` に含まれる各メンバーの `package.json` のテストです。`vite` の範囲が、`catalog:` の参照のみであることを確認します。')
    const workspaceFile = givenStepSync('pnpm-workspace.yaml がある', () => WORKSPACE)
    const { packages, nonStrings, violations, manifests } = whenStepSync('各メンバーの package.json の vite の参照を読む', () => {
      const { packages } = readWorkspace(workspaceFile)
      const members: readonly unknown[] = Array.isArray(packages) ? packages : []
      const nonStrings = members.filter(entry => typeof entry !== 'string')
      const sections: readonly ManifestField[] = ['dependencies', 'devDependencies', 'optionalDependencies']
      const violations: string[] = []
      const manifests: { file: string, exists: boolean }[] = []
      for (const member of ['.', ...members.filter((entry): entry is string => typeof entry === 'string')]) {
        const file = path.join(REPO_ROOT, member, 'package.json')
        if (!existsSync(file)) continue
        for (const section of sections) {
          const manifest = readManifestField(file, section)
          manifests.push(manifest)
          const range = manifest.entries.get('vite')
          if (range !== undefined && range !== 'catalog:') violations.push(`${member} の ${section}: vite=${range}`)
        }
      }
      return { packages, nonStrings, violations, manifests }
    })

    thenStepSync('vite の範囲が、すべてのメンバーで catalog: の参照だけになる', () => {
      for (const { exists, file } of manifests) {
        expect(exists, `未 install または不在: ${file}`).toBe(true)
      }
      expect(Array.isArray(packages), 'pnpm-workspace.yaml に packages がない').toBe(true)
      expect(nonStrings, 'pnpm-workspace.yaml の packages に文字列以外がある').toEqual([])
      expect(violations, `vite の範囲は pnpm-workspace.yaml の catalog.vite に置き、ここは catalog: とする:\n${violations.join('\n')}`).toEqual([])
    })
  })

  it('catalog の vite が、@slidev/cli の宣言する vite の範囲に収まる', async () => {
    await explains('`pnpm-workspace.yaml` の `catalog.vite` のテストです。`@slidev/cli` が宣言する `vite` の範囲に、`catalog.vite` が収まることを確認します。')
    const files = givenStepSync('pnpm-workspace.yaml と @slidev/cli の package.json がある', () => ({ workspace: WORKSPACE, slidev: SLIDEV_CLI_MANIFEST }))
    const { slidevManifest, expected, catalogVite } = whenStepSync('catalog.vite と @slidev/cli の vite を読む', () => {
      // 期待側が未宣言、または catalog.vite が文字列でないときは落とす。
      const slidevManifest = readManifestField(files.slidev, 'dependencies')
      const expected = slidevManifest.entries.get('vite')
      const { catalogVite } = readWorkspace(files.workspace)
      return { slidevManifest, expected, catalogVite }
    })

    thenStepSync('catalog.vite が、@slidev/cli の宣言する vite の範囲に収まる', () => {
      expect(slidevManifest.exists, `未 install または不在: ${slidevManifest.file}`).toBe(true)
      expect(expected, '@slidev/cli が vite を宣言していない').toBeDefined()
      expect(typeof catalogVite, 'pnpm-workspace.yaml の catalog.vite が文字列ではない').toBe('string')
      const reason = typeof catalogVite === 'string' && expected !== undefined ? catalogViteOutside(catalogVite, expected) : undefined
      expect(
        reason,
        `pnpm-workspace.yaml の catalog.vite=${String(catalogVite)} が @slidev/cli の vite=${expected ?? '(宣言なし)'} の範囲の外: ${reason ?? ''}`,
      ).toBeUndefined()
    })
  })
})

describe('catalogViteOutside', () => {
  it('catalog の vite の下限が @slidev/cli の範囲以上なら、範囲に収まると判定する', async () => {
    await explains('`catalogViteOutside` のテストです。`^8.3.7` を `@slidev/cli` の `^8.3.6` と比較した場合に、範囲に収まるものとして `undefined` を返すことを確認します。')
    const ranges = givenStepSync('catalog の vite が ^8.3.7 で、@slidev/cli の範囲が ^8.3.6 の組がある', () => ({ catalogVite: '^8.3.7', slidevVite: '^8.3.6' }))
    const reason = whenStepSync('catalog の vite が範囲の外かどうかを判定する', () => catalogViteOutside(ranges.catalogVite, ranges.slidevVite))
    thenStepSync('範囲に収まると判定される', () => {
      expect(reason).toBeUndefined()
    })
  })

  it('下限が同じなら、範囲に収まると判定する', async () => {
    await explains('`catalogViteOutside` のテストです。`^8.3.6` を `@slidev/cli` の `^8.3.6` と比較した場合に、範囲に収まるものとして `undefined` を返すことを確認します。')
    const ranges = givenStepSync('catalog の vite と @slidev/cli の範囲が、どちらも ^8.3.6 の組がある', () => ({ catalogVite: '^8.3.6', slidevVite: '^8.3.6' }))
    const reason = whenStepSync('catalog の vite が範囲の外かどうかを判定する', () => catalogViteOutside(ranges.catalogVite, ranges.slidevVite))
    thenStepSync('範囲に収まると判定される', () => {
      expect(reason).toBeUndefined()
    })
  })

  it('catalog の vite の下限が @slidev/cli より低ければ、範囲の外と判定する', async () => {
    await explains('`catalogViteOutside` のテストです。`^8.3.5` を `@slidev/cli` の `^8.3.6` と比較した場合に、範囲の外であることを示す理由を返すことを確認します。')
    const ranges = givenStepSync('catalog の vite が ^8.3.5 で、@slidev/cli の範囲が ^8.3.6 の組がある', () => ({ catalogVite: '^8.3.5', slidevVite: '^8.3.6' }))
    const reason = whenStepSync('catalog の vite が範囲の外かどうかを判定する', () => catalogViteOutside(ranges.catalogVite, ranges.slidevVite))
    thenStepSync('範囲の外であることを示す理由を返す', () => {
      expect(reason).toBeDefined()
    })
  })

  it('2 つの引数を逆にして渡すと、範囲の外と判定する', async () => {
    await explains('`catalogViteOutside` のテストです。引数の順序が catalog の値、`@slidev/cli` の値の順であるため、`^8.3.6` と `^8.3.7` を逆にして渡すと、範囲の外であることを示す理由を返すことを確認します。')
    const ranges = givenStepSync('catalog の vite が ^8.3.6 で、@slidev/cli の範囲が ^8.3.7 の組がある', () => ({ catalogVite: '^8.3.6', slidevVite: '^8.3.7' }))
    const reason = whenStepSync('catalog の vite が範囲の外かどうかを判定する', () => catalogViteOutside(ranges.catalogVite, ranges.slidevVite))
    thenStepSync('範囲の外であることを示す理由を返す', () => {
      expect(reason).toBeDefined()
    })
  })
})
