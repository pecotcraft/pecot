# サブエージェントの使い方

Step 8 で計画のレビューを、Step 11 で実装をサブエージェントへ引き渡すときに読む。

- [分割の基準](#分割の基準)
- [実装と修正を委譲する条件](#実装と修正を委譲する条件)
- [w-implementer への引き渡し](#w-implementer-への引き渡し)
- [スキルがサブエージェントを起動する箇所](#スキルがサブエージェントを起動する箇所)
- [エージェントのモデル](#エージェントのモデル)

スキルがサブエージェントを起動するかは、Anthropic の指針で決める。

- [Building agents: When to fold subagents into your main agent loop](https://claude.com/resources/articles/building-agents-when-to-fold-subagents-into-your-main-agent-loop)
- [How and when to use subagents in Claude Code](https://claude.com/blog/how-and-when-to-use-subagents-in-claude-code)

## 分割の基準

- 仕事は問題の種類でなくコンテキストで分割する。ほかの部分をほとんど必要とせず、短い結果を返せる単位にする。問題の種類で分割すると、受け渡しのたびに情報が失われる
- 前の出力に依存する、同じデータを触る、またはいつも一緒に呼び出す専門エージェントは、1 つにまとめる
- 小さな作業は main が行う。委譲の手間が利益を上回るため
- 独立した作業は新しいコンテキストで並列に実行し、終わったら捨てる
- 会話の経緯に引きずられない、独立した検証とレビューにサブエージェントを使う

## 実装と修正を委譲する条件

実装と修正は、次のどちらかに該当する作業だけを委譲する。どちらにも該当しなければ、main が行う。

- 独立した作業が 3 つ以上ある
- 調べるのに 10 以上のファイルを読む

w-pr の Step 5 の修正と、w-active の計画の承認の後の実装の引き渡しは、この条件で決める。
レビュー・検証・図は、この条件ではなく、下の表の理由で起動する。
`opus` と `sonnet` の基準（[エージェントのモデル](#エージェントのモデル)）は、作業を委譲した後のモデルの選び方に使う。

## w-implementer への引き渡し

main が、計画の Rules を、独立して実装できる作業単位に分ける。条件に該当する単位は 1 単位を 1 回の `Agent` で起動し、該当しない単位は main が実装する。

```text
Agent ツール:
  name: w-implementer-1
  subagent_type: w-implementer
  model: エージェントのモデルの基準で単位ごとに選んだモデル
  prompt: 単位の対象のファイル、計画の Rules・Questions・Implementation の該当箇所、expected_output
```

- モデルの基準は [エージェントのモデル](#エージェントのモデル) にある
- 独立した単位は w-implementer-2・-3 と、1 つのメッセージで複数の `Agent` を並べて起動する。メッセージを分割すると直列に動く
- 結果は作業が終わったときに通知で main に届く。agent teams が有効で `name` を指定してサブエージェントを起動したときは teammate の idle の通知、ほかは完了の通知で届く。追加の依頼と質問は、main が名前を宛先に `SendMessage` で送る
- w-implementer への指示の範囲は実装と検証までにする
- w-implementer は実装に加えて、影響する範囲の linter とテストがパスしたところで終わり、変えたファイルの一覧と結果を返す
- 並列で動くサブエージェントが同じ worktree に commit すると衝突するため、commit は main だけが行う。main は結果を受けたら自分で commit する

## スキルがサブエージェントを起動する箇所

| 箇所 | エージェント | 適用条件 |
|---|---|---|
| w-active の Step 8 | w-plan-reviewer | 独立したレビュー。計画を、書いた会話の経緯に引きずられずにレビューする。視点は 1 体の中で分割する |
| シナリオのテストの実行（実装の Step、w-pr の Step 5） | なし（main が実行する） | シナリオのテストは計画と実装の文脈で判断が要り、受け渡すと手順だけが渡って決まりが失われる |
| 計画の承認の後の実装、w-pr の Step 5 | w-implementer | 実装と修正を委譲する条件に該当するときだけ起動する。該当しなければ main が実装する |

## エージェントのモデル

スキルが起動するエージェントのモデルは、役で決まるものはエージェントの定義に書き、作業の中身で決まるものは起動のときに選ぶ。
エージェントは、main が最上位のモデルでも、作業に見合うモデルで動く。

### 役割ごとのモデル

| 役 | エージェント | モデル | 設定場所 |
|---|---|---|---|
| 計画のレビュー | w-plan-reviewer | `opus` | 定義の `model` |
| 実装 | w-implementer | 作業単位ごとに `sonnet` か `opus` | `Agent` の `model` |

- w-plan-reviewer は公式文書とソースを読んで判断する役なので、定義の `opus` のまま使う。`Agent` の `model` は省く
- 実装者を起動するかは [実装と修正を委譲する条件](#実装と修正を委譲する条件) で決める。このページの基準は実装者を起動した後のモデルの選び方に使う

### 実装者のモデルの基準

作業単位の中身で選ぶ。

- `opus`: 次のどれかを含む単位
  - 新しいロジック
  - 既存の振る舞いを変える分岐
  - 複数のモジュールにまたがる変更
  - 不具合の原因の特定
- `sonnet`: 次だけの単位
  - 決まった形の置き換え
  - テンプレートと文書の更新
  - 既存の形にならうテストの追加

選んだモデルは `Agent` ツールの `model` に渡す。

#### `fable` に上げるとき

最初に選ぶのは `opus` か `sonnet` にする。
最上位のモデル（`fable`）へは、`opus` の実装者が、最初の実装の後に同じ単位で 2 回直しても linter とテストがパスしないときだけ、その単位のモデルを切り替える。
`fable` を使えない契約・設定なら、どうするかを決定のカードで利用者に聞く。

- `availableModels` が `fable` を許可しないとき、`model: fable` はエラーにならず別のモデルで動く。main は気づけない
- プランによっては、Fable は usage credits に課金される
- その単位のモデルを `fable` へ切り替える前に、利用者の同意を取る
- 実装者を起動した後は、置き換えの警告が出ていないかで、`fable` で動いていることを確かめる
- w-pr の割り当て表には最初に選んだモデルを書く。`fable` に切り替えたら、その行のモデルを `fable` に書き換える

### Claude Code で指定どおりにならない条件

モデルは呼び出しの `model` 引数 → 定義の `model` → 環境変数 `CLAUDE_CODE_SUBAGENT_MODEL` → main のモデルの順で決まる。次のときは指定と違うモデルで動く。

- `CLAUDE_CODE_SUBAGENT_MODEL_FORCE=1` のとき（v2.1.257 以降）。定義と呼び出しの `model` を無視する。全員が、`CLAUDE_CODE_SUBAGENT_MODEL` があればそのモデル、無ければ main のモデルで動く
- 組織の `availableModels` が指定のモデルを許可しないとき。許可されたモデルの中で同じ系統の最新版か、main のモデルに置き換わる。警告が出る
- 提供元によっては、別名が古い版を指すことがある。該当は次のとおり。
  - Claude Platform on AWS（`sonnet`）
  - Amazon Bedrock（`sonnet`）
  - Google Cloud's Agent Platform（`sonnet`）
  - Microsoft Foundry（`opus` と `sonnet`）
- 版を固定するときは `ANTHROPIC_DEFAULT_OPUS_MODEL` / `ANTHROPIC_DEFAULT_SONNET_MODEL` を設定する

次の 2 点にも留意する。

- main が同じ系統（Opus）のとき、別名 `opus` は main と同じ版になる
- mod の `agent.spawn` フックがモデルを決めると、呼び出しの引数より優先する
