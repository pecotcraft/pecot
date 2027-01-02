/**
@module-tag component
*/
import { describe, expect, it, vi } from 'vitest'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, outcomeOf, replay, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import { validationErrorTextOutput } from '../../../tests/_helpers/python-output.js'
import { InvalidValueError } from '../errors.js'
import type { GitResult, GitRunner } from '../git-runner.js'
import {
  AmbiguousRepositoryError,
  createRepositoryReference,
  createResolvedRepository,
  isSameRepository,
  parseOwnerRepository,
  pickPrimaryRemote,
  readCurrentGitRemote,
  repositoryFullName,
  resolveRepository,
  resolveShortReferenceBase,
  splitOwnerRepository,
  UnreadableRemoteError,
  withUnreadableReason,
} from '../repository-resolver.js'
import type { UnreadableRemote } from '../repository-resolver.js'

testFeature('PW-MCP-COMMON')

interface FakeGitOptions {
  readonly isInsideWorktree?: boolean
  readonly remotes?: readonly string[]
  readonly remoteUrls?: Readonly<Record<string, string>>
}

/**
git のメモリ上の実装。最初の引数で分岐する。
- rev-parse --is-inside-work-tree: true か 128
- remote: 名前を 1 行ずつ
- remote get-url <name>: URL か 128
*/
function result(exitCode: number, stdout: string, stderr = ''): GitResult {
  return { exitCode, stdout, stderr }
}

function fakeGit(options: FakeGitOptions = {}): GitRunner {
  const { isInsideWorktree = true, remotes = [], remoteUrls = {} } = options
  return (arguments_) => {
    const [command, subcommand, name] = arguments_
    if (command === 'rev-parse') return isInsideWorktree ? result(0, 'true\n') : result(128, '', 'fatal: not a git repository')
    if (command === 'remote' && arguments_.length === 1) return result(0, remotes.length > 0 ? `${remotes.join('\n')}\n` : '')
    if (command === 'remote' && subcommand === 'get-url' && name !== undefined) {
      const url = new Map(Object.entries(remoteUrls)).get(name)
      return url === undefined ? result(128, '', 'fatal: No such remote') : result(0, `${url}\n`)
    }
    throw new Error(`unexpected git args: ${arguments_.join(' ')}`)
  }
}

describe('splitOwnerRepository', () => {
  it.each([
    ['octo/hello', { owner: 'octo', repository: 'hello' }],
    ['a/', { owner: 'a', repository: '' }],
    ['/b', { owner: '', repository: 'b' }],
  ])('%s を渡すと、owner と repository の 2 つに分ける（中身は検証しない）', async (raw, expected) => {
    await explains('文字列を owner と repository に分ける `splitOwnerRepository` のテストです。スラッシュで区切った 2 つの部分が空文字でも、中身は検証せず、そのまま 2 つに分けて返すことを確認します。')
    const input = givenStepSync(`文字列 ${raw} がある`, () => raw)
    const result = whenStepSync('文字列を owner と repository に分ける', () => splitOwnerRepository(input))
    thenStepSync('中身を検証せず、2 つに分けて返す', () => {
      expect(result).toEqual(expected)
    })
  })

  it.each(['octo', 'a/b/c', ''])('%j を渡すと、2 つに分けられないので undefined を返す', async (raw) => {
    await explains('`splitOwnerRepository` に、2 つに分けられない文字列を渡した場合のテストです。スラッシュがない場合・2 つ以上ある場合・空文字の場合に、`undefined` を返すことを確認します。')
    const input = givenStepSync(`文字列 ${JSON.stringify(raw)} がある`, () => raw)
    const result = whenStepSync('文字列を owner と repository に分ける', () => splitOwnerRepository(input))
    thenStepSync('2 つに分けられないので返さない', () => {
      expect(result).toBeUndefined()
    })
  })
})

