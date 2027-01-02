import { installFakeExecutable } from '../../../../libs/workflow-core/tests/_helpers/fake-executables.js'

/**
引数を空白でつないだ文字列が start で始まる呼び出しに、stdout を返すか、sh の script を実行する
*/
export type ExecutableResponse = { readonly start: string } & ({ readonly stdout: string } | { readonly script: string })

function quote(value: string): string {
  return `'${value.replaceAll('\'', String.raw`'\''`)}'`
}

/**
決めた呼び出しにだけ応答する実行ファイルのテストダブルを作成する。ほかの呼び出しは終了コード 1 になる
*/
export function installExecutable(bin: string, name: string, responses: readonly ExecutableResponse[]): void {
  const cases = responses.map((response) => {
    const script = 'script' in response ? response.script : String.raw`printf '%s\n' ${quote(response.stdout)}`
    return `  ${quote(response.start)}*) ${script}\nexit 0 ;;\n`
  }).join('')
  installFakeExecutable(bin, name, `case "$*" in\n${cases}esac\nprintf '%s\\n' "${name} のテストダブルに無い呼び出しです: $*" >&2\nexit 1\n`)
}

/**
checkout したリポのルートを、起動されたディレクトリで答える git のテストダブルを作成する。job ごとに作業ディレクトリが違う
*/
export function installGit(bin: string): void {
  installFakeExecutable(bin, 'git', 'if [ "$*" = "rev-parse --show-toplevel" ]; then pwd -P; exit 0; fi\nexit 1\n')
}
