/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時ディレクトリ配下のみ */
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { ConfigError, parseProjectConfig, serializeProjectConfig } from '../../domain/config.js'
import type { ProjectConfig } from '../../domain/config.js'
import type { JsonValue } from '../../domain/python-format.js'
import { setEnvironment, useIsolatedEnvironment } from '../../../tests/_helpers/environment.js'
import { makeTemporaryDirectory } from '../../../tests/_helpers/temporary.js'
import {
  configDirectory,
  configSourcePath,
  findConfigFor,
  findConfigsForRepository,
  getActiveConfigPath,
  listAllConfigs,
  listProjectConfigEntries,
  loadActiveConfig,
  loadConfig,
  loadNamedConfig,
  projectsDirectory,
  registrationHint,
  renameConfig,
  saveConfig,
  setActiveConfig,
} from '../config-store.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, outcomeOf, replay, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

testFeature('WORKFLOW_CORE-LIBRARY-LOAD_CONFIG')

useIsolatedEnvironment()

function sampleData(): Record<string, JsonValue> {
  return {
    host: 'ghes.example.com',
    owner: 'test-owner',
    workflow_suffix: 'test',
    project: {
      number: 1,
      id: 'PVT_test123',
      fields: { workflow: { id: 'FIELD_workflow', options: { active: 'opt_active' } } },
    },
    repositories: [
      { owner: 'test-owner', name: 'test-repo', develop_branch: 'develop', release_branch: 'main' },
      { owner: 'test-owner', name: 'another-repo' },
    ],
  }
}

function sampleConfig(): ProjectConfig {
  return parseProjectConfig(sampleData())
}

/**
一時のプロジェクトルートを作り、CLAUDE_PROJECT_DIR に向ける
*/
function useProject(): { readonly root: string, readonly projects: string } {
  const root = makeTemporaryDirectory()
  setEnvironment({ CLAUDE_PROJECT_DIR: root })
  const projects = path.join(root, '.pecot', 'config', 'projects')
  mkdirSync(projects, { recursive: true })
  return { root, projects }
}

describe('ディレクトリ', () => {
  it('設定ディレクトリは .pecot/config、プロジェクト設定ディレクトリはその下の projects を返す', async () => {
    await explains('プロジェクトの設定の置き場所（`configDirectory`・`projectsDirectory`）のテストです。`CLAUDE_PROJECT_DIR` を指定した場合に、`.pecot/config` とその下の `projects` のパスを返すことを確認します。')
    const { root } = givenStepSync('プロジェクトの設定ディレクトリがある', () => useProject())
    const directories = whenStepSync('置き場所を求める', () => ({ config: configDirectory(), projects: projectsDirectory() }))
    thenStepSync('.pecot/config と、その下の projects のパスを返す', () => {
      expect(directories.config).toBe(path.join(root, '.pecot', 'config'))
      expect(directories.projects).toBe(path.join(root, '.pecot', 'config', 'projects'))
    })
  })
})

