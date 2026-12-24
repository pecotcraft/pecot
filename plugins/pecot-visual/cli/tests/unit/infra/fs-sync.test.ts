// infra/slidev-project/fs.ts の sync helper を一時 dir で単独検証する。
// 対象は `removeTemplateEntries`・`writeGeneratedFiles`・`projectDirectoryExists`・`hasSlidesMd`。

/* eslint-disable security/detect-non-literal-fs-filename */
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { compareStrings } from '../../../src/domain/_shared/compare-strings.js'

import {
  hasSlidesMd,
  removeTemplateEntries,
  projectDirectoryExists,
  syncGeneratedFiles,
  writeGeneratedFiles,
} from '../../../src/infra/slidev-project/fs.js'
import { START_SCRIPT_SOURCE, viteConfigSource } from '../../../src/domain/slidev-project/generated-files.js'
import { explains } from '../../_helpers/explains.js'
import { givenStep, givenStepSync, thenStepSync, whenStep } from '../../_helpers/step.js'

const state = { temporaryRoot: '' }

beforeEach(() => {
  state.temporaryRoot = mkdtempSync(path.join(tmpdir(), 'pecotv-fs-sync-'))
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(state.temporaryRoot, { recursive: true, force: true })
})

// 移行で消す名前。実装の一覧とは別に、期待結果としてここに書く。
const ROOT_DIRECTORIES = ['components', 'composables', 'layouts', 'setup', 'styles', 'utils', 'scripts', 'patches', 'html-base', '.vite']
const ROOT_FILES = [
  'global-bottom.vue', 'eslint.config.js', 'deck-lint.config.js', '.npmrc',
  '.prettierrc.json', '.prettierignore', 'package-lock.json', 'pnpm-lock.yaml',
]
const NESTED = ['pages/_references', 'public/assets']

function seedTemplateCopy(project: string): void {
  for (const name of ROOT_DIRECTORIES) {
    mkdirSync(path.join(project, name, 'inner'), { recursive: true })
    writeFileSync(path.join(project, name, 'inner', 'file.txt'), 'x')
  }
  for (const name of ROOT_FILES) writeFileSync(path.join(project, name), 'x')
  for (const name of NESTED) {
    mkdirSync(path.join(project, name), { recursive: true })
    writeFileSync(path.join(project, name, 'file.txt'), 'x')
  }
}

function seedWork(project: string): void {
  writeFileSync(path.join(project, 'slides.md'), 'SLIDES')
  writeFileSync(path.join(project, 'package.json'), 'PACKAGE')
  writeFileSync(path.join(project, '.gitignore'), 'node_modules\n')
  writeFileSync(path.join(project, 'pages', 'cover.md'), 'COVER')
  mkdirSync(path.join(project, 'pages', '_custom'), { recursive: true })
  writeFileSync(path.join(project, 'pages', '_custom', 'mine.md'), 'MINE')
  mkdirSync(path.join(project, 'public', 'slides', 'images'), { recursive: true })
  writeFileSync(path.join(project, 'public', 'slides', 'images', 'a.png'), 'PNG')
  mkdirSync(path.join(project, 'pptx', 'cache'), { recursive: true })
  writeFileSync(path.join(project, 'pptx', 'cache', 'manifest.json'), '{}')
  mkdirSync(path.join(project, 'node_modules', 'vue'), { recursive: true })
}