describe('parseOwnerRepository（成功）', () => {
  it.each([
    ['owner/repo', 'owner', 'repo'],
    ['owner.io/my-repo', 'owner.io', 'my-repo'],
    ['my_org/my_repo', 'my_org', 'my_repo'],
    ['a.b.c/x.y.z', 'a.b.c', 'x.y.z'],
    ['my-org/my-repo', 'my-org', 'my-repo'],
    ['A/B', 'A', 'B'],
  ])('%j を渡すと、owner と repository に分ける', async (raw, owner, repository) => {
    await explains('`owner/repo` の形の文字列を解析する `parseOwnerRepository` のテストです。ドット・ハイフン・アンダースコアを含む名前や大文字を渡した場合に、owner と repository に分けて返すことを確認します。')
    const input = givenStepSync(`owner/repo の形の文字列 ${JSON.stringify(raw)} がある`, () => raw)
    const result = whenStepSync('文字列を解析する', () => parseOwnerRepository(input))
    thenStepSync('owner と repository に分けて返す', () => {
      expect(result).toEqual({ owner, repository })
    })
  })
})

describe('parseOwnerRepository（失敗）', () => {
  it.each([
    '',
    'ownerrepo',
    'owner/repo/extra',
    'owner/',
    '/repo',
    'owner//repo',
    'owner/repo/',
    ' owner/repo',
    'owner/repo ',
    'owner /repo',
    'owner@bad/repo',
    'owner/repo name',
    'オーナー/リポ',
    'owner/repo#123',
    './repo',
    'owner/..',
    '../repo',
    'owner/.',
  ])('%j を渡すと、値が不正として例外が発生する', async (raw) => {
    await explains('`parseOwnerRepository` に、不正な文字列を渡した場合のテストです。空文字・区切りの数が違う値・使えない文字を含む値などで、`InvalidValueError` の例外が発生することを確認します。')
    const input = givenStepSync(`不正な文字列 ${JSON.stringify(raw)} がある`, () => raw)
    const outcome = whenStepSync('文字列を解析する', () => outcomeOf(() => parseOwnerRepository(input)))
    thenStepSync('値が不正として例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow(InvalidValueError)
    })
  })

  it('スラッシュの数が違うときのメッセージは、Python と同じ文にする', async () => {
    await explains('スラッシュの数が正しくない場合のメッセージのテストです。スラッシュがない場合と 2 つ以上ある場合に、Python と同じ `invalid owner/repo form` の文で例外が発生することを確認します。')
    const noSlash = givenStepSync('スラッシュを含まない文字列 ownerrepo がある', () => 'ownerrepo')
    const twoSlashes = givenStepSync('スラッシュを 2 つ含む文字列 owner/repo/extra がある', () => 'owner/repo/extra')
    const noSlashOutcome = whenStepSync('スラッシュが無い文字列を解析する', () => outcomeOf(() => parseOwnerRepository(noSlash)))
    const twoSlashesOutcome = whenStepSync('スラッシュが 2 つある文字列を解析する', () => outcomeOf(() => parseOwnerRepository(twoSlashes)))
    thenStepSync('どちらも Python と同じ文の例外を発生させる', () => {
      expect(() => replay(noSlashOutcome)).toThrow('invalid owner/repo form: \'ownerrepo\' (expected: \'owner/repo\')')
      expect(() => replay(twoSlashesOutcome)).toThrow('invalid owner/repo form: \'owner/repo/extra\' (expected: \'owner/repo\')')
    })
  })

  it('owner や repository の部分が不正なときのメッセージは、検証エラーの書式にする（Python の実際の出力）', async () => {
    await explains('owner や repository の部分が不正な場合のメッセージのテストです。Python の実際の出力と同じ、検証エラーの書式の文で例外が発生することを確認します。')
    const { input, message } = givenStepSync('owner が不正な文字列と、Python の検証エラーの文がある', () => validationErrorTextOutput('repo-ref-bad-owner'))
    const badRepository = givenStepSync('repository が不正な文字列 o/bad@repo がある', () => 'o/bad@repo')
    const ownerOutcome = whenStepSync('owner が不正な文字列を解析する', () => outcomeOf(() => parseOwnerRepository(input)))
    const repositoryOutcome = whenStepSync('repository が不正な文字列を解析する', () => outcomeOf(() => parseOwnerRepository(badRepository)))
    thenStepSync('どちらも検証エラーの書式の文で例外を発生させる', () => {
      expect(() => replay(ownerOutcome)).toThrow(message)
      expect(() => replay(repositoryOutcome)).toThrow('1 validation error for RepoRef\nrepo\n  Value error, invalid owner/repo segment: \'bad@repo\'')
    })
  })
})