describe('loadConfig', () => {
  it('有効な設定ファイルを読み込むと、設定の内容を返す', async () => {
    await explains('設定ファイルを読み込む `loadConfig` のテストです。有効な JSON の場合に、`host` や `owner` などの値を持つ設定を返すことを確認します。')
    const { projects } = givenStepSync('プロジェクトの設定ディレクトリがある', () => useProject())
    const file = path.join(projects, 'test.json')
    givenStepSync('設定ファイルがある', () => {
      writeFileSync(file, JSON.stringify(sampleData()))
    })
    const config = whenStepSync('設定を読み込む', () => loadConfig(file))
    thenStepSync('host と owner が設定ファイルの値になっている設定を返す', () => {
      expect(config.host).toBe('ghes.example.com')
      expect(config.owner).toBe('test-owner')
    })
  })

  it('存在しないファイルを読み込むと、ConfigError を発生させる', async () => {
    await explains('`loadConfig` のテストです。存在しないファイルを指定した場合に、`config file not found` を含む `ConfigError` が発生することを確認します。')
    const { projects } = givenStepSync('プロジェクトの設定ディレクトリがある', () => useProject())
    const outcome = whenStepSync('存在しないファイルを読み込む', () => outcomeOf(() => loadConfig(path.join(projects, 'nonexistent.json'))))
    thenStepSync('config file not found を含む ConfigError を発生させる', () => {
      expect(() => replay(outcome)).toThrow(ConfigError)
      expect(() => replay(outcome)).toThrow('config file not found')
    })
  })

  it('JSON として不正なファイルを読み込むと、invalid config file の ConfigError を発生させる', async () => {
    await explains('`loadConfig` のテストです。JSON として解釈できないファイルの場合に、`invalid config file` とファイルのパスを含む `ConfigError` が発生することを確認します。')
    const { projects } = givenStepSync('プロジェクトの設定ディレクトリがある', () => useProject())
    const file = path.join(projects, 'invalid.json')
    givenStepSync('不正な JSON の設定ファイルがある', () => {
      writeFileSync(file, 'not valid json')
    })
    const outcome = whenStepSync('設定ファイルを読み込む', () => outcomeOf(() => loadConfig(file)))
    thenStepSync('invalid config file とパスを含む ConfigError を発生させる', () => {
      expect(() => replay(outcome)).toThrow(ConfigError)
      expect(() => replay(outcome)).toThrow(`invalid config file: ${file}: `)
    })
  })

  it('必須の項目が不足している設定ファイルを読み込むと、不足している項目を含む ConfigError を発生させる', async () => {
    await explains('`loadConfig` のテストです。必須の項目が存在しない設定ファイルの場合に、`host` や `owner` などの項目ごとのエラーを `;` でつないだ `ConfigError` が発生することを確認します。')
    const { projects } = givenStepSync('プロジェクトの設定ディレクトリがある', () => useProject())
    const file = path.join(projects, 'bad.json')
    givenStepSync('必須の項目を欠く設定ファイルを置いてある', () => {
      writeFileSync(file, '{}')
    })
    const outcome = whenStepSync('設定ファイルを読み込む', () => outcomeOf(() => loadConfig(file)))
    thenStepSync('不足している項目を含む ConfigError を発生させる', () => {
      expect(() => replay(outcome)).toThrow(ConfigError)
      expect(() => replay(outcome)).toThrow(`invalid config file: ${file}: host: Field required; owner: Field required;`)
    })
  })
})

describe('saveConfig', () => {
  it('設定を保存すると、シリアライズした内容のファイルを作成する', async () => {
    await explains('設定を保存する `saveConfig` のテストです。保存したファイルの内容が、`serializeProjectConfig` の出力と一致することを確認します。')
    const { projects } = givenStepSync('プロジェクトの設定ディレクトリがある', () => useProject())
    const file = path.join(projects, 'output.json')
    whenStepSync('設定を保存する', () => {
      saveConfig(sampleConfig(), file)
    })
    const saved = whenStepSync('保存したファイルを読む', () => readFileSync(file, 'utf8'))
    thenStepSync('シリアライズした内容と一致する', () => {
      expect(saved).toBe(serializeProjectConfig(sampleConfig()))
    })
  })

  it('保存先の親ディレクトリが存在しない場合は、作成してから保存する', async () => {
    await explains('`saveConfig` のテストです。親ディレクトリが存在しないパスを指定した場合に、ディレクトリを作成してファイルが保存されることを確認します。')
    const { root } = givenStepSync('プロジェクトの設定ディレクトリがある', () => useProject())
    const file = path.join(root, 'subdir', 'output.json')
    whenStepSync('親ディレクトリの無い場所へ設定を保存する', () => {
      saveConfig(sampleConfig(), file)
    })
    const isExists = whenStepSync('ファイルの有無を調べる', () => existsSync(file))
    thenStepSync('ファイルが作られる', () => {
      expect(isExists).toBe(true)
    })
  })

  it('release_branch を含む設定を保存すると、読み込み直しても値が保持される', async () => {
    await explains('`saveConfig` と `loadConfig` のテストです。保存した設定を読み込み直した場合に、リポジトリの `release_branch` の値が `main` のまま保持されることを確認します。')
    const { projects } = givenStepSync('プロジェクトの設定ディレクトリがある', () => useProject())
    const file = path.join(projects, 'output.json')
    whenStepSync('設定を保存する', () => {
      saveConfig(sampleConfig(), file)
    })
    const loaded = whenStepSync('保存した設定を読み込み直す', () => loadConfig(file))
    thenStepSync('release_branch の値 main を保持している', () => {
      expect(loaded.repositories[0]?.release_branch).toBe('main')
    })
  })

  it('値を持たない項目は、保存したファイルに含めない', async () => {
    await explains('`saveConfig` のテストです。値を設定していない `status` や `aggregation_repo` が、保存したファイルに含まれないことを確認します。')
    const { projects } = givenStepSync('プロジェクトの設定ディレクトリがある', () => useProject())
    const file = path.join(projects, 'output.json')
    whenStepSync('設定を保存する', () => {
      saveConfig(sampleConfig(), file)
    })
    const text = whenStepSync('保存したファイルを読む', () => readFileSync(file, 'utf8'))
    thenStepSync('値の無い項目を含まない', () => {
      expect(text).not.toContain('status')
      expect(text).not.toContain('aggregation_repo')
    })
  })
})

