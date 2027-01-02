/**
@module-tag component-integration
*/
// infra/slidev-project/fs.ts の sync helper を一時 dir で単独検証する。
// 対象は `writeGeneratedFiles`・`projectDirectoryExists`・`hasSlidesMd`。

/* eslint-disable security/detect-non-literal-fs-filename */
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { compareStrings } from '../../../src/domain/_shared/compare-strings.js'

import {
  hasSlidesMd,
  projectDirectoryExists,
  syncGeneratedFiles,
  writeGeneratedFiles,
} from '../../../src/infra/slidev-project/fs.js'
import { START_SCRIPT_SOURCE, viteConfigSource } from '../../../src/domain/slidev-project/generated-files.js'
import { explains } from '../../_helpers/explains.js'
import { testFeature } from '../../_helpers/test-feature.js'
import { givenStep, givenStepSync, thenStepSync, whenStep } from '../../_helpers/step.js'

testFeature('PV-MCP-SLIDE_SYNC')

const state = { temporaryRoot: '' }

beforeEach(() => {
  state.temporaryRoot = mkdtempSync(path.join(tmpdir(), 'pecotv-fs-sync-'))
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(state.temporaryRoot, { recursive: true, force: true })
})

describe('writeGeneratedFiles', () => {
  it('vite.config.ts と start.mjs を本体の生成内容で書き、同名のファイルがあれば置き換える', async () => {
    await explains('Slidev のプロジェクトに生成ファイルを書く `writeGeneratedFiles` のテストです。古い内容の `vite.config.ts` と `start.mjs` がある場合に、`viteConfigSource` と `START_SCRIPT_SOURCE` の内容に書き換えることを確認します。')
    const project = givenStepSync('古い内容の vite.config.ts と start.mjs を持つ Slidev のプロジェクトがある', () => {
      const project = path.join(state.temporaryRoot, 'talk')
      mkdirSync(project, { recursive: true })
      writeFileSync(path.join(project, 'vite.config.ts'), 'OLD-VITE')
      writeFileSync(path.join(project, 'start.mjs'), 'OLD-START')
      return project
    })
    await whenStep('生成ファイルを書く', async () => {
      await writeGeneratedFiles(project, { themeName: 'slidev-theme-x' })
    })
    thenStepSync('vite.config.ts と start.mjs が、本体の生成内容に書き換わる', () => {
      expect(readFileSync(path.join(project, 'vite.config.ts'), 'utf8')).toBe(viteConfigSource({ themeName: 'slidev-theme-x' }))
      expect(readFileSync(path.join(project, 'start.mjs'), 'utf8')).toBe(START_SCRIPT_SOURCE)
    })
  })

  it('start.mjs は、実行権限を付けて書く', async () => {
    await explains('Slidev のプロジェクトに生成ファイルを書く `writeGeneratedFiles` のテストです。実行権限のない `start.mjs` がある場合に、書き込んだ後のファイルのモードが `0o755` になることを確認します。')
    const project = givenStepSync('実行権限の無い start.mjs を持つ Slidev のプロジェクトがある', () => {
      const project = path.join(state.temporaryRoot, 'talk')
      mkdirSync(project, { recursive: true })
      writeFileSync(path.join(project, 'start.mjs'), 'OLD-START', { mode: 0o644 })
      return project
    })
    await whenStep('生成ファイルを書く', async () => {
      await writeGeneratedFiles(project, {})
    })
    thenStepSync('start.mjs のモードが 755 になる', () => {
      expect(statSync(path.join(project, 'start.mjs')).mode & 0o777).toBe(0o755)
    })
  })
})

