# Research: pecot-visual のスキルを MCP サーバーから配信する

2026-12-25 に、公式の仕様・公式の SDK の型定義・このリポジトリのコードを読み、SDK は実際に実行して確認した。

## R1. スキルの手順を返すツールの形

- **Decision**: 読み取り専用のツール `skill_read` を 1 つ追加する。引数は、スキルの名前 `name` と、スキルのディレクトリからの相対パス `path`（省略すると `SKILL.md`）の 2 つにする。3 つのスキルの名前と `description` は、ツールの説明に記載する
- **Rationale**: 未対応クライアントのエージェントが最初から読めるのは、ツールの一覧だけである。ツールの説明にスキルの `description` があれば、エージェントは一覧を取得するツールを呼び出さなくても、依頼に合うスキルを選べる（FR-003）。名前は、既存のツールの `<対象>_<操作>` の規則に従う
- **Alternatives considered**:
  - スキルの一覧を返すツールと、手順を返すツールの 2 つを追加する案（FastMCP Skill Drop の `list_skills` と `read_skill`）。スキルは 3 つだけで説明に収まり、エージェントが一覧のツールを呼び出さないと、スキルの存在を認識できないため採らない
  - スキルごとに 1 つのツールを追加する案。スキルが参照するファイルを読むツールが別に必要になるため採らない
  - MCP の prompts でスキルを配信する案。AWS Quick のデスクトップ版が対応しているかを、公式文書で確認できないため採らない

## R2. スキルのファイルの読み込み

- **Decision**: 公式の SDK `@modelcontextprotocol/server` 2.4.0 の `ext/skills/node` にある `nodeSkillFiles` と `SkillCatalog` を使用する。`skill_read` と Skills Extension の両方の配信に、同じカタログを使用する
- **Rationale**: `skills/` をそのまま読み込めることを確認した。3 つのスキル（11・2・5 ファイル、合計約 192 KB）が警告なしで読み込まれた。スキルの検証と、ディレクトリの外を指すパスの拒否は SDK が実行する（憲章 VIII）
- **Alternatives considered**: ディレクトリの走査と frontmatter の解析を自作する案。SDK と同じ処理を 2 つ保守することになるため採らない

## R3. スキルのパッケージへの追加

- **Decision**: `publish-mcp-dist.sh` の `git archive` の対象に `plugins/pecot-visual/skills` を追加する。サーバーは `resolvePluginRoot()` を起点に `skills/` を読む
- **Rationale**: 現在の `@pecot/visual-mcp` は `skills/` を含まない。`git archive HEAD` でリリースの commit から取り出すので、ツールとスキルのバージョンが必ず一致する（FR-004・SC-003）。`resolvePluginRoot()` は、プラグインでもパッケージでも同じ相対位置を返す
- **Alternatives considered**: 起動時に GitHub からスキルを取得する案。FR-004 がこの方法を禁止しているため採らない

## R4. プラグインを導入した環境での重複の防止

- **Decision**: 環境変数 `PECOTV_SKILLS` が `off` のとき、MCP サーバーは `skill_read` も Skills Extension も提供しない。プラグインの `.mcp.json` の `env` に `PECOTV_SKILLS=off` を設定する。環境変数が無ければ配信する
- **Rationale**:
  - 既定で配信すると、AWS Quick の利用者は設定を追加せずに済む
  - `.mcp.json` は公開済みのバージョンを固定で起動する。環境変数を知らない古いバージョンは無視するだけなので、リリースの前後のどちらでも、サーバーを起動できる
- **Alternatives considered**:
  - 起動の引数で配信の有無を指定する案。環境変数でも同じことができ、既存の動作の切り替えも `PECOTV_` の環境変数を使用しているため採らない
  - Claude Code が渡す `CLAUDE_PLUGIN_ROOT` の有無で配信するかを判定する案。明示した設定ではなく、クライアントの動作に依存するため採らない

## R5. 図を作成する手順の置き場所

- **Decision**: `agents/v-diagram-creator.md` にある作成の手順を、`skills/v-drawio/references/diagram-creation.md` に移動する。エージェントの定義には、役割と報告の形式と、このファイルを読む指示だけを記載する。v-drawio と v-slidev は、v-diagram-creator を起動できないときに、エージェント自身がこのファイルの手順で図を作成するよう記載する
- **Rationale**: Skills Extension と `skill_read` が配信するのはスキルのディレクトリの中だけで、エージェントの定義は届かない。手順を 1 か所に記載すると、サブエージェントの有無にかかわらず同じ手順になる（FR-005）
- **Alternatives considered**: 同じ手順をスキルにも記載する案。2 か所の内容が一致しなくなるおそれがあるため採らない