describe('アクティブ設定', () => {
  it('.active が存在しない場合は、アクティブな設定のパスを返さない', async () => {
    await explains('アクティブな設定のパスを取得する `getActiveConfigPath` のテストです。`.active` ファイルが存在しない場合に、`undefined` を返すことを確認します。')
    givenStepSync('プロジェクトの設定ディレクトリがある', () => {
      useProject()
    })
    const active = whenStepSync('アクティブな設定のパスを求める', () => getActiveConfigPath())
    thenStepSync('パスを返さない', () => {
      expect(active).toBeUndefined()
    })
  })

  it('.active に絶対パスが書かれている場合は、そのパスを返す', async () => {
    await explains('`getActiveConfigPath` のテストです。`.active` に設定ファイルの絶対パスが書かれている場合に、そのパスを返すことを確認します。')
    const { projects } = givenStepSync('プロジェクトの設定ディレクトリがある', () => useProject())
    const file = path.join(projects, 'config.json')
    givenStepSync('設定ファイルと、それを指す .active がある', () => {
      writeFileSync(file, JSON.stringify(sampleData()))
      writeFileSync(path.join(projects, '.active'), file)
    })
    const active = whenStepSync('アクティブな設定のパスを求める', () => getActiveConfigPath())
    thenStepSync('設定ファイルの絶対パスを返す', () => {
      expect(active).toBe(file)
    })
  })

  it('.active に相対パスが書かれている場合は、.active のあるディレクトリを基準に解決する', async () => {
    await explains('`getActiveConfigPath` のテストです。`.active` に相対パスが書かれている場合に、`.active` のあるディレクトリを基準に解決した絶対パスを返すことを確認します。')
    const { projects } = givenStepSync('プロジェクトの設定ディレクトリがある', () => useProject())
    const file = path.join(projects, 'config.json')
    givenStepSync('設定ファイルと、それを相対パスで指す .active がある', () => {
      writeFileSync(file, JSON.stringify(sampleData()))
      writeFileSync(path.join(projects, '.active'), 'config.json\n')
    })
    const active = whenStepSync('アクティブな設定のパスを求める', () => getActiveConfigPath())
    thenStepSync('設定ファイルの絶対パスを返す', () => {
      expect(active).toBe(file)
    })
  })

  it('.active が空の場合は、アクティブな設定のパスを返さない', async () => {
    await explains('`getActiveConfigPath` のテストです。`.active` が空白と改行だけの場合に、`undefined` を返すことを確認します。')
    const { projects } = givenStepSync('プロジェクトの設定ディレクトリがある', () => useProject())
    givenStepSync('空白と改行だけの .active がある', () => {
      writeFileSync(path.join(projects, '.active'), ' \n')
    })
    const active = whenStepSync('アクティブな設定のパスを求める', () => getActiveConfigPath())
    thenStepSync('パスを返さない', () => {
      expect(active).toBeUndefined()
    })
  })

  it('.active の指す先が存在しない場合は、アクティブな設定のパスを返さない', async () => {
    await explains('`getActiveConfigPath` のテストです。`.active` が存在しないファイルを指している場合に、`undefined` を返すことを確認します。')
    const { projects } = givenStepSync('プロジェクトの設定ディレクトリがある', () => useProject())
    givenStepSync('存在しないファイルを指す .active がある', () => {
      writeFileSync(path.join(projects, '.active'), '/nonexistent/path.json')
    })
    const active = whenStepSync('アクティブな設定のパスを求める', () => getActiveConfigPath())
    thenStepSync('パスを返さない', () => {
      expect(active).toBeUndefined()
    })
  })

  it('アクティブな設定が存在する場合は、その設定を読み込んで返す', async () => {
    await explains('アクティブな設定を読み込む `loadActiveConfig` のテストです。`.active` が有効な設定ファイルを指している場合に、その設定の `host` を持つ設定を返すことを確認します。')
    const { projects } = givenStepSync('プロジェクトの設定ディレクトリがある', () => useProject())
    const file = path.join(projects, 'config.json')
    givenStepSync('設定ファイルと、それを指す .active がある', () => {
      writeFileSync(file, JSON.stringify(sampleData()))
      writeFileSync(path.join(projects, '.active'), file)
    })
    const config = whenStepSync('アクティブな設定を読み込む', () => loadActiveConfig())
    thenStepSync('設定の host を持つ設定を返す', () => {
      expect(config?.host).toBe('ghes.example.com')
    })
  })

  it('アクティブな設定が存在しない場合は、undefined を返す', async () => {
    await explains('`loadActiveConfig` のテストです。`.active` が存在しない場合に、`undefined` を返すことを確認します。')
    givenStepSync('プロジェクトの設定ディレクトリがある', () => {
      useProject()
    })
    const config = whenStepSync('アクティブな設定を読み込む', () => loadActiveConfig())
    thenStepSync('undefined を返す', () => {
      expect(config).toBeUndefined()
    })
  })

  it('アクティブな設定を指定すると、.active に相対パスを書き込む', async () => {
    await explains('アクティブな設定を指定する `setActiveConfig` のテストです。設定ファイルのパスを指定した場合に、`.active` に相対パス（`config.json`）が書き込まれ、`getActiveConfigPath` が同じファイルを返すことを確認します。')
    const { projects } = givenStepSync('プロジェクトの設定ディレクトリがある', () => useProject())
    const file = path.join(projects, 'config.json')
    givenStepSync('設定ファイルがある', () => {
      writeFileSync(file, JSON.stringify(sampleData()))
    })
    whenStepSync('アクティブな設定を指定する', () => {
      setActiveConfig(file)
    })
    const written = whenStepSync('.active の内容とアクティブな設定のパスを読む', () => ({ content: readFileSync(path.join(projects, '.active'), 'utf8'), active: getActiveConfigPath() }))
    thenStepSync('.active に相対パスが書かれ、同じファイルを指す', () => {
      expect(written.content).toBe('config.json\n')
      expect(written.active).toBe(file)
    })
  })

  it('projects ディレクトリが存在しない場合は、作成してから .active を書き込む', async () => {
    await explains('`setActiveConfig` のテストです。`projects` ディレクトリが存在しない場合に、ディレクトリを作成し、`.active` に外部ファイルへの相対パスが書き込まれることを確認します。')
    const root = makeTemporaryDirectory()
    const file = path.join(root, 'elsewhere.json')
    givenStepSync('projects ディレクトリの無いプロジェクトルートと、その外の設定ファイルがある', () => {
      setEnvironment({ CLAUDE_PROJECT_DIR: root })
      writeFileSync(file, '{}')
    })
    whenStepSync('アクティブな設定を指定する', () => {
      setActiveConfig(file)
    })
    const content = whenStepSync('.active の内容を読む', () => readFileSync(path.join(root, '.pecot', 'config', 'projects', '.active'), 'utf8'))
    thenStepSync('外部ファイルへの相対パスが書かれている', () => {
      expect(content).toBe('../../../elsewhere.json\n')
    })
  })

  it('存在しないファイルをアクティブな設定に指定すると、ConfigError を発生させる', async () => {
    await explains('`setActiveConfig` のテストです。存在しないファイルを指定した場合に、`config file not found` を含む `ConfigError` が発生することを確認します。')
    const { projects } = givenStepSync('プロジェクトの設定ディレクトリがある', () => useProject())
    const outcome = whenStepSync('存在しないファイルをアクティブな設定に指定する', () => outcomeOf(() => {
      setActiveConfig(path.join(projects, 'nonexistent.json'))
    }))
    thenStepSync('config file not found を含む ConfigError を発生させる', () => {
      expect(() => {
        replay(outcome)
      }).toThrow(ConfigError)
      expect(() => {
        replay(outcome)
      }).toThrow('config file not found')
    })
  })
})