describe('syncGeneratedFiles', () => {
  const options = { themeName: 'slidev-theme-x' }

  it('内容が違うファイルだけを本体の現在の内容で書き直し、書いたファイル名を返す', async () => {
    await explains('生成ファイルを本体の内容と同期する `syncGeneratedFiles` のテストです。`vite.config.ts` が古く、`start.mjs` が最新の場合に、`vite.config.ts` だけを書き直して返すことを確認します。')
    const project = givenStepSync('内容の違う vite.config.ts と、内容が一致する start.mjs を持つ Slidev のプロジェクトがある', () => {
      const project = path.join(state.temporaryRoot, 'talk')
      mkdirSync(project, { recursive: true })
      writeFileSync(path.join(project, 'vite.config.ts'), 'OLD-CONFIG')
      writeFileSync(path.join(project, 'start.mjs'), START_SCRIPT_SOURCE, { mode: 0o755 })
      return project
    })
    const written = await whenStep('生成ファイルを同期する', async () => await syncGeneratedFiles(project, options))
    thenStepSync('vite.config.ts だけを本体の現在の内容で書き直し、書いたファイル名を返す', () => {
      expect(written).toStrictEqual(['vite.config.ts'])
      expect(readFileSync(path.join(project, 'vite.config.ts'), 'utf8')).toBe(viteConfigSource(options))
      expect(readdirSync(project).toSorted(compareStrings)).toStrictEqual(['start.mjs', 'vite.config.ts'])
    })
  })

  it('内容が同じなら、書き込まず、更新時刻も変えない', async () => {
    await explains('生成ファイルを本体の内容と同期する `syncGeneratedFiles` のテストです。すでに同期済みのファイルに対して再度実行した場合に、何も書かずに空の配列を返し、更新時刻が変わらないことを確認します。')
    const project = await givenStep('生成済みのファイルがあり、更新時刻が 1 にそろっている Slidev のプロジェクトがある', async () => {
      const project = path.join(state.temporaryRoot, 'talk')
      mkdirSync(project, { recursive: true })
      await syncGeneratedFiles(project, options)
      utimesSync(path.join(project, 'vite.config.ts'), 1, 1)
      utimesSync(path.join(project, 'start.mjs'), 1, 1)
      return project
    })
    const written = await whenStep('生成ファイルをもう一度同期する', async () => await syncGeneratedFiles(project, options))
    thenStepSync('何も書かずに空の配列を返し、更新時刻が変わらない', () => {
      expect(written).toStrictEqual([])
      expect(statSync(path.join(project, 'vite.config.ts')).mtimeMs).toBe(1000)
      expect(statSync(path.join(project, 'start.mjs')).mtimeMs).toBe(1000)
    })
  })

  it('改行を CRLF に変えただけの違いは、書き直さない', async () => {
    await explains('生成ファイルを本体の内容と同期する `syncGeneratedFiles` のテストです。`vite.config.ts` の改行だけを CRLF にした場合は、内容が同じとみなされ、何も書かずに空の配列を返すことを確認します。')
    const project = await givenStep('生成済みのファイルがあり、vite.config.ts の改行だけが CRLF になっている Slidev のプロジェクトがある', async () => {
      const project = path.join(state.temporaryRoot, 'talk')
      mkdirSync(project, { recursive: true })
      await syncGeneratedFiles(project, options)
      writeFileSync(path.join(project, 'vite.config.ts'), viteConfigSource(options).replaceAll('\n', '\r\n'))
      return project
    })
    const written = await whenStep('生成ファイルをもう一度同期する', async () => await syncGeneratedFiles(project, options))
    thenStepSync('書き直さずに、空の配列を返す', () => {
      expect(written).toStrictEqual([])
    })
  })

  it('存在しないファイルは作成し、start.mjs には実行権限を付ける', async () => {
    await explains('生成ファイルを本体の内容と同期する `syncGeneratedFiles` のテストです。ファイルが何もない Slidev のプロジェクトを渡した場合に、`vite.config.ts` と `start.mjs` を作成して返すことを確認します。`start.mjs` のモードが `0o755` になることも確認します。')
    const project = givenStepSync('ファイルが何もない Slidev のプロジェクトがある', () => {
      const project = path.join(state.temporaryRoot, 'talk')
      mkdirSync(project, { recursive: true })
      return project
    })
    const written = await whenStep('生成ファイルを同期する', async () => await syncGeneratedFiles(project, options))
    thenStepSync('vite.config.ts と start.mjs を作成して返し、start.mjs のモードが 755 になる', () => {
      expect(written).toStrictEqual(['vite.config.ts', 'start.mjs'])
      expect(statSync(path.join(project, 'start.mjs')).mode & 0o777).toBe(0o755)
    })
  })

  it('実行権限のない start.mjs を書き直す場合も、実行権限を付ける', async () => {
    await explains('生成ファイルを本体の内容と同期する `syncGeneratedFiles` のテストです。実行権限のない古い `start.mjs` がある場合に、最新の内容に書き直し、モードを `0o755` にすることを確認します。')
    const project = givenStepSync('実行権限の無い古い start.mjs を持つ Slidev のプロジェクトがある', () => {
      const project = path.join(state.temporaryRoot, 'talk')
      mkdirSync(project, { recursive: true })
      writeFileSync(path.join(project, 'start.mjs'), 'OLD-START', { mode: 0o644 })
      return project
    })
    await whenStep('生成ファイルを同期する', async () => {
      await syncGeneratedFiles(project, options)
    })
    thenStepSync('start.mjs が最新の内容に書き直され、モードが 755 になる', () => {
      expect(readFileSync(path.join(project, 'start.mjs'), 'utf8')).toBe(START_SCRIPT_SOURCE)
      expect(statSync(path.join(project, 'start.mjs')).mode & 0o777).toBe(0o755)
    })
  })
})

