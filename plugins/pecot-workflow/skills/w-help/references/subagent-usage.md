# サブエージェントの使い方

w-active の Step 12 で実装を、w-pr の Step 5 で修正をサブエージェントへ引き渡すときに読む。

スキルがサブエージェントを起動するかは、Anthropic の指針で決める。実装と修正を委譲する条件と、サブエージェントを起動する箇所ごとの理由は、このページに書く。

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
`opus` と `sonnet` の基準（「エージェントのモデル」）は、作業を委譲した後のモデルの選び方に使う。

## w-implementer への引き渡し

計画の Files の作業単位の表から、条件に該当する単位を抽出し、1 単位を 1 回の `Agent` で起動する。条件に該当しない単位は main が実装する。

```text
Agent ツール:
  name: w-implementer-1（計画の表の名前に合わせる）
  subagent_type: w-implementer
  model: 計画が単位に付けたモデル。付いていなければ sonnet
  prompt: 計画の、その単位の指示・対象のファイル・expected_output をそのまま貼る
```

- モデルの基準は「エージェントのモデル」にある。GitHub Copilot CLI では `model` を省く。auto のままモデル名を渡すと `400 model_not_supported` で失敗する
- 独立した単位は w-implementer-2・-3 と、1 つのメッセージで複数の `Agent` を並べて起動する。メッセージを分割すると直列に動く
- 結果は作業が終わったときに通知で main に届く。agent teams が有効で `name` を指定してサブエージェントを起動したときは teammate の idle の通知、ほかは完了の通知で届く。追加の依頼と質問は、main が名前を宛先に `SendMessage` で送る
- w-implementer への指示の範囲は実装と検証までにする
- w-implementer は実装に加えて、影響する範囲の linter とテストがパスしたところで終わり、変えたファイルの一覧と結果を返す
- 並列で動くサブエージェントが同じ worktree に commit すると衝突するため、commit は main だけが行う。main は結果を受けたら自分で commit する

## スキルがサブエージェントを起動する箇所

| 箇所 | エージェント | 適用条件 |
|---|---|---|
| w-active の Step 9 | w-plan-reviewer | 独立したレビュー。計画を、書いた会話の経緯に引きずられずにレビューする。視点は 1 体の中で分割する |
| w-review の Step 2 | なし（main がレビューする） | レビューの材料（PR の本文・diff・Issue）は Step 1 で main が読み終えており、サブエージェントに分割して任せる作業の文脈が無い |
| CUJ のテストの実行（実装の Step、w-pr の Step 5） | なし（main が実行する） | CUJ のテストは計画と実装の文脈で判断が要り、受け渡すと手順だけが渡って決まりが失われる。実行の仕方は「CUJ の流し方」 |
| 計画の承認の後の実装、w-pr の Step 5 | w-implementer | 実装と修正を委譲する条件に該当するときだけ起動する。該当しなければ main が実装する |
| pecot-visual の v-drawio・v-slidev の図 | v-diagram-creator | XML とスタイル参照を大量に読み書きし、返すのはファイルのパスだけ |
| pecot-visual の v-slidev のページ | なし（main が作る） | ページは目次・前後のつながり・語の統一で互いに依存する。同じレイアウトの仕様は 1 回読めば足りる |