/**
projects/ に名前の設定を書く。repositories と aggregation_repo を差し替えられる
*/
function writeProject(projects: string, name: string, repositories: readonly string[], aggregation?: string): string {
  const file = path.join(projects, `${name}.json`)
  const data = {
    ...sampleData(),
    repositories: repositories.map(full => ({ owner: full.split('/', 2)[0] ?? '', name: full.split('/', 2)[1] ?? '' })),
    ...aggregation !== undefined && { aggregation_repo: aggregation },
  }
  writeFileSync(file, JSON.stringify(data))
  return file
}

const TARGET = { owner: 'acme', repository: 'app' }

describe('listProjectConfigEntries', () => {
  it('設定ファイルの名前とボードの情報を名前順に返す', async () => {
    await explains('プロジェクト設定の一覧を返す `listProjectConfigEntries` のテストです。複数の設定ファイルが存在する場合に、ファイル名の順に `fileName` や `host` などを返すことを確認します。')
    const { projects } = givenStepSync('プロジェクトの設定ディレクトリがある', () => useProject())
    givenStepSync('設定ファイルが 2 つある', () => {
      writeProject(projects, 'b', ['acme/app'])
      writeProject(projects, 'a', ['acme/app'])
    })
    const entries = whenStepSync('設定の一覧を求める', () => listProjectConfigEntries())
    thenStepSync('名前の順に一覧を返す', () => {
      expect(entries).toEqual([
        { fileName: 'a.json', host: 'ghes.example.com', owner: 'test-owner', number: 1 },
        { fileName: 'b.json', host: 'ghes.example.com', owner: 'test-owner', number: 1 },
      ])
    })
  })

  it('読み込めない設定ファイルがあると、そのファイルの名前を添えて止める', async () => {
    await explains('`listProjectConfigEntries` のテストです。必須の項目を持たない設定ファイルがある場合に、一覧から除外せず、ファイル名を含む `ConfigError` で止まることを確認します。')
    const { projects } = givenStepSync('プロジェクトの設定ディレクトリがある', () => useProject())
    givenStepSync('正しい設定ファイルと、必須の項目を持たない設定ファイルがある', () => {
      writeProject(projects, 'a', ['acme/app'])
      writeFileSync(path.join(projects, 'broken.json'), '{}')
    })
    const outcome = whenStepSync('設定の一覧を求める', () => outcomeOf(() => listProjectConfigEntries()))
    thenStepSync('ファイルの名前を含む ConfigError で止まる', () => {
      expect(() => replay(outcome)).toThrow(ConfigError)
      expect(() => replay(outcome)).toThrow('broken.json')
    })
  })
})