describe('createRepositoryReference', () => {
  it('owner が不正なら、例外が発生する', async () => {
    await explains('リポジトリの参照を作る `createRepositoryReference` のテストです。owner に空白を含む値を渡した場合に、`InvalidValueError` の例外が発生することを確認します。')
    const owner = givenStepSync('空白を含む owner がある', () => 'bad owner')
    const outcome = whenStepSync('リポジトリの参照を作る', () => outcomeOf(() => createRepositoryReference(owner, 'repo')))
    thenStepSync('値が不正として例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow(InvalidValueError)
    })
  })

  it('repository が不正なら、例外が発生する', async () => {
    await explains('`createRepositoryReference` のテストです。repository に使えない文字を含む値を渡した場合に、`InvalidValueError` の例外が発生することを確認します。')
    const repository = givenStepSync('使えない文字を含む repository がある', () => 'bad@repo')
    const outcome = whenStepSync('リポジトリの参照を作る', () => outcomeOf(() => createRepositoryReference('owner', repository)))
    thenStepSync('値が不正として例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow(InvalidValueError)
    })
  })

  it('空文字を渡すと、例外が発生する', async () => {
    await explains('`createRepositoryReference` のテストです。owner が空文字の場合に、`InvalidValueError` の例外が発生することを確認します。')
    const owner = givenStepSync('空文字の owner がある', () => '')
    const outcome = whenStepSync('リポジトリの参照を作る', () => outcomeOf(() => createRepositoryReference(owner, 'repo')))
    thenStepSync('値が不正として例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow(InvalidValueError)
    })
  })

  it('owner と repository の両方が不正なら、2 件のエラーを 1 つのメッセージにまとめる', async () => {
    await explains('`createRepositoryReference` で、owner と repository の両方が不正な場合のテストです。2 件の検証エラーを、1 つのメッセージにまとめて例外が発生することを確認します。')
    const names = givenStepSync('空白を含む owner と repository がある', () => ({ owner: 'a b', repository: 'c d' }))
    const outcome = whenStepSync('リポジトリの参照を作る', () => outcomeOf(() => createRepositoryReference(names.owner, names.repository)))
    thenStepSync('2 件のエラーを 1 つのメッセージにまとめた例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow(/^2 validation errors for RepoRef\nowner\n.*\n.*\nrepo\n/u)
    })
  })
})

describe('repositoryFullName', () => {
  it('owner と repository を / でつないだ名前を返す', async () => {
    await explains('リポジトリの名前を文字列にする `repositoryFullName` のテストです。owner と repository を `/` でつないだ `owner/repo` の形で返すことを確認します。')
    const reference = givenStepSync('owner と repo のリポジトリの参照がある', () => createRepositoryReference('owner', 'repo'))
    const name = whenStepSync('リポジトリの名前を文字列にする', () => repositoryFullName(reference))
    thenStepSync('owner/repo の形を返す', () => {
      expect(name).toBe('owner/repo')
    })
  })

  it('名前にドットを含む owner/repo を、そのまま owner/repo の形で返す', async () => {
    await explains('ドットを含む名前の、`repositoryFullName` のテストです。`a.io/b.c` を解析した結果を文字列にしたとき、同じ `a.io/b.c` の形で返すことを確認します。')
    const reference = givenStepSync('文字列 a.io/b.c を解析したリポジトリの参照がある', () => parseOwnerRepository('a.io/b.c'))
    const name = whenStepSync('リポジトリの名前を文字列にする', () => repositoryFullName(reference))
    thenStepSync('同じ a.io/b.c の形を返す', () => {
      expect(name).toBe('a.io/b.c')
    })
  })
})

describe('isSameRepository', () => {
  it('大文字と小文字を区別せず、同じリポジトリは同一とし、違うリポジトリは同一としない', async () => {
    await explains('2 つの参照が同じリポジトリかを判定する `isSameRepository` のテストです。大文字と小文字だけが異なる参照は同一とみなし、名前が異なる参照は同一とみなさないことを確認します。')
    const upper = givenStepSync('大文字を含む Acme/App の参照がある', () => createRepositoryReference('Acme', 'App'))
    const lower = givenStepSync('小文字の acme/app の参照がある', () => createRepositoryReference('acme', 'app'))
    const other = givenStepSync('名前が異なる acme/other の参照がある', () => createRepositoryReference('acme', 'other'))
    const isSameIgnoringCase = whenStepSync('大文字と小文字だけが異なる 2 つの参照を比べる', () => isSameRepository(upper, lower))
    const isDifferent = whenStepSync('名前が異なる 2 つの参照を比べる', () => isSameRepository(lower, other))
    thenStepSync('前者は同一とみなし、後者は同一とみなさない', () => {
      expect(isSameIgnoringCase).toBe(true)
      expect(isDifferent).toBe(false)
    })
  })
})

