/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時ディレクトリ配下のみ */
// git のテストダブル。作業ディレクトリ（-C を含む）と引数の組ごとに、決まった応答を返す。
// 応答の無い呼び出しは、終了コード 99 で失敗し、problems() に出る
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { installFakeExecutable, readFakeCalls, shellQuote } from './fake-executables.js'

// 引数の行の中で、製品が作る 8 文字の ID（英小文字と数字）に当たる印
const ID = '<ID>'
const ID_PATTERN = '[0-9a-z]'.repeat(8)
const NO_ANSWER = '-'
const NO_ANSWER_MESSAGE = 'git のテストダブルに応答が無い'

export interface GitResponse {
  readonly stdout?: string
  readonly stderr?: string
  readonly status?: number
  /**
  true なら、呼び出されなくても problems() に出さない。状態を読むだけの git に使う
  */
  readonly isOptional?: boolean
  /**
  応答と一緒に作成するディレクトリの絶対パス。コンフリクトで停止した rebase の `.git/rebase-merge` などに使う
  */
  readonly createdDirectory?: string
  /**
  応答の後に、同じ作業ディレクトリのほかの行の stdout を変更する。fetch の後に変わる FETCH_HEAD などに使う
  */
  readonly changedOutputs?: Readonly<Record<string, string>>
}

export interface GitCall {
  /**
  -C を反映した作業ディレクトリ
  */
  readonly directory: string
  /**
  -C を除いた引数
  */
  readonly arguments: readonly string[]
  /**
  GIT_INDEX_FILE の値。無ければ空文字列
  */
  readonly indexFile: string
}

export interface FakeGit {
  /**
  directory で動く git の応答を足す。キーは引数を空白でつないだ行にする。同じ行の応答は、後のもので上書きする
  */
  readonly respond: (directory: string, responses: Readonly<Record<string, GitResponse>>) => void
  readonly calls: () => readonly GitCall[]
  /**
  応答の無い呼び出しと、呼び出されなかった応答
  */
  readonly problems: () => readonly string[]
}

interface Answer {
  readonly directory: string
  readonly line: string
  readonly response: GitResponse
}

function withoutDirectory(arguments_: readonly string[]): readonly string[] {
  return arguments_[0] === '-C' ? withoutDirectory(arguments_.slice(2)) : arguments_
}

function patternOf({ directory, line }: Answer): string {
  return `${shellQuote(`${directory}|`)}${line.split(ID).map(part => shellQuote(part)).join(ID_PATTERN)}`
}

/**
bin/git にテストダブルを置く。cat を絶対パスで呼ぶので、PATH が bin だけでも動く
*/
export function installFakeGit(bin: string): FakeGit {
  const responses = path.join(bin, 'git.responses')
  const contexts = path.join(bin, 'git.contexts')
  const answers = new Map<string, Answer>()
  mkdirSync(responses, { recursive: true })

  const install = (): void => {
    const positions = new Map(Array.from(answers.keys(), (key, index) => [key, index]))
    const cases = Array.from(answers.values(), (answer, index) => {
      const file = path.join(responses, String(index))
      const { createdDirectory, changedOutputs = {} } = answer.response
      const changes = Object.entries(changedOutputs).map(([line, stdout], order) => {
        const target = positions.get(`${answer.directory}|${line}`)
        if (target === undefined) throw new Error(`応答の無い行の stdout は変更できない: ${line}`)
        const changed = `${file}.changed-${String(order)}`
        writeFileSync(changed, stdout)
        return `; /bin/cp ${shellQuote(changed)} ${shellQuote(path.join(responses, `${String(target)}.stdout`))}`
      })
      writeFileSync(`${file}.stdout`, answer.response.stdout ?? '')
      writeFileSync(`${file}.stderr`, answer.response.stderr ?? '')
      return `  ${patternOf(answer)}) answer=${String(index)}; status=${String(answer.response.status ?? 0)}${createdDirectory === undefined ? '' : `; /bin/mkdir -p ${shellQuote(createdDirectory)}`}${changes.join('')} ;;\n`
    })
    installFakeExecutable(bin, 'git', String.raw`directory=$PWD
while [ "$1" = -C ]; do directory=$(cd "$directory" && cd "$2" && pwd -P); shift 2; done
case "$directory|$*" in
${cases.join('')}  *) answer=${NO_ANSWER}; status=99 ;;
esac
printf '%s\t%s\t%s\n' "$answer" "$GIT_INDEX_FILE" "$directory" >> ${shellQuote(contexts)}
if [ "$answer" = ${NO_ANSWER} ]; then
  printf '%s: %s\n' ${shellQuote(NO_ANSWER_MESSAGE)} "$*" >&2
else
  /bin/cat ${shellQuote(responses)}/"$answer.stdout"
  /bin/cat ${shellQuote(responses)}/"$answer.stderr" >&2
fi
exit "$status"
`)
  }

  const records = (): readonly (GitCall & { readonly answer: string })[] => {
    const lines = existsSync(contexts) ? readFileSync(contexts, 'utf8').split('\n').slice(0, -1) : []
    const calls = readFakeCalls(bin, 'git')
    return lines.map((line, index) => {
      const [answer = '', indexFile = '', directory = ''] = line.split('\t', 3)
      return { answer, indexFile, directory, arguments: withoutDirectory(calls.at(index) ?? []) }
    })
  }

  install()
  return {
    respond: (directory, added) => {
      for (const [line, response] of Object.entries(added)) answers.set(`${directory}|${line}`, { directory, line, response })
      install()
    },
    calls: () => records().map(({ directory, arguments: arguments_, indexFile }) => ({ directory, arguments: arguments_, indexFile })),
    problems: () => {
      const recorded = records()
      const used = new Set(recorded.map(({ answer }) => answer))
      const unexpected = recorded.filter(({ answer }) => answer === NO_ANSWER).map(call => `応答の無い呼び出し: ${call.directory} で git ${call.arguments.join(' ')}`)
      const unused = Array.from(answers.values(), (answer, index) => ({ ...answer, isUnused: answer.response.isOptional !== true && !used.has(String(index)) })).filter(({ isUnused }) => isUnused).map(({ directory, line }) => `呼び出されなかった応答: ${directory} で git ${line}`)
      return [...unexpected, ...unused]
    },
  }
}

export interface RepositoryReads {
  readonly branch?: string
  readonly remotes?: Readonly<Record<string, string>>
  readonly gitDirectory?: string
  readonly commonDirectory?: string
}

/**
作業リポ directory の場所・ブランチ・remote を読む git の応答
*/
export function repositoryReads(directory: string, options: RepositoryReads = {}): Record<string, GitResponse> {
  const { branch = 'main', remotes = {}, gitDirectory = '.git', commonDirectory = '.git' } = options
  const outputs = {
    'rev-parse --show-toplevel': `${directory}\n`,
    'rev-parse --is-inside-work-tree': 'true\n',
    'rev-parse --abbrev-ref HEAD': `${branch}\n`,
    'rev-parse --git-dir': `${gitDirectory}\n`,
    'rev-parse --git-common-dir': `${commonDirectory}\n`,
    'remote': Object.keys(remotes).map(name => `${name}\n`).join(''),
    ...Object.fromEntries(Object.entries(remotes).map(([name, url]) => [`remote get-url ${name}`, `${url}\n`])),
  }
  return Object.fromEntries(Object.entries(outputs).map(([line, stdout]) => [line, { stdout, isOptional: true }]))
}
