import { describe, expect, it } from 'vitest'
import { explains } from '../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import { formatHinted } from '../command-hint.js'
import { createRepositoryReference } from '../repository-resolver.js'
import type { ResolvedRepository, UnreadableRemote } from '../repository-resolver.js'
import { applyRepositoryPolicy } from '../repository-policy.js'
import type { PolicyInput } from '../repository-policy.js'

const CURRENT: ResolvedRepository = { repository: createRepositoryReference('acme-labs', 'pecot-cli'), source: 'current-git', remoteName: 'origin' }
const EXPLICIT_SOURCE: ResolvedRepository = { repository: createRepositoryReference('x', 'y'), source: 'explicit', remoteName: undefined }

const AMBIGUOUS_LINES = ['error: the repository is ambiguous', '  give repo: <owner/repo>']

// stderr の行を MCP の形に描いて比べる
function policy(input: PolicyInput): unknown {
  const outcome = applyRepositoryPolicy(input)
  return { ...outcome, stderr: outcome.stderr.map(line => formatHinted(line)) }
}

describe('共通の分岐', () => {
  it('repo を指定せず、Git リポジトリの外で実行すると、曖昧として終了コード 1 で終了する', async () => {
    await explains('リポジトリの扱いを決める `applyRepositoryPolicy` のテストです。`repo` の指定がなく、Git リポジトリの外で実行した場合に、リポジトリが曖昧だとして終了コード 1 で終了することを確認します。')
    const input = givenStepSync('repo の指定が無く、Git リポジトリの外にいる', (): PolicyInput => ({ explicit: undefined, resolved: undefined }))
    const result = whenStepSync('リポジトリの扱いを決める', () => policy(input))
    thenStepSync('曖昧として終了コード 1 で終了する', () => {
      expect(result).toStrictEqual({ kind: 'exit', exitCode: 1, failure: 'git-unresolved', stderr: AMBIGUOUS_LINES })
    })
  })

  it('repo を指定せず、Git リポジトリの中で実行すると、現在のリポジトリのまま続行する', async () => {
    await explains('`repo` の指定がなく、Git リポジトリの中で実行した場合のテストです。採用するリポジトリを決めず、警告も出さずに、そのまま続行することを確認します。')
    const input = givenStepSync('repo の指定が無く、Git リポジトリの中にいる', (): PolicyInput => ({ explicit: undefined, resolved: CURRENT }))
    const result = whenStepSync('リポジトリの扱いを決める', () => policy(input))
    thenStepSync('採用するリポジトリを決めず、警告も出さずに続行する', () => {
      expect(result).toStrictEqual({ kind: 'proceed', adopted: undefined, stderr: [] })
    })
  })

  it('repo を指定し、Git リポジトリの外で実行すると、指定したリポジトリを採用して続行する', async () => {
    await explains('`repo` を指定し、Git リポジトリの外で実行した場合のテストです。指定したリポジトリを採用し、警告も出さずに続行することを確認します。')
    const input = givenStepSync('repo に acme-labs/aist-plugin を指定し、Git リポジトリの外にいる', (): PolicyInput => ({ explicit: 'acme-labs/aist-plugin', resolved: undefined }))
    const result = whenStepSync('リポジトリの扱いを決める', () => policy(input))
    thenStepSync('指定したリポジトリを採用して続行する', () => {
      expect(result).toStrictEqual({ kind: 'proceed', adopted: { owner: 'acme-labs', repository: 'aist-plugin' }, stderr: [] })
    })
  })

  it('repo を指定し、現在のリポジトリの解決元が current-git でなければ、比較せず指定したリポジトリを採用する', async () => {
    await explains('リポジトリの解決元が、現在の Git の remote ではなく、明示した指定だった場合のテストです。現在のリポジトリと比較せず、`repo` で指定したリポジトリを採用して続行することを確認します。')
    const input = givenStepSync('repo に a/b を指定し、現在のリポジトリの解決元が明示の指定になっている', (): PolicyInput => ({ explicit: 'a/b', resolved: EXPLICIT_SOURCE }))
    const result = whenStepSync('リポジトリの扱いを決める', () => policy(input))
    thenStepSync('比較せず、指定したリポジトリを採用して続行する', () => {
      expect(result).toStrictEqual({ kind: 'proceed', adopted: { owner: 'a', repository: 'b' }, stderr: [] })
    })
  })

  it('repo の指定が現在の Git の remote と一致すれば、そのリポジトリを採用して続行する', async () => {
    await explains('`repo` の指定が、現在の Git の remote のリポジトリと一致する場合のテストです。指定したリポジトリを採用し、警告も出さずに続行することを確認します。')
    const input = givenStepSync('repo の指定が、現在の Git の remote のリポジトリと一致する', (): PolicyInput => ({ explicit: 'acme-labs/pecot-cli', resolved: CURRENT }))
    const result = whenStepSync('リポジトリの扱いを決める', () => policy(input))
    thenStepSync('そのリポジトリを採用して続行する', () => {
      expect(result).toStrictEqual({ kind: 'proceed', adopted: { owner: 'acme-labs', repository: 'pecot-cli' }, stderr: [] })
    })
  })

  it('repo の形式が不正なら、入力値を引用符で囲んだエラーを出して終了コード 1 で終了する', async () => {
    await explains('`repo` の形式が不正な場合のテストです。`not-a-repo` のように `owner/repo` の形でない値を渡すと、入力値を引用符で囲んだエラーの行を出し、終了コード 1 で終了することを確認します。')
    const input = givenStepSync('repo に形式が不正な値 not-a-repo を指定している', (): PolicyInput => ({ explicit: 'not-a-repo', resolved: undefined }))
    const result = whenStepSync('リポジトリの扱いを決める', () => policy(input))
    thenStepSync('入力値を引用符で囲んだエラーを出して終了コード 1 で終了する', () => {
      expect(result).toStrictEqual({
        kind: 'exit',
        exitCode: 1,
        failure: 'invalid-input',
        stderr: ['error: repo has an invalid form: \'not-a-repo\''],
      })
    })
  })

  it('owner や repository の部分が不正でも、形式エラーにする（引用符を含む値は Python の repr に合わせる）', async () => {
    await explains('`repo` の owner や repository の部分が不正な場合のテストです。空白を含む値で形式エラーになり、引用符を含む値は、Python の `repr` と同じ二重引用符の表記でエラーの行に出ることを確認します。')
    const spaced = givenStepSync('repo に空白を含む値 a/b c を指定している', (): PolicyInput => ({ explicit: 'a/b c', resolved: undefined }))
    const quoted = givenStepSync('repo に引用符を含む値 it\'s/x を指定している', (): PolicyInput => ({ explicit: 'it\'s/x', resolved: undefined }))
    const spacedResult = whenStepSync('空白を含む値でリポジトリの扱いを決める', () => policy(spaced))
    const quotedResult = whenStepSync('引用符を含む値でリポジトリの扱いを決める', () => policy(quoted))
    thenStepSync('どちらも形式エラーにし、引用符を含む値は Python の repr に合わせて出す', () => {
      expect(spacedResult).toStrictEqual({
        kind: 'exit',
        exitCode: 1,
        failure: 'invalid-input',
        stderr: ['error: repo has an invalid form: \'a/b c\''],
      })
      expect(quotedResult).toStrictEqual({
        kind: 'exit',
        exitCode: 1,
        failure: 'invalid-input',
        stderr: ['error: repo has an invalid form: "it\'s/x"'],
      })
    })
  })
})

