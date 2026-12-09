# エージェントのモデル

w-pr の Step 5 で実装者を起動するときと、計画の Files の作業単位にモデルを書くときに読む。

スキルが起動するエージェントのモデルは、役で決まるものはエージェントの定義に書き、作業の中身で決まるものは計画に書く。
エージェントは、main が最上位のモデルでも、作業に見合うモデルで動く（GitHub Copilot CLI は例外で、セッションのモデルの選択を引き継ぐ。後述）。

## 役割ごとのモデル

| 役 | エージェント | モデル | 設定場所 |
|---|---|---|---|
| 計画のレビュー | w-plan-reviewer | `opus` | 定義の `model` |
| 実装 | w-implementer | 作業単位ごとに `sonnet` か `opus` | 計画の Files の作業単位の表。計画に無いときは定義の `sonnet` |
| w-pr の Step 5 の修正 | w-implementer | 群ごとに `sonnet` か `opus` | Step 5 の割り当て表 |

- w-plan-reviewer は公式文書とソースを読んで判断する役なので、定義の `opus` のまま使う。`Agent` の `model` は省く
- 実装者を起動するかは「サブエージェントの使い方」の「実装と修正を委譲する条件」で決める。このページの基準は実装者を起動した後のモデルの選び方に使う

## 実装者のモデルの基準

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

選んだモデルは `Agent` ツールの `model` に渡す（GitHub Copilot CLI では task ツールの `model` を省く。後述）。

### `fable` に上げるとき

最初に選ぶのは `opus` か `sonnet` にする。
最上位のモデル（`fable`）へは、`opus` の実装者が、最初の実装の後に同じ単位で 2 回直しても linter とテストがパスしないときだけ、その単位のモデルを切り替える。
`fable` を使えない契約・設定なら、どうするかを決定のカードで利用者に聞く。

- `availableModels` が `fable` を許可しないとき、`model: fable` はエラーにならず別のモデルで動く。main は気づけない
- プランによっては、Fable は usage credits に課金される
- その単位のモデルを `fable` へ切り替える前に、利用者の同意を取る
- 実装者を起動した後は、置き換えの警告が出ていないかで、`fable` で動いていることを確かめる
- 計画の作業単位の表と w-pr の割り当て表には最初に選んだモデルを書く。`fable` に切り替えたら、その行のモデルを `fable` に書き換える

## Claude Code で指定どおりにならない条件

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

## GitHub Copilot CLI

GitHub Copilot CLI は `com.github.copilot/agents` の定義を読む。この定義には `model` が無く、エージェントはセッションのモデルの選択を引き継いで起動する。
auto では振り分けで main と別のモデルを使うことがある。

auto で、定義か task ツールの `model` に名前があると、サブエージェントは `400 model_not_supported` で失敗した（1.0.110 と 1.0.112 で観測）。
定義が `opus` でも `inherit` でも、task ツールの `model` が `gpt-6-luna` でも同じになった。
そのため、Copilot CLI で実装者を起動するときは、task ツールの `model` を省く。

Copilot CLI ではこのページのモデルを下限として保証できない。
エージェントを決まったモデルで実行したいときは、`/subagents` でエージェントごとにモデルを選ぶ。auto でもこの選択のとおりに動くかは、未確認。