describe('createResolvedRepository', () => {
  const repository = createRepositoryReference('o', 'r')
  type ResolvedInput = Parameters<typeof createResolvedRepository>[0]

  it('解決元が explicit の場合は、remoteName を持たない', async () => {
    await explains('解決したリポジトリを作る `createResolvedRepository` のテストです。解決元が `explicit` で `remoteName` を指定しない場合に、`remoteName` が `undefined` になることを確認します。')
    const input = givenStepSync('解決元が explicit で、remoteName を指定しない', (): ResolvedInput => ({ repository, source: 'explicit', remoteName: undefined }))
    const resolved = whenStepSync('解決したリポジトリを作る', () => createResolvedRepository(input))
    thenStepSync('remoteName を持たない', () => {
      expect(resolved.source).toBe('explicit')
      expect(resolved.remoteName).toBeUndefined()
    })
  })

  it('解決元が current-git の場合は、remoteName を持つ', async () => {
    await explains('解決元が `current-git` の場合の、`createResolvedRepository` のテストです。`remoteName` に `origin` を渡した場合に、その値を保持することを確認します。')
    const input = givenStepSync('解決元が current-git で、remoteName が origin の入力がある', (): ResolvedInput => ({ repository, source: 'current-git', remoteName: 'origin' }))
    const resolved = whenStepSync('解決したリポジトリを作る', () => createResolvedRepository(input))
    thenStepSync('remoteName に origin を保持する', () => {
      expect(resolved.remoteName).toBe('origin')
    })
  })

  it('解決元が current-git で remoteName が存在しなければ、例外が発生する', async () => {
    await explains('解決元が `current-git` で、`remoteName` を指定しない場合のテストです。`InvalidValueError` の例外が発生し、メッセージが `remote_name is required` から始まることを確認します。')
    const input = givenStepSync('解決元が current-git で、remoteName を指定しない', (): ResolvedInput => ({ repository, source: 'current-git', remoteName: undefined }))
    const outcome = whenStepSync('解決したリポジトリを作る', () => outcomeOf(() => createResolvedRepository(input)))
    thenStepSync('remote_name が必要だというメッセージで、値が不正として例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow(InvalidValueError)
      expect(() => replay(outcome)).toThrow('remote_name is required when source=CURRENT_GIT')
    })
  })

  it('解決元が current-git で remoteName が空文字でも、例外が発生する', async () => {
    await explains('解決元が `current-git` で、`remoteName` が空文字の場合のテストです。`InvalidValueError` の例外が発生することを確認します。')
    const input = givenStepSync('解決元が current-git で、remoteName が空文字の入力がある', (): ResolvedInput => ({ repository, source: 'current-git', remoteName: '' }))
    const outcome = whenStepSync('解決したリポジトリを作る', () => outcomeOf(() => createResolvedRepository(input)))
    thenStepSync('値が不正として例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow(InvalidValueError)
    })
  })

  it('解決元が explicit で remoteName を指定すると、例外が発生する', async () => {
    await explains('解決元が `explicit` で、`remoteName` を指定した場合のテストです。`remote_name must be None` を含むメッセージで、例外が発生することを確認します。')
    const input = givenStepSync('解決元が explicit で、remoteName に origin を指定した入力がある', (): ResolvedInput => ({ repository, source: 'explicit', remoteName: 'origin' }))
    const outcome = whenStepSync('解決したリポジトリを作る', () => outcomeOf(() => createResolvedRepository(input)))
    thenStepSync('remote_name は指定できないというメッセージで例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow('remote_name must be None when source=EXPLICIT')
    })
  })
})

describe('AmbiguousRepositoryError', () => {
  it('Error を継承し、投げると AmbiguousRepositoryError として捕捉できる', async () => {
    await explains('リポジトリが曖昧な場合の例外 `AmbiguousRepositoryError` のテストです。`Error` のインスタンスで、投げた場合に `AmbiguousRepositoryError` として捕捉できることを確認します。')
    const message = givenStepSync('例外のメッセージ ambiguous がある', () => 'ambiguous')
    const error = whenStepSync('例外を作る', () => new AmbiguousRepositoryError(message))
    const outcome = whenStepSync('例外を投げる', () => outcomeOf(() => {
      throw error
    }))
    thenStepSync('Error のインスタンスで、AmbiguousRepositoryError として捕捉できる', () => {
      expect(error).toBeInstanceOf(Error)
      expect(() => replay(outcome)).toThrow(AmbiguousRepositoryError)
    })
  })
})

