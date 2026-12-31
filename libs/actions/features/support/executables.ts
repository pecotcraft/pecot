import { installFakeExecutable } from '../../../workflow-core/tests/_helpers/fake-executables.js'

/**
引数を空白でつないだ文字列が start で始まる呼び出しに、stdout を返す。completionFile を指定すると、完了のときにそのファイルを作成する
*/
export interface ExecutableResponse {
  readonly start: string
  readonly stdout: string
  readonly completionFile?: string
}

function quote(value: string): string {
  return `'${value.replaceAll('\'', String.raw`'\''`)}'`
}

/**
決めた呼び出しにだけ応答する実行ファイルのテストダブルを作成する。ほかの呼び出しは終了コード 1 になる
*/
export function installExecutable(bin: string, name: string, responses: readonly ExecutableResponse[]): void {
  const cases = responses.map(({ start, stdout, completionFile }) => {
    const completion = completionFile === undefined ? '' : `: > ${quote(completionFile)}; `
    return `  ${quote(start)}*) printf '%s\\n' ${quote(stdout)}; ${completion}exit 0 ;;\n`
  }).join('')
  installFakeExecutable(bin, name, `case "$*" in\n${cases}esac\nprintf '%s\\n' "${name} のテストダブルに無い呼び出しです: $*" >&2\nexit 1\n`)
}

/**
checkout したリポのルートを、起動されたディレクトリで答える git のテストダブルを作成する。job ごとに作業ディレクトリが違う
*/
export function installGit(bin: string): void {
  installFakeExecutable(bin, 'git', 'if [ "$*" = "rev-parse --show-toplevel" ]; then pwd -P; exit 0; fi\nexit 1\n')
}