describe('renameConfig', () => {
  it('設定ファイルの名前を、内容を変えずに変更する', async () => {
    await explains('設定ファイルの名前を変更する `renameConfig` のテストです。変更の前の名前のファイルが存在しなくなり、変更の後の名前のファイルが同じ内容を持つことを確認します。')
    const { projects } = givenStepSync('プロジェクトの設定ディレクトリがある', () => useProject())
    const from = givenStepSync('設定ファイルがある', () => writeProject(projects, 'board', ['acme/app']))
    const text = givenStepSync('設定ファイルの内容を控えている', () => readFileSync(from, 'utf8'))
    const to = path.join(projects, 'renamed.json')
    whenStepSync('設定ファイルの名前を変更する', () => {
      renameConfig(from, to)
    })
    thenStepSync('新しい名前のファイルだけがあり、内容は同じになっている', () => {
      expect(existsSync(from)).toBe(false)
      expect(readFileSync(to, 'utf8')).toBe(text)
    })
  })
})

describe('loadNamedConfig', () => {
  it('名前で設定を読み込み、.json は省略でき、存在しない名前は undefined を返す', async () => {
    await explains('名前を指定して設定を読み込む `loadNamedConfig` のテストです。`board` と `board.json` のどちらでも同じ設定を返し、存在しない名前の場合に `undefined` を返すことを確認します。')
    const { projects } = givenStepSync('プロジェクトの設定ディレクトリがある', () => useProject())
    givenStepSync('設定ファイルがある', () => {
      writeProject(projects, 'board', ['acme/app'])
    })
    const loaded = whenStepSync('名前で設定を読み込む', () => ({ plain: loadNamedConfig('board'), withExtension: loadNamedConfig('board.json'), missing: loadNamedConfig('missing') }))
    thenStepSync('どちらの名前でも同じ設定を返し、存在しない名前では undefined を返す', () => {
      expect(loaded.plain?.name).toBe('board')
      expect(loaded.withExtension?.name).toBe('board')
      expect(loaded.missing).toBeUndefined()
    })
  })
})