describe('removeTemplateEntries', () => {
  it('テンプレート由来のファイルとディレクトリをすべて削除し、削除した名前を返す', async () => {
    await explains('Slidev のプロジェクトからテンプレート由来のファイルを消す `removeTemplateEntries` のテストです。移行で消す対象の名前をすべて置いた Slidev のプロジェクトを渡した場合に、それらがすべて存在しなくなり、削除した名前の一覧を返すことを確認します。')
    const project = givenStepSync('テンプレート由来の名前をすべて置いた Slidev のプロジェクトと、作品・生成物がある', () => {
      const project = path.join(state.temporaryRoot, 'talk')
      mkdirSync(path.join(project, 'pages'), { recursive: true })
      seedTemplateCopy(project)
      seedWork(project)
      return project
    })
    const removed = await whenStep('テンプレート由来の名前を削除する', async () => await removeTemplateEntries(project))
    thenStepSync('削除した名前の一覧を返し、それらの名前が残っていない', () => {
      expect([...removed].toSorted(compareStrings)).toStrictEqual([...ROOT_DIRECTORIES, ...ROOT_FILES, ...NESTED].toSorted(compareStrings))
      for (const name of [...ROOT_DIRECTORIES, ...ROOT_FILES, ...NESTED]) {
        expect(existsSync(path.join(project, name)), `${name} が残っている`).toBe(false)
      }
    })
  })

  it('作品・生成物・.gitignore・node_modules・親ディレクトリは、削除せずに残す', async () => {
    await explains('Slidev のプロジェクトからテンプレート由来のファイルを消す `removeTemplateEntries` のテストです。`slides.md`・`package.json`・`.gitignore`・`pages/` と `public/` の中の作品・`node_modules` を置いた場合に、どれも内容を変えずに残ることを確認します。')
    const project = givenStepSync('テンプレート由来の名前をすべて置いた Slidev のプロジェクトと、作品・生成物がある', () => {
      const project = path.join(state.temporaryRoot, 'talk')
      mkdirSync(path.join(project, 'pages'), { recursive: true })
      seedTemplateCopy(project)
      seedWork(project)
      return project
    })
    await whenStep('テンプレート由来の名前を削除する', async () => {
      await removeTemplateEntries(project)
    })
    thenStepSync('作品と生成物が、内容を変えずに残る', () => {
      expect(readFileSync(path.join(project, 'slides.md'), 'utf8')).toBe('SLIDES')
      expect(readFileSync(path.join(project, 'package.json'), 'utf8')).toBe('PACKAGE')
      expect(readFileSync(path.join(project, '.gitignore'), 'utf8')).toBe('node_modules\n')
      expect(readFileSync(path.join(project, 'pages', 'cover.md'), 'utf8')).toBe('COVER')
      expect(readFileSync(path.join(project, 'pages', '_custom', 'mine.md'), 'utf8')).toBe('MINE')
      expect(readFileSync(path.join(project, 'public', 'slides', 'images', 'a.png'), 'utf8')).toBe('PNG')
      expect(readFileSync(path.join(project, 'pptx', 'cache', 'manifest.json'), 'utf8')).toBe('{}')
      expect(statSync(path.join(project, 'node_modules', 'vue')).isDirectory()).toBe(true)
    })
  })

  it('存在しない名前は飛ばして、一覧に含めない', async () => {
    await explains('Slidev のプロジェクトからテンプレート由来のファイルを消す `removeTemplateEntries` のテストです。`layouts` と `.npmrc` だけがある場合に、その 2 つだけを削除した名前として返すことを確認します。')
    const project = givenStepSync('layouts と .npmrc だけがある Slidev のプロジェクトがある', () => {
      const project = path.join(state.temporaryRoot, 'talk')
      mkdirSync(path.join(project, 'pages'), { recursive: true })
      mkdirSync(path.join(project, 'layouts'))
      writeFileSync(path.join(project, '.npmrc'), 'x')
      return project
    })
    const removed = await whenStep('テンプレート由来の名前を削除する', async () => await removeTemplateEntries(project))
    thenStepSync('存在する layouts と .npmrc だけを返す', () => {
      expect(removed).toStrictEqual(['layouts', '.npmrc'])
    })
  })

  it('すでに削除した後の 2 回目の実行では、何も削除しない', async () => {
    await explains('Slidev のプロジェクトからテンプレート由来のファイルを消す `removeTemplateEntries` のテストです。`layouts` と `.npmrc` を 1 回削除した後でもう一度実行した場合に、何も削除せず空の配列を返すことを確認します。')
    const project = await givenStep('layouts と .npmrc だけがある Slidev のプロジェクトから、テンプレート由来の名前を 1 回削除してある', async () => {
      const project = path.join(state.temporaryRoot, 'talk')
      mkdirSync(path.join(project, 'pages'), { recursive: true })
      mkdirSync(path.join(project, 'layouts'))
      writeFileSync(path.join(project, '.npmrc'), 'x')
      await removeTemplateEntries(project)
      return project
    })
    const removed = await whenStep('テンプレート由来の名前をもう一度削除する', async () => await removeTemplateEntries(project))
    thenStepSync('空の配列を返す', () => {
      expect(removed).toStrictEqual([])
    })
  })

  it('親の pages や public が存在しなくても、エラーにならない', async () => {
    await explains('Slidev のプロジェクトからテンプレート由来のファイルを消す `removeTemplateEntries` のテストです。`pages` と `public` が存在しない Slidev のプロジェクトを渡した場合に、例外が発生せず、空の配列を返すことを確認します。')
    const project = givenStepSync('pages と public を持たない Slidev のプロジェクトがある', () => {
      const project = path.join(state.temporaryRoot, 'talk')
      mkdirSync(project, { recursive: true })
      return project
    })
    const removed = await whenStep('テンプレート由来の名前を削除する', async () => await removeTemplateEntries(project))
    thenStepSync('例外が発生せず、空の配列を返す', () => {
      expect(removed).toStrictEqual([])
    })
  })

  it('入れ子の名前の親がシンボリックリンクなら、リンク先の中は削除しない', async () => {
    await explains('Slidev のプロジェクトからテンプレート由来のファイルを消す `removeTemplateEntries` のテストです。`pages` が外部のディレクトリへのシンボリックリンクで、その先に `_references` がある場合に、何も削除せず、リンク先のファイルが残ることを確認します。')
    const { project, outside } = givenStepSync('pages が外のディレクトリへのリンクで、その先に _references を持つ Slidev のプロジェクトがある', () => {
      const project = path.join(state.temporaryRoot, 'talk')
      const outside = path.join(state.temporaryRoot, 'outside')
      mkdirSync(path.join(outside, '_references'), { recursive: true })
      writeFileSync(path.join(outside, '_references', 'keep.yaml'), 'KEEP')
      mkdirSync(project, { recursive: true })
      symlinkSync(outside, path.join(project, 'pages'), 'dir')
      return { project, outside }
    })
    const removed = await whenStep('テンプレート由来の名前を削除する', async () => await removeTemplateEntries(project))
    thenStepSync('何も削除されず、リンク先のファイルが残る', () => {
      expect(removed).toStrictEqual([])
      expect(readFileSync(path.join(outside, '_references', 'keep.yaml'), 'utf8')).toBe('KEEP')
    })
  })

  it('名前そのものがシンボリックリンクなら、リンクだけを削除し、リンク先は削除しない', async () => {
    await explains('Slidev のプロジェクトからテンプレート由来のファイルを消す `removeTemplateEntries` のテストです。`layouts` が外部のディレクトリへのシンボリックリンクの場合に、リンクだけを削除して `layouts` を返し、リンク先のファイルが残ることを確認します。')
    const { project, outside } = givenStepSync('layouts が外のディレクトリへのリンクの Slidev のプロジェクトがある', () => {
      const project = path.join(state.temporaryRoot, 'talk')
      const outside = path.join(state.temporaryRoot, 'outside-layouts')
      mkdirSync(outside, { recursive: true })
      writeFileSync(path.join(outside, 'keep.vue'), 'KEEP')
      mkdirSync(project, { recursive: true })
      symlinkSync(outside, path.join(project, 'layouts'), 'dir')
      return { project, outside }
    })
    const removed = await whenStep('テンプレート由来の名前を削除する', async () => await removeTemplateEntries(project))
    thenStepSync('リンクだけを削除して layouts を返し、リンク先のファイルが残る', () => {
      expect(removed).toStrictEqual(['layouts'])
      expect(() => lstatSync(path.join(project, 'layouts'))).toThrow()
      expect(readFileSync(path.join(outside, 'keep.vue'), 'utf8')).toBe('KEEP')
    })
  })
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