describe('readCurrentGitRemote', () => {
  it('Git リポジトリの外では、undefined を返す', async () => {
    await explains('現在の Git の remote を読み取る `readCurrentGitRemote` のテストです。Git のワークツリーの外で呼んだ場合に、`undefined` を返すことを確認します。')
    const git = givenStepSync('Git のワークツリーの外にいる', () => fakeGit({ isInsideWorktree: false }))
    const current = whenStepSync('現在の Git の remote を読み取る', () => readCurrentGitRemote(git))
    thenStepSync('何も返さない', () => {
      expect(current).toBeUndefined()
    })
  })

  it('remote が origin だけなら、origin の URL からリポジトリを返す', async () => {
    await explains('remote が `origin` だけの場合の、`readCurrentGitRemote` のテストです。`origin` の URL を解析して、リポジトリの参照と remote 名を返すことを確認します。')
    const git = givenStepSync('remote が origin だけの Git のリポジトリがある', () => fakeGit({ remotes: ['origin'], remoteUrls: { origin: 'git@github.com:owner/repoA.git' } }))
    const current = whenStepSync('現在の Git の remote を読み取る', () => readCurrentGitRemote(git))
    thenStepSync('origin の URL から、リポジトリの参照と remote 名を返す', () => {
      expect(current).toEqual({ repository: { owner: 'owner', repository: 'repoA' }, source: 'current-git', remoteName: 'origin' })
    })
  })

  it('origin と upstream がある場合は、origin を優先する', async () => {
    await explains('remote が複数ある場合の、`readCurrentGitRemote` のテストです。`origin` と `upstream` の両方が存在するとき、`origin` の URL を使うことを確認します。')
    const git = givenStepSync('remote が origin と upstream の Git のリポジトリがある', () => fakeGit({
      remotes: ['origin', 'upstream'],
      remoteUrls: { origin: 'git@github.com:o/origin-repo.git', upstream: 'git@github.com:o/upstream-repo.git' },
    }))
    const current = whenStepSync('現在の Git の remote を読み取る', () => readCurrentGitRemote(git))
    thenStepSync('origin の URL のリポジトリを返す', () => {
      expect(current).toMatchObject({ repository: { repository: 'origin-repo' }, remoteName: 'origin' })
    })
  })

  it('remote が upstream だけなら、その remote を使う', async () => {
    await explains('`origin` がない場合の、`readCurrentGitRemote` のテストです。remote が `upstream` だけのとき、先頭の remote である `upstream` の URL を使うことを確認します。')
    const git = givenStepSync('remote が upstream だけの Git のリポジトリがある', () => fakeGit({ remotes: ['upstream'], remoteUrls: { upstream: 'https://github.com/o/up.git' } }))
    const current = whenStepSync('現在の Git の remote を読み取る', () => readCurrentGitRemote(git))
    thenStepSync('upstream の URL のリポジトリを返す', () => {
      expect(current).toEqual({ repository: { owner: 'o', repository: 'up' }, source: 'current-git', remoteName: 'upstream' })
    })
  })

  it('remote が存在しなければ、undefined を返す', async () => {
    await explains('remote を持たない場合の、`readCurrentGitRemote` のテストです。remote が 1 つも存在しないとき、`undefined` を返すことを確認します。')
    const git = givenStepSync('remote が 1 つも無い Git のリポジトリがある', () => fakeGit({ remotes: [] }))
    const current = whenStepSync('現在の Git の remote を読み取る', () => readCurrentGitRemote(git))
    thenStepSync('何も返さない', () => {
      expect(current).toBeUndefined()
    })
  })

  it('URL から owner と repo を読み取れなければ、unreadable-remote を返す', async () => {
    await explains('URL を解析できない場合の、`readCurrentGitRemote` のテストです。ローカルのパスのように owner と repo を読み取れない URL のとき、`unreadable-remote` と remote 名を返すことを確認します。')
    const git = givenStepSync('origin の URL がローカルのパスで、owner と repo を読み取れない', () => fakeGit({ remotes: ['origin'], remoteUrls: { origin: '/srv/git/bare.git' } }))
    const current = whenStepSync('現在の Git の remote を読み取る', () => readCurrentGitRemote(git))
    thenStepSync('unreadable-remote と remote 名を返す', () => {
      expect(current).toEqual({ source: 'unreadable-remote', remoteName: 'origin' })
    })
  })

  it('git remote get-url が失敗したら、undefined を返す', async () => {
    await explains('`git remote get-url` が失敗した場合の、`readCurrentGitRemote` のテストです。remote の URL を取得できないとき、`undefined` を返すことを確認します。')
    const git = givenStepSync('remote の URL を取得できない Git のリポジトリがある', () => fakeGit({ remotes: ['origin'], remoteUrls: {} }))
    const current = whenStepSync('現在の Git の remote を読み取る', () => readCurrentGitRemote(git))
    thenStepSync('何も返さない', () => {
      expect(current).toBeUndefined()
    })
  })
})