describe('findConfigsForRepository', () => {
  it('対象のリポジトリを含む設定だけを、名前順に返す', async () => {
    await explains('リポジトリを含む設定を探す `findConfigsForRepository` のテストです。対象のリポジトリを含む設定だけが、名前の順に返されることを確認します。')
    const { projects } = givenStepSync('プロジェクトの設定ディレクトリがある', () => useProject())
    givenStepSync('設定ファイルが 3 つある', () => {
      writeProject(projects, 'b', ['acme/app'])
      writeProject(projects, 'a', ['acme/app', 'acme/lib'])
      writeProject(projects, 'c', ['acme/lib'])
    })
    const found = whenStepSync('リポジトリを含む設定を探す', () => findConfigsForRepository(TARGET))
    thenStepSync('対象のリポジトリに対応する設定の名前を返す', () => {
      expect(found.map(entry => entry.name)).toEqual(['a', 'b'])
    })
  })

  it('repositories に存在しなくても、aggregation_repo が一致する場合は含める', async () => {
    await explains('`findConfigsForRepository` のテストです。`repositories` に存在せず `aggregation_repo` だけが対象と一致する設定も、結果に含まれることを確認します。')
    const { projects } = givenStepSync('プロジェクトの設定ディレクトリがある', () => useProject())
    givenStepSync('aggregation_repo だけが対象と一致する設定がある', () => {
      writeProject(projects, 'board', ['acme/lib'], 'acme/app')
    })
    const found = whenStepSync('リポジトリを含む設定を探す', () => findConfigsForRepository(TARGET))
    thenStepSync('対象のリポジトリに対応する設定の名前を返す', () => {
      expect(found.map(entry => entry.name)).toEqual(['board'])
    })
  })

  it('repositories と aggregation_repo の名前の大文字と小文字が対象と異なる場合も含める', async () => {
    await explains('`findConfigsForRepository` のテストです。GitHub はリポジトリの名前の大文字と小文字を区別しないため、大文字と小文字だけが異なる `repositories` と `aggregation_repo` の設定も、結果に含まれることを確認します。')
    const { projects } = givenStepSync('プロジェクトの設定ディレクトリがある', () => useProject())
    givenStepSync('repositories と aggregation_repo に、大文字を含む名前を記載した設定がある', () => {
      writeProject(projects, 'a', ['Acme/App'])
      writeProject(projects, 'b', ['acme/lib'], 'ACME/app')
    })
    const found = whenStepSync('リポジトリを含む設定を探す', () => findConfigsForRepository(TARGET))
    thenStepSync('2 つの設定の名前を返す', () => {
      expect(found.map(entry => entry.name)).toEqual(['a', 'b'])
    })
  })

  it('.active が projects/ の外の設定を指す場合は、候補に含め、名前をパスにする', async () => {
    await explains('`findConfigsForRepository` のテストです。`.active` が `projects` ディレクトリの外の設定を指している場合に、その設定が候補に含まれ、名前が実パスになることを確認します。')
    const { root, projects } = givenStepSync('プロジェクトの設定ディレクトリがある', () => useProject())
    const outside = givenStepSync('projects の外に設定ファイルがあり、.active がそれを指している', () => {
      const file = writeProject(root, 'outside', ['acme/app'])
      writeFileSync(path.join(projects, '.active'), file)
      return file
    })
    const [found] = whenStepSync('リポジトリを含む設定を探す', () => findConfigsForRepository(TARGET))
    thenStepSync('実パスをパスと名前に持つ設定を返す', () => {
      expect(found?.path).toBe(realpathSync(outside))
      expect(found?.name).toBe(realpathSync(outside))
    })
  })

  it('不正な形式の設定を含む場合は、対象と無関係でも、パスを含む ConfigError を発生させる', async () => {
    await explains('`findConfigsForRepository` のテストです。不正な形式の設定ファイルが存在する場合に、そのパスを含む `ConfigError` を発生させることを確認します。')
    const { projects } = givenStepSync('プロジェクトの設定ディレクトリがある', () => useProject())
    givenStepSync('正しい設定と不正な設定がある', () => {
      writeProject(projects, 'good', ['acme/app'])
      writeFileSync(path.join(projects, 'broken.json'), '{}')
    })
    const outcome = whenStepSync('リポジトリを含む設定を探す', () => outcomeOf(() => findConfigsForRepository(TARGET)))
    thenStepSync('不正な設定のパスを含む ConfigError を発生させる', () => {
      expect(() => replay(outcome)).toThrow(ConfigError)
      expect(() => replay(outcome)).toThrow(path.join(projects, 'broken.json'))
    })
  })
})