describe('remote の URL を読めない', () => {
  const UNREADABLE: UnreadableRemote = { source: 'unreadable-remote', remoteName: 'origin' }

  it('remote の URL を読めなくても、repo があれば、警告を出して指定したリポジトリを採用して続行する', async () => {
    await explains('remote の URL からリポジトリを読み取れない場合の、`repo` を指定したときのテストです。読み取れなかった理由を添えた警告の行を出し、指定したリポジトリを採用して続行することを確認します。')
    const input = givenStepSync('repo に acme-labs/aist-plugin を指定し、remote の URL を読めない', (): PolicyInput => ({ explicit: 'acme-labs/aist-plugin', resolved: UNREADABLE }))
    const result = whenStepSync('リポジトリの扱いを決める', () => policy(input))
    thenStepSync('警告を出して、指定したリポジトリを採用して続行する', () => {
      expect(result).toStrictEqual({
        kind: 'proceed',
        adopted: { owner: 'acme-labs', repository: 'aist-plugin' },
        stderr: ['warning: using repo acme-labs/aist-plugin (could not read the repository from the URL of the Git remote origin)'],
      })
    })
  })

  it('remote の URL を読めず repo もなければ、曖昧の行に理由の行を添えて終了コード 1 で終了する', async () => {
    await explains('remote の URL からリポジトリを読み取れない場合の、`repo` を指定しないときのテストです。曖昧であることを示すエラーの行に、読み取れなかった理由の行を添えて、終了コード 1 で終了することを確認します。')
    const input = givenStepSync('repo の指定が無く、remote の URL を読めない', (): PolicyInput => ({ explicit: undefined, resolved: UNREADABLE }))
    const result = whenStepSync('リポジトリの扱いを決める', () => policy(input))
    thenStepSync('曖昧の行に理由の行を添えて終了コード 1 で終了する', () => {
      expect(result).toStrictEqual({
        kind: 'exit',
        exitCode: 1,
        failure: 'git-unresolved',
        stderr: ['error: the repository is ambiguous', '  could not read the repository from the URL of the Git remote origin', '  give repo: <owner/repo>'],
      })
    })
  })

  it('remote の URL を読めない場合も、repo の形式が不正なら、形式のエラー invalid-input を先に出す', async () => {
    await explains('remote の URL を読み取れず、`repo` の形式も不正な場合のテストです。remote の読み取りの失敗より先に、入力値の不正を示す `invalid-input` で終了することを確認します。')
    const input = givenStepSync('repo に形式が不正な値 not-a-repo を指定し、remote の URL を読めない', (): PolicyInput => ({ explicit: 'not-a-repo', resolved: UNREADABLE }))
    const result = whenStepSync('リポジトリの扱いを決める', () => applyRepositoryPolicy(input))
    thenStepSync('形式のエラー invalid-input で終了する', () => {
      expect(result).toMatchObject({ kind: 'exit', failure: 'invalid-input' })
    })
  })

  it.for([
    { explicit: 'acme-labs/pecot-cli', owner: 'acme-labs', repository: 'pecot-cli' },
    { explicit: 'other/tree', owner: 'other', repository: 'tree' },
  ])('remote の URL を読めない場合は、repo が $explicit でも、読めない理由の警告だけを出して続行する', async ({ explicit, owner, repository }) => {
    await explains('remote の URL からリポジトリを読み取れない場合のテストです。現在の remote と同じ名前でも別の名前でも、比較する相手がないため、食い違いの警告を出さず、読めない理由の警告だけを出して続行することを確認します。')
    const input = givenStepSync(`repo に ${explicit} を指定し、remote の URL を読めない`, (): PolicyInput => ({ explicit, resolved: UNREADABLE }))
    const result = whenStepSync('リポジトリの扱いを決める', () => policy(input))
    thenStepSync('読めない理由の警告だけを出して続行する', () => {
      expect(result).toStrictEqual({
        kind: 'proceed',
        adopted: { owner, repository },
        stderr: [`warning: using repo ${explicit} (could not read the repository from the URL of the Git remote origin)`],
      })
    })
  })
})