## R6. アイコンの名前

- **Decision**: アイコンの名前を分類ごとに記載した `skills/v-drawio/references/icons.md` を追加する。手順の `ls "${CLAUDE_PLUGIN_ROOT}/assets/drawio-icons/"` は、このファイルを読む指示に置き換える。ファイルの内容と `assets/drawio-icons/` の一致は、テストで確認する
- **Rationale**: 必要なのは名前だけで、SVG は `drawio_create` がパッケージの中から解決する。名前は約 2,000 個、合計約 28 KB で、既存の最大の参照ファイル（29 KB）と同じ程度に収まる。スキルの中のファイルなので、2 つの配信の方法のどちらでも読める（FR-007）
- **Alternatives considered**:
  - アイコンの一覧を返すツールを追加する案。スキルのファイルで足りるため採らない
  - パッケージの中の絶対パスを案内する案。AWS Quick のデスクトップ版が読めるファイルは、利用者が許可したフォルダーの中だけなので採らない

- **ほかのファイル**: スキルが使用するすべてのファイルの扱いは、[contracts/skill-resources.md](contracts/skill-resources.md) に記載する。アイコンのほかに、`${CLAUDE_PLUGIN_ROOT}` を使用した参照、`ls` によるサンプルの検索、エラーが案内する `THEME.md` も変更する

## R7. スライドの検査

- **Decision**: v-slidev の手順に、プレビューの前に `slide_lint` を実行し、違反が無くなるまで修正する手順を追加する。`references/*.yaml` を編集したときは、`file_validate` を実行する。この手順は、フックの有無に関係なく実行する
- **Rationale**: 違反が無いときはフックの出力も無いので、エージェントはフックが動作しているかを判断できない。常に実行すれば、判断が不要になる。`slide_lint` と `file_validate` は、すでに MCP のツールとして公開している
- **Alternatives considered**: フックが無いときだけ検査を実行する案。上の理由で判断できないため採らない

## R8. 決定のカードを表示できないクライアントでの質問

- **Decision**: v-drawio と v-slidev の「利用者に聞く」の節に、決定のカードを表示するツールが無いときは、同じ質問と選択肢をメッセージに記載して、答えを待つことを追加する
- **Rationale**: 現在の手順は「決定のカードだけで聞く」と定めているため、カードの無いクライアントでは質問できない（FR-009）
- **Alternatives considered**: 質問せずに推奨の案で進める案。利用者が選ぶ機会が無くなるため採らない

## R9. Skills Extension での配信

- **Decision**: SDK のカタログの `attach(server)` を、接続の前に呼び出す。`skills/list`・`skills/get`・`resources/read` は SDK が応答する
- **Rationale**: 標準の実装をそのまま使用する（憲章 IV・VIII）。標準入出力で接続し、`skills/list` と `resources/read` が 3 つのスキルとファイルの内容を返すことを確認した
- **注意点**: `attach` は `@experimental` で、SDK のマイナーバージョンで変わることがある。SDK の更新の PR では、システムテストで検出する

## R10. 確認の方法

- **Decision**: 次の 3 つの方法で確認する

  | 対象 | 方法 |
  |---|---|
  | `skill_read`・Skills Extension・重複の防止 | `.feature` の Rule のシナリオ。build したサーバーを標準入出力で起動する |
  | スキルの文書 | プラグインを導入せず、MCP サーバーだけを設定した子の Claude Code（`claude -p`）で、図とスライドを作成する |
  | AWS Quick のデスクトップ版 | パッケージを公開した後に、利用者が自分の端末で確認する |

- **Rationale**: Claude Code の文書によると、MCP から届くスキルは `claude -p` の対象外である。そのため `claude -p` は、未対応クライアントと同じ条件になる。AWS Quick のデスクトップ版は、クラウドの環境から操作できない

## 未確認の点

次の 3 つは公式文書で確認できない。パッケージを公開した後に、実機で確認する。設計はどれにも依存しない。

- AWS Quick のデスクトップ版のエージェントが、作成した PNG を画像として読めるか。読めないときは、図の崩れをエージェントが確認できないので、利用者が確認する
- AWS Quick のデスクトップ版の MCP サーバーが、エージェントに許可されたフォルダーにファイルを書き出せるか
- AWS Quick のデスクトップ版の、ツールの説明と結果の長さの上限