describe('listAllConfigs', () => {
  it('projects/ の設定を名前順に返し、その後に .active が指す projects/ の外の設定を返す', async () => {
    await explains('すべての設定を読む `listAllConfigs` のテストです。リポジトリに関係無く、`projects` ディレクトリの設定と、`.active` が指す外の設定を返すことを確認します。')
    const { root, projects } = givenStepSync('プロジェクトの設定ディレクトリがある', () => useProject())
    const outside = givenStepSync('projects に 2 つ、projects の外に 1 つの設定があり、.active が外の設定を指している', () => {
      writeProject(projects, 'b', ['acme/lib'])
      writeProject(projects, 'a', ['acme/app'])
      const file = writeProject(root, 'outside', ['acme/tools'])
      writeFileSync(path.join(projects, '.active'), file)
      return realpathSync(file)
    })
    const names = whenStepSync('すべての設定を読む', () => listAllConfigs().map(entry => entry.name))
    thenStepSync('3 つの設定を返す', () => {
      expect(names).toEqual(['a', 'b', outside])
    })
  })

  it('設定が 1 つも無い場合は、空の配列を返す', async () => {
    await explains('`listAllConfigs` のテストです。設定ファイルと `.active` が無い場合に、例外を発生させずに空の配列を返すことを確認します。')
    givenStepSync('設定の無いプロジェクトがある', () => useProject())
    const found = whenStepSync('すべての設定を読む', () => listAllConfigs())
    thenStepSync('空の配列を返す', () => {
      expect(found).toEqual([])
    })
  })
})