describe('resolveShortReferenceBase', () => {
  it('明示した値があれば、その値を base にする', async () => {
    await explains('短縮形の参照の基準を決める `resolveShortReferenceBase` のテストです。リポジトリを明示した場合に、その値を基準にし、読み取れない remote はないものとして返すことを確認します。')
    const git = givenStepSync('リポジトリ a/b を明示し、remote の無い Git のリポジトリがある', () => fakeGit())
    const result = whenStepSync('短縮形の参照の基準を決める', () => resolveShortReferenceBase('a/b', git))
    thenStepSync('明示した値を基準にし、読み取れない remote は無いとして返す', () => {
      expect(result).toEqual({ base: { owner: 'a', repository: 'b' }, unreadable: undefined })
    })
  })

  it('明示した値がなく URL を読み取れなければ、base を決めず、読み取れない remote を返す', async () => {
    await explains('リポジトリを明示せず、remote の URL も解析できない場合の、`resolveShortReferenceBase` のテストです。基準は決めず、読み取れなかった remote の情報を返すことを確認します。')
    const git = givenStepSync('リポジトリを明示せず、origin の URL を解析できない', () => fakeGit({ remotes: ['origin'], remoteUrls: { origin: '/srv/git/bare.git' } }))
    const result = whenStepSync('短縮形の参照の基準を決める', () => resolveShortReferenceBase(undefined, git))
    thenStepSync('基準は決めず、読み取れなかった remote の情報を返す', () => {
      expect(result).toEqual({ base: undefined, unreadable: { source: 'unreadable-remote', remoteName: 'origin' } })
    })
  })
})

describe('withUnreadableReason', () => {
  it('読み取れない remote があれば、案内の後に理由の行を追加する', async () => {
    await explains('案内の文に理由を追加する `withUnreadableReason` のテストです。読み取れない remote がある場合に、案内の後ろに、URL から読み取れなかった理由の行を追加することを確認します。')
    const unreadable = givenStepSync('案内の文 needs a base と、読み取れない remote origin がある', (): UnreadableRemote => ({ source: 'unreadable-remote', remoteName: 'origin' }))
    const text = whenStepSync('案内の文に理由を追加する', () => withUnreadableReason('needs a base', unreadable))
    thenStepSync('案内の後ろに、URL から読み取れなかった理由の行を追加して返す', () => {
      expect(text)
        .toBe('needs a base\ncould not read the repository from the URL of the Git remote origin')
    })
  })

  it('読み取れない remote がなければ、案内をそのまま返す', async () => {
    await explains('読み取れない remote がない場合の、`withUnreadableReason` のテストです。案内の文を変更せず、そのまま返すことを確認します。')
    const guidance = givenStepSync('案内の文 needs a base があり、読み取れない remote は無い', () => 'needs a base')
    const text = whenStepSync('案内の文に理由を追加する', () => withUnreadableReason(guidance, undefined))
    thenStepSync('案内の文をそのまま返す', () => {
      expect(text).toBe('needs a base')
    })
  })
})