describe('projectDirectoryExists', () => {
  it('ディレクトリが存在しない場合は、exists を false にする', async () => {
    await explains('Slidev のプロジェクトの存在を調べる `projectDirectoryExists` のテストです。存在しないパスを渡した場合に、`exists` と `isDirectory` がどちらも `false` になることを確認します。')
    const absent = givenStepSync('存在しないパスがある', () => path.join(state.temporaryRoot, 'absent'))
    const result = await whenStep('Slidev のプロジェクトの存在を調べる', async () => await projectDirectoryExists(absent))
    thenStepSync('exists と isDirectory がどちらも false になる', () => {
      expect(result.exists).toBe(false)
      expect(result.isDirectory).toBe(false)
    })
  })

  it('ディレクトリが存在する場合は、isDirectory を true にする', async () => {
    await explains('Slidev のプロジェクトの存在を調べる `projectDirectoryExists` のテストです。存在するディレクトリを渡した場合に、`exists` と `isDirectory` がどちらも `true` になることを確認します。')
    const directory = givenStepSync('存在するディレクトリがある', () => {
      const directory = path.join(state.temporaryRoot, 'present')
      mkdirSync(directory)
      return directory
    })
    const result = await whenStep('Slidev のプロジェクトの存在を調べる', async () => await projectDirectoryExists(directory))
    thenStepSync('exists と isDirectory がどちらも true になる', () => {
      expect(result.exists).toBe(true)
      expect(result.isDirectory).toBe(true)
    })
  })

  it('パスが存在してもファイルの場合は、isDirectory を false にする', async () => {
    await explains('Slidev のプロジェクトの存在を調べる `projectDirectoryExists` のテストです。存在するファイルを渡した場合に、`exists` が `true`、`isDirectory` が `false` になることを確認します。')
    const file = givenStepSync('存在するファイルがある', () => {
      const file = path.join(state.temporaryRoot, 'somefile')
      writeFileSync(file, '')
      return file
    })
    const result = await whenStep('Slidev のプロジェクトの存在を調べる', async () => await projectDirectoryExists(file))
    thenStepSync('exists が true で、isDirectory が false になる', () => {
      expect(result.exists).toBe(true)
      expect(result.isDirectory).toBe(false)
    })
  })
})

describe('hasSlidesMd', () => {
  it('slides.md が存在しなければ、false を返す', async () => {
    await explains('slides.md の存在を調べる `hasSlidesMd` のテストです。`slides.md` がないディレクトリを渡した場合に、`false` を返すことを確認します。')
    const directory = givenStepSync('slides.md の無いディレクトリがある', () => {
      const directory = path.join(state.temporaryRoot, 'd')
      mkdirSync(directory)
      return directory
    })
    const isExists = await whenStep('slides.md の有無を調べる', async () => await hasSlidesMd(directory))
    thenStepSync('false を返す', () => {
      expect(isExists).toBe(false)
    })
  })

  it('slides.md が存在すれば、true を返す', async () => {
    await explains('slides.md の存在を調べる `hasSlidesMd` のテストです。`slides.md` があるディレクトリを渡した場合に、`true` を返すことを確認します。')
    const directory = givenStepSync('slides.md のあるディレクトリがある', () => {
      const directory = path.join(state.temporaryRoot, 'd2')
      mkdirSync(directory)
      writeFileSync(path.join(directory, 'slides.md'), '')
      return directory
    })
    const isExists = await whenStep('slides.md の有無を調べる', async () => await hasSlidesMd(directory))
    thenStepSync('true を返す', () => {
      expect(isExists).toBe(true)
    })
  })
})