describe('findConfigFor', () => {
  it('候補が 1 つの場合はその設定を返し、0 個の場合は none を返す', async () => {
    await explains('リポジトリに対応する設定を選ぶ `findConfigFor` のテストです。候補が 1 つの場合に `found` を返し、0 個の場合に `none` を返すことを確認します。')
    const { projects } = givenStepSync('プロジェクトの設定ディレクトリがある', () => useProject())
    givenStepSync('設定ファイルがある', () => {
      writeProject(projects, 'board', ['acme/app'])
    })
    const results = whenStepSync('設定を選ぶ', () => ({ single: findConfigFor(TARGET), none: findConfigFor({ owner: 'acme', repository: 'other' }) }))
    thenStepSync('候補が 1 つなら found、0 個なら none を返す', () => {
      expect(results.single).toMatchObject({ kind: 'found', found: { name: 'board' } })
      expect(results.none).toEqual({ kind: 'none' })
    })
  })

  it('候補が 2 つ以上の場合は、.active の指す候補を使い、指していなければ ambiguous を返す', async () => {
    await explains('`findConfigFor` のテストです。候補が 2 つ以上で `.active` を設定していない場合は `ambiguous` を返し、`.active` で候補の 1 つを指定した場合は、その設定を `found` として返すことを確認します。')
    const { projects } = givenStepSync('プロジェクトの設定ディレクトリがある', () => useProject())
    const second = givenStepSync('候補になる設定が 2 つある', () => {
      writeProject(projects, 'a', ['acme/app'])
      return writeProject(projects, 'b', ['acme/app'])
    })
    const withoutActive = whenStepSync('.active が無い状態で設定を選ぶ', () => findConfigFor(TARGET))
    whenStepSync('.active で候補の 1 つを指す', () => {
      writeFileSync(path.join(projects, '.active'), second)
    })
    const withActive = whenStepSync('.active がある状態で設定を選ぶ', () => findConfigFor(TARGET))
    thenStepSync('.active が無ければ ambiguous を返し、あれば指された設定を found として返す', () => {
      expect(withoutActive).toMatchObject({ kind: 'ambiguous', candidates: [{ name: 'a' }, { name: 'b' }] })
      expect(withActive).toMatchObject({ kind: 'found', found: { name: 'b' } })
    })
  })

  it('project を指定した場合は、その名前の設定を使い、存在しない名前と対象を含まない設定を区別する', async () => {
    await explains('`findConfigFor` のテストです。`project` を指定した場合に、設定が存在すれば `found`、名前が存在しなければ `unknown-project`、対象を含まなければ `not-in-project` を返すことを確認します。')
    const { projects } = givenStepSync('プロジェクトの設定ディレクトリがある', () => useProject())
    givenStepSync('設定ファイルが 3 つある', () => {
      writeProject(projects, 'a', ['acme/app'])
      writeProject(projects, 'b', ['acme/app'])
      writeProject(projects, 'c', ['acme/lib'])
    })
    const results = whenStepSync('project を指定して設定を選ぶ', () => ({
      existing: findConfigFor(TARGET, 'b'),
      missing: findConfigFor(TARGET, 'missing'),
      empty: findConfigFor(TARGET, ''),
      notIn: findConfigFor(TARGET, 'c'),
    }))
    thenStepSync('project の指定に応じて found・unknown-project・not-in-project を返す', () => {
      expect(results.existing).toMatchObject({ kind: 'found', found: { name: 'b' } })
      expect(results.missing).toEqual({ kind: 'unknown-project', project: 'missing' })
      expect(results.empty).toEqual({ kind: 'unknown-project', project: '' })
      expect(results.notIn).toMatchObject({ kind: 'not-in-project', found: { name: 'c' } })
    })
  })
})

describe('registrationHint', () => {
  it('追加する項目の形と、すべての設定ファイルの絶対パスを、名前の順に示す', async () => {
    await explains('どの設定にも登録されていないリポジトリの登録を案内する `registrationHint` のテストです。追加する項目の形と、すべての設定ファイルの絶対パスを示すことを確認します。')
    const { projects } = givenStepSync('プロジェクトの設定ディレクトリがある', () => useProject())
    givenStepSync('設定ファイルが 2 つある', () => {
      writeProject(projects, 'b', ['acme/lib'])
      writeProject(projects, 'a', ['acme/web'])
    })
    const hint = whenStepSync('登録を案内する', () => registrationHint(TARGET))
    thenStepSync('項目の形と 2 つのパスが示される', () => {
      expect(hint).toBe(`add an entry with "owner": "acme", "name": "app" and "develop_branch" to repositories of the config file of its board: ${path.join(projects, 'a.json')}, ${path.join(projects, 'b.json')}`)
    })
  })
})

describe('configSourcePath', () => {
  it('loadConfig で読み込んだ設定は、元のファイルの実パスを返す', async () => {
    await explains('設定の読み込み元を返す `configSourcePath` のテストです。`loadConfig` で読み込んだ設定の場合に実パスを返し、メモリ上で作成した設定の場合に `undefined` を返すことを確認します。')
    const { projects } = givenStepSync('プロジェクトの設定ディレクトリがある', () => useProject())
    const file = givenStepSync('設定ファイルがある', () => writeProject(projects, 'board', ['acme/app']))
    const paths = whenStepSync('読み込み元を求める', () => ({ loaded: configSourcePath(loadConfig(file)), inMemory: configSourcePath(sampleConfig()) }))
    thenStepSync('読み込んだ設定は実パス、メモリ上の設定は undefined を返す', () => {
      expect(paths.loaded).toBe(realpathSync(file))
      expect(paths.inMemory).toBeUndefined()
    })
  })
})
