// ツールの名前まわりの小さな関数。登録の検証と定義書の書き出しが同じものを使う。

/**
文字列を名前の順（コードユニットの順）に並べる比較関数
*/
export function byName(left: string, right: string): number {
  if (left < right) return -1
  return left > right ? 1 : 0
}

/**
ツール名の語と、その意味
*/
export interface CommandWord {
  readonly name: string
  readonly meaning: string
  // 読むだけの動詞の印。定義書の検証が、この語のツールに read でない effects を許さない
  readonly readOnly?: true
}

/**
ツール名の動詞の前に置くグループ。利用者が操作する対象。計算のツールは、書く公式の MCP のツールの対象に合わせる
*/
export const COMMAND_GROUPS: readonly CommandWord[] = [
  { name: 'project', meaning: 'プロジェクトとの接続と設定ファイル。ボードの上の Issue には触らない' },
  { name: 'board', meaning: 'ボードの上の Issue の置き場所。設定ファイルは書かない' },
  { name: 'issue', meaning: 'Issue そのもの' },
  { name: 'issue_dependency', meaning: 'Issue の前提（blocked by）' },
  { name: 'issue_comment', meaning: 'Issue のコメント' },
  { name: 'session', meaning: '1 つの Issue の作業の始まりから終わりまで' },
  { name: 'pr', meaning: 'PR そのもの' },
  { name: 'pr_attachment', meaning: 'PR に添付する画像と、画像にする Markdown' },
  { name: 'release', meaning: 'リリース' },
  { name: 'branch', meaning: 'Issue につないだブランチ' },
  { name: 'workflow', meaning: '導入先のリポに置く GitHub Actions のワークフロー' },
  { name: 'app', meaning: '利用者が作成する GitHub App' },
]

/**
ツール名の最後の語に使う動詞の語彙。1 語に 1 つの意味を決める
*/
export const COMMAND_VERBS: readonly CommandWord[] = [
  { name: 'list', meaning: '複数を並べる', readOnly: true },
  { name: 'show', meaning: '1 件を出す', readOnly: true },
  { name: 'get', meaning: '設定の値を出す', readOnly: true },
  { name: 'check', meaning: '次の操作の前に確かめる。公式の MCP で書く値が決まりに合うかを確かめるのにも使う', readOnly: true },
  { name: 'judge', meaning: '作業を始められるかを判定する', readOnly: true },
  { name: 'doctor', meaning: '導入に要る設定がそろっているかを確かめる', readOnly: true },
  { name: 'wait', meaning: '状態が変わるまで待ち、変わった後の状態を出す', readOnly: true },
  { name: 'install', meaning: 'ワークフローをリポに書き出す' },
  { name: 'create', meaning: '新しく作成する' },
  { name: 'render', meaning: 'Markdown を GitHub の描画で HTML のページにする' },
  { name: 'set', meaning: '設定のキーに値を入れる' },
  { name: 'unset', meaning: '設定のキーの値を消す' },
  { name: 'link', meaning: 'リポジトリをプロジェクトにつなぐ' },
  { name: 'activate', meaning: '使うプロジェクトを切り替える' },
  { name: 'start', meaning: '作業を始める' },
  { name: 'finish', meaning: '作業を終えて片付ける' },
  { name: 'restack', meaning: 'スタックしたブランチを、base の新しい位置へスタックし直す' },
]

/**
ツール名の決まりに合わない名前と、その理由
*/
export interface ToolNameViolation {
  readonly name: string
  readonly reason: string
}

function isListed(words: readonly CommandWord[], word: string): boolean {
  return words.some(listed => listed.name === word)
}

/**
ツール名の決まり（`<グループ>_<動詞>` で、最後の語が COMMAND_VERBS、その前が COMMAND_GROUPS にある）に合わない名前を、渡された順で返す。全部が合えば空
*/
export function toolNameViolations(names: readonly string[]): readonly ToolNameViolation[] {
  return names
    .map((name) => {
      const separator = name.lastIndexOf('_')
      const group = separator === -1 ? '' : name.slice(0, separator)
      const verb = name.slice(separator + 1)
      return {
        name,
        reason: [
          ...separator === -1 ? [`has 1 word; a tool name is '<group>_<verb>'`] : [],
          ...separator === -1 || isListed(COMMAND_GROUPS, group) ? [] : [`'${group}' is not a group in COMMAND_GROUPS`],
          ...isListed(COMMAND_VERBS, verb) ? [] : [`'${verb}' is not a verb in COMMAND_VERBS`],
        ].join('; '),
      }
    })
    .filter(violation => violation.reason !== '')
}