describe('resolveRepository', () => {
  it('repo で明示した値は、git を呼ばずに採用する', async () => {
    await explains('リポジトリを決める `resolveRepository` のテストです。リポジトリを明示した場合に、git を呼び出さず、その値を `explicit` として返すことを確認します。')
    const git = givenStepSync('呼び出しを記録する git のテストダブルがある', () => vi.fn<GitRunner>())
    const resolved = whenStepSync('リポジトリ a/b を明示して、リポジトリを決める', () => resolveRepository('a/b', git))
    thenStepSync('git を呼び出さず、明示した値を explicit として返す', () => {
      expect(git).not.toHaveBeenCalled()
      expect(resolved).toEqual({ repository: { owner: 'a', repository: 'b' }, source: 'explicit', remoteName: undefined })
    })
  })

  it('明示した値がなければ、現在の git の origin を採用する', async () => {
    await explains('リポジトリを明示しない場合の、`resolveRepository` のテストです。現在の git の `origin` の URL から、リポジトリを `current-git` として返すことを確認します。')
    const git = givenStepSync('origin の URL が git@github.com:o/r.git の Git のリポジトリがある', () => fakeGit({ remotes: ['origin'], remoteUrls: { origin: 'git@github.com:o/r.git' } }))
    const resolved = whenStepSync('リポジトリを明示せず、リポジトリを決める', () => resolveRepository(undefined, git))
    thenStepSync('origin の URL のリポジトリを current-git として返す', () => {
      expect(resolved).toEqual({ repository: { owner: 'o', repository: 'r' }, source: 'current-git', remoteName: 'origin' })
    })
  })

  it('Git リポジトリの外で、明示した値もなければ、曖昧として例外が発生する', async () => {
    await explains('Git リポジトリの外で、リポジトリも明示しない場合の、`resolveRepository` のテストです。`AmbiguousRepositoryError` の例外が発生し、`repo` の指定を案内することを確認します。')
    const git = givenStepSync('Git リポジトリの外にいて、リポジトリを明示しない', () => fakeGit({ isInsideWorktree: false }))
    const outcome = whenStepSync('リポジトリを決める', () => outcomeOf(() => resolveRepository(undefined, git)))
    thenStepSync('repo の指定を案内して、曖昧として例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow(AmbiguousRepositoryError)
      expect(() => replay(outcome)).toThrow('repository is ambiguous: pass repo: <owner/repo>')
    })
  })

  it('明示した値がなく remote の URL を読み取れなければ、理由を持つ UnreadableRemoteError を投げる', async () => {
    await explains('リポジトリを明示せず、remote の URL も解析できない場合の、`resolveRepository` のテストです。読み取れなかった理由を含む `UnreadableRemoteError` の例外が発生することを確認します。')
    const git = givenStepSync('リポジトリを明示せず、origin の URL を解析できない', () => fakeGit({ remotes: ['origin'], remoteUrls: { origin: '/srv/git/bare.git' } }))
    const outcome = whenStepSync('リポジトリを決める', () => outcomeOf(() => resolveRepository(undefined, git)))
    thenStepSync('読み取れなかった理由を持つ例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow(UnreadableRemoteError)
      expect(() => replay(outcome)).toThrow('could not read the repository from the URL of the Git remote origin')
    })
  })

  it('明示した値の形式が不正なら、値が不正として例外が発生する', async () => {
    await explains('形式が不正な値を明示した場合の、`resolveRepository` のテストです。`InvalidValueError` の例外が発生することを確認します。')
    const git = givenStepSync('形式が不正な値 invalid を明示し、remote の無い Git のリポジトリがある', () => fakeGit())
    const outcome = whenStepSync('リポジトリを決める', () => outcomeOf(() => resolveRepository('invalid', git)))
    thenStepSync('値が不正として例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow(InvalidValueError)
    })
  })
})

describe('pickPrimaryRemote', () => {
  it.each([
    [['upstream', 'origin'], 'origin'],
    [['upstream', 'fork'], 'upstream'],
    [[], undefined],
  ])('remote が %j のとき、%j を選ぶ', async (remotes, expected) => {
    await explains('主に使う remote を選ぶ `pickPrimaryRemote` のテストです。`origin` があればそれを優先し、なければ先頭の remote を選び、remote が存在しなければ `undefined` を返すことを確認します。')
    const names = givenStepSync(`remote ${JSON.stringify(remotes)} がある`, () => remotes)
    const picked = whenStepSync('主に使う remote を選ぶ', () => pickPrimaryRemote(names))
    thenStepSync(`${String(expected)} を選ぶ`, () => {
      expect(picked).toBe(expected)
    })
  })
})