describe('不一致', () => {
  it('repo が現在の Git の remote と異なると、警告を出し、指定したリポジトリを採用して続行する', async () => {
    await explains('`repo` が現在の Git の remote と異なる場合のテストです。警告の行を出し、指定したリポジトリを採用して、続行することを確認します。')
    const input = givenStepSync('repo に acme-labs/aist-plugin を指定し、現在の Git の remote が異なる', (): PolicyInput => ({ explicit: 'acme-labs/aist-plugin', resolved: CURRENT }))
    const result = whenStepSync('リポジトリの扱いを決める', () => policy(input))
    thenStepSync('警告を出し、指定したリポジトリを採用して続行する', () => {
      expect(result).toStrictEqual({
        kind: 'proceed',
        adopted: { owner: 'acme-labs', repository: 'aist-plugin' },
        stderr: ['warning: using repo acme-labs/aist-plugin (current Git remote: acme-labs/pecot-cli)'],
      })
    })
  })

  it.for([
    { name: 'owner だけが異なる', explicit: 'other/pecot-cli' },
    { name: 'repository だけが異なる', explicit: 'acme-labs/other' },
    { name: 'owner の大文字と小文字だけが異なる', explicit: 'Acme-labs/pecot-cli' },
  ])('$name 場合も、不一致として警告を出す', async (row) => {
    await explains(`部分的に異なる \`repo\` の指定のテストです。${row.name}場合も、不一致として警告の行を 1 行出して続行することを確認します。`)
    const input = givenStepSync(`repo に ${row.explicit} を指定し、現在の Git の remote と部分的に異なる`, (): PolicyInput => ({ explicit: row.explicit, resolved: CURRENT }))
    const result = whenStepSync('リポジトリの扱いを決める', () => policy(input))
    thenStepSync('不一致として警告を 1 行出して続行する', () => {
      expect(result).toMatchObject({ kind: 'proceed', stderr: [`warning: using repo ${row.explicit} (current Git remote: acme-labs/pecot-cli)`] })
    })
  })
})
