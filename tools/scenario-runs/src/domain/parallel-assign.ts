// テスト環境の設定・ファイル全体・Issue の一覧を読む Scenario に付与するタグ。ほかの Scenario と重ねない。
// リポの PECOT_WORKFLOW_APP_* は組織の鍵より優先されるので、リポに鍵を登録する Scenario にも付与する。
// main の pecot-board-sync.yml の実行は、ほかの Scenario が開始する同期の完了まで待機し、時間が長くなるので、それを待つ Scenario にも付与する
const EXCLUSIVE_TAG = '@sandbox-exclusive'
// pull_request などの契機のワークフローはテスト環境のリポの main のファイルで動くので、main に同じファイルを置く Scenario は 1 本ずつ流す。
// タグの残りは、main に置くワークフローの、拡張子を除いたファイル名
const MAIN_FILE_TAG = '@sandbox-main-'

/**
ほかの Scenario と重ねずに実行する Scenario か。Scenario のタグで決める
*/
export function isExclusive(tags: readonly string[]): boolean {
  return tags.includes(EXCLUSIVE_TAG)
}

/**
Scenario がテスト環境のリポの main に置くワークフローの名前。同じ名前を持つ Scenario は同時に実行しない
*/
export function mainFileLocks(tags: readonly string[]): ReadonlySet<string> {
  return new Set(tags.filter(tag => tag.startsWith(MAIN_FILE_TAG)).map(tag => tag.slice(MAIN_FILE_TAG.length)))
}

export interface AssignRules<T> {
  readonly hasSecond: boolean
  readonly isAlone: (pickle: T) => boolean
  readonly locksOf: (pickle: T) => ReadonlySet<string>
}

function hasCommonLock(left: ReadonlySet<string>, right: ReadonlySet<string>): boolean {
  for (const lock of left) if (right.has(lock)) return true
  return false
}

/**
実行中の Scenario と同時に、候補の Scenario を実行できるか。
2 つ目のテスト環境があれば、ほかと重ねない Scenario はそこで 1 本ずつ実行し、1 つ目の Scenario とは重ねる
*/
export function canAssign<T>(candidate: T, running: readonly T[], rules: AssignRules<T>): boolean {
  const alone = running.filter(pickle => rules.isAlone(pickle))
  if (!rules.hasSecond) {
    if (running.length > 0 && (rules.isAlone(candidate) || alone.length > 0)) return false
  }
  else if (rules.isAlone(candidate)) {
    return alone.length === 0
  }
  const locks = rules.locksOf(candidate)
  return running.filter(pickle => !alone.includes(pickle)).every(pickle => !hasCommonLock(rules.locksOf(pickle), locks))
}

/**
Scenario の書き先のテスト環境。2 つ目が無ければ、どの Scenario も 1 つ目にする
*/
export function environmentFor<E>(isOnSecond: boolean, first: E, second: E | undefined): E {
  return second !== undefined && isOnSecond ? second : first
}
