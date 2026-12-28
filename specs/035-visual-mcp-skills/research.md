# Research: pecot-visual のスキルを MCP サーバーから配信する

2026-12-25 に、公式の仕様・公式の SDK の型定義・このリポジトリのコードを読み、SDK は実際に実行して確認した。

## R1. スキルのファイルの提供

- **Decision**: スキルのすべてのファイルを、MCP の標準の Resources で提供する。URI は Skills Extension の仕様の `skill://<スキルの名前>/<相対パス>` にする。
  サーバーは `resources` の capability を宣言し、`resources/list`・`resources/templates/list`・`resources/read` に応答する
- **Rationale**: [MCP の仕様](https://modelcontextprotocol.io/specification/2026-07-28/server/resources)は、サーバーがファイルをクライアントに提供する方法として Resources を定めている。Skills Extension も、スキルのファイルを Resources で提供する。
  独自の形式を作らない（憲章 IV）
- **Alternatives considered**: スキルの名前と相対パスを引数にする独自のツールだけで提供する案。この計画の最初の案だったが、標準にある Resources と同じ役割の形式を独自に作ることになるため採らない

## R1-2. `skill_read`

- **Decision**: 読み取り専用のツール `skill_read` を 1 つ追加する。引数は Resources の `uri` だけにし、結果は `resources/read` と同じ `contents`（`uri`・`mimeType`・`text`）にする。
  `SKILL.md` を読み出したときは、そのスキルのほかのファイルを `resource_link` でも返す。ツールの説明に、3 つのスキルの `SKILL.md` の URI と `description` を記載する
- **Rationale**: 仕様は、Resources をクライアントのアプリケーションが扱う機能と定めていて、エージェントが読めることは保証していない。
  AWS Quick の公式文書
  （[MCP integration](https://docs.aws.amazon.com/quick/latest/userguide/mcp-integration.html)・[Local connectors](https://docs.aws.amazon.com/quick/latest/userguide/local-connectors.html)）に記載があるのはツールだけで、
  Resources への対応は確認できない。利用者は、実機の確認を待たずにツールを作ることを選んだ。同じ URI と同じ応答の形にすると、ツールは Resources を読む別の入口になり、独自の形式を定義しない
- **Alternatives considered**:
  - Resources だけを提供する案。AWS Quick が対応していないと、スキルを使用できないため採らない
  - 結果の `content` に、埋め込みリソース（`type: resource`）でファイルを返す案。ツールの結果を `structuredContent` と同じ内容の JSON のテキストで返す共通の Rule に合わず、テキスト以外の `content` を AWS Quick がエージェントに渡すかも確認できないため採らない
  - スキルの一覧を返すツールを追加する案。スキルは 3 つだけで、ツールの説明に収まるため採らない

## R2. スキルのファイルの読み込み

- **Decision**: 公式の SDK `@modelcontextprotocol/server` 2.6.0 の `ext/skills/node` にある `nodeSkillFiles` と `SkillCatalog` を使用する。`skill_read` と Skills Extension の両方の配信に、同じカタログを使用する
- **Rationale**: `skills/` をそのまま読み込めることを確認した。3 つのスキル（11・2・5 ファイル、合計約 192 KB）が警告なしで読み込まれた。スキルの検証と、ディレクトリの外を指すパスの拒否は SDK が実行する（憲章 VIII）
- **Alternatives considered**: ディレクトリの走査と frontmatter の解析を自作する案。SDK と同じ処理を 2 つ保守することになるため採らない

## R3. スキルのパッケージへの追加

- **Decision**: `publish-mcp-dist.sh` の `git archive` の対象に `plugins/pecot-visual/skills` を追加する。サーバーは `resolvePluginRoot()` を起点に `skills/` を読む
- **Rationale**: 現在の `@pecot/visual-mcp` は `skills/` を含まない。`git archive HEAD` でリリースの commit から取り出すので、ツールとスキルのバージョンが必ず一致する（FR-004・SC-003）。`resolvePluginRoot()` は、プラグインでもパッケージでも同じ相対位置を返す
- **Alternatives considered**: 起動時に GitHub からスキルを取得する案。FR-004 がこの方法を禁止しているため採らない

## R4. プラグインを導入した環境での重複の防止

- **Decision**: 環境変数 `PECOTV_SKILLS` が `off` のとき、MCP サーバーはスキルの Resources・Skills Extension・`skill_read` のどれも提供しない。プラグインの `.mcp.json` の `env` に `PECOTV_SKILLS=off` を設定する。環境変数が無ければ配信する
- **Rationale**:
  - 既定で配信すると、AWS Quick の利用者は設定を追加せずに済む
  - `.mcp.json` は公開済みのバージョンを固定で起動する。環境変数を知らない古いバージョンは無視するだけなので、リリースの前後のどちらでも、サーバーを起動できる
  - スキルの配信と `PECOTV_SKILLS` は、同じ Phase 1 の PR で追加する。環境変数を知らないバージョンはスキルも配信しないので、`.mcp.json` のバージョンが上がる前も、同じスキルは重複しない（FR-008）
- **Alternatives considered**:
  - 起動の引数で配信の有無を指定する案。環境変数でも同じことができ、既存の動作の切り替えも `PECOTV_` の環境変数を使用しているため採らない
  - Claude Code が渡す `CLAUDE_PLUGIN_ROOT` の有無で配信するかを判定する案。明示した設定ではなく、クライアントの動作に依存するため採らない

## R5. 図を作成する手順

- **Decision**: サブエージェント v-diagram-creator を廃止する。`agents/v-diagram-creator.md` の手順のうち、図の作成に必要なものを `skills/v-drawio/SKILL.md` に移動し、エージェント自身が図を作成する。
  v-slidev は、図の枠があるページごとに、v-drawio スキルの手順で図を作成するよう記載する。スライドに添える図も 1 つだけ作成し、4 つの案は作成しない
- **Rationale**:
  - Skills Extension と `skill_read` が配信するのはスキルのディレクトリの中だけで、エージェントの定義は届かない。サブエージェントを廃止すると、どのクライアントでも同じ手順になる（FR-005）
  - [Claude の公式の案内](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-opus-5)は、サブエージェントの使用を、独立していて並行して実行できる大きな作業に限定するよう勧めている。1 つの図の作成はそのような作業ではない
  - 利用者がサブエージェントへの委譲を古いと評価し、サブエージェントの廃止と、図の案を 1 つにすることを承認した（2026-12-26）
- **Alternatives considered**: サブエージェントがあるときだけ使用する案。手順が 2 通りになり、クライアントによって結果が変わるため採らない

## R6. アイコンの検索

- **Decision**: 図形を検索する読み取り専用のツール `drawio_search` を追加する。検索の対象は draw.io の AWS と Azure の図形と、`assets/drawio-icons/` の線画のアイコンにする。
  AWS と Azure の図形の一覧は、[draw.io のソースコード](https://github.com/jgraph/drawio)の `Sidebar-AWS4.js` と `Sidebar-Azure2.js` から、スクリプトで作成して `assets/drawio-shapes/` に保存する。
  スキルの手で記載したサービスの一覧（AWS の表と Azure の `ICONS.md`）は削除する
- **Rationale**:
  - 検索してから図形を使用する方法は、draw.io の[公式の MCP サーバー](https://github.com/jgraph/drawio-mcp)の `search_shapes` と同じである
  - 2 つのファイルを Node.js で実行し、AWS 960 個・Azure 773 個の図形を style の文字列とともに取り出せることを、draw.io 33.0.9 で確認した。Bedrock と Bedrock AgentCore も含まれる
  - 線画のアイコンも同じツールで検索できるので、名前の一覧のファイルを追加しなくても、プラグインのディレクトリを読めないクライアントで選択できる（FR-007）
  - draw.io のソースコードのライセンスは Apache License 2.0 で、このリポジトリの MIT License のパッケージに、著作権の表示を付けて含められる。
    アイコンと図形には、Atlassian の製品とマーケットプレイスでの使用を禁止する条件がある
    （[draw.io の stencils/LICENSE](https://github.com/jgraph/drawio/blob/v33.0.9/src/main/webapp/stencils/LICENSE)）。この条件とライセンスの文を `assets/drawio-shapes/LICENSE` に記載する
- **更新の方法**: `cli/bin/generate-drawio-shapes.ts` に draw.io のバージョンを指定して実行する。作成に使用したバージョンを一覧のファイルに記載する
- **Alternatives considered**:
  - draw.io の公式の MCP サーバーも利用者に追加してもらう案。pecot-visual の MCP サーバーを追加するだけで使用できるという目的に反するため採らない
  - 公式の MCP サーバーの `search-index.json` をパッケージに含める案。ライセンスが AGPL-3.0 で、MIT License のパッケージに含められないため採らない
  - `drawio_search` が、検索のたびに draw.io の公式の MCP サーバーへ問い合わせる案。検索の語が外部に送信されるうえに、外部のサービスが停止すると構成図を作成できなくなるため採らない
  - 線画のアイコンの名前を `references/icons.md` に記載する案。約 28 KB の一覧をエージェントが毎回読むことになるため採らない

ほかのファイルの扱いは [contracts/skill-resources.md](contracts/skill-resources.md) に記載する。`${CLAUDE_PLUGIN_ROOT}` を使用した参照、`ls` によるサンプルの検索、エラーが案内する `THEME.md` も変更する

## R7. スライドの検査

- **Decision**: v-slidev の手順に、プレビューの前に `slide_lint` を実行し、違反が無くなるまで修正する手順を追加する。`references/*.yaml` を編集したときは、`file_validate` を実行する。この手順は、フックの有無に関係なく実行する
- **Rationale**: 違反が無いときはフックの出力も無いので、エージェントはフックが動作しているかを判断できない。常に実行すれば、判断が不要になる。`slide_lint` と `file_validate` は、すでに MCP のツールとして公開している
- **Alternatives considered**: フックが無いときだけ検査を実行する案。上の理由で判断できないため採らない

## R8. 決定のカードを表示できないクライアントでの質問

- **Decision**: v-slidev の「利用者に聞く」の節に、決定のカードを表示するツールが無いときは、同じ質問と選択肢をメッセージに記載して、答えを待つことを追加する
- **Rationale**: 現在の手順は「決定のカードだけで聞く」と定めているため、カードの無いクライアントでは質問できない（FR-009）
- **v-drawio**: 質問は 4 つの案からの選択だけなので、案を 1 つにすると質問が無くなる。v-drawio の「利用者に聞く」の節は削除する
- **Alternatives considered**: 質問せずに推奨の案で進める案。利用者が選ぶ機会が無くなるため採らない

## R9. Skills Extension での配信

- **Decision**: SDK のカタログを、`McpServer` の `extensions` に指定する。R1 の Resources と、`skills/list`・`skills/get` に、SDK が応答する。どちらも Phase 1 で追加する
- **Rationale**: カタログは Resources と Skills Extension を同時に登録するので、フェーズを分けると、SDK の処理の一部だけを自作することになる（憲章 VIII）。標準入出力で接続し、次のことを確認した
  - `resources/list` が、3 つのスキルの `SKILL.md` を返す
  - `resources/templates/list` が、`skill://{+path}` を返す
  - `resources/read` が、`references/` の下の Markdown と `.drawio` の内容をテキストで返す
  - 存在しない URI には、仕様のとおりエラーコード `-32602` を返す
- **注意点**: `extensions` は試験的な機能で、SDK のマイナーバージョンで変わることがある。SDK の更新の PR では、シナリオのテストで検出する
- **Alternatives considered**: `attach(server)` を接続の前に呼び出す案。SDK の 2.6.0 が非推奨にし、`extensions` を後継の方法にしたため採らない

## R10. 確認の方法

- **Decision**: 次の 3 つの方法で確認する

  | 対象 | 方法 |
  |---|---|
  | Resources・Skills Extension・`skill_read`・重複の防止 | `.feature` の Rule のシナリオ。build したサーバーを標準入出力で起動する |
  | スキルの文書 | プラグインを導入せず、MCP サーバーだけを設定した子の Claude Code（`claude -p`）で、図とスライドを作成する |
  | AWS Quick のデスクトップ版 | パッケージを公開した後に、利用者が自分の端末で確認する |

- **Rationale**: Claude Code の文書によると、MCP から届くスキルは `claude -p` の対象外である。そのため `claude -p` は、未対応クライアントと同じ条件になる。AWS Quick のデスクトップ版は、クラウドの環境から操作できない

## R11. AWS の図形の現状

- **確認の方法**: `skills/v-drawio/references/architecture/aws/DESIGN.md` の値を、draw.io 33.0.9 の `Sidebar-AWS4.js` と比べた

  | 対象 | 現在の値 | draw.io の値 |
  |---|---|---|
  | データベース（Aurora） | `#3B48CC` | `#C925D1` |
  | ストレージ（S3 のバケット） | `#3F8624` | `#7AA116` |
  | VPC | `group_vpc`・`#248814` | `group_vpc2`・`#8C4FFF` |
  | Public subnet | `#248814`・塗り `#E9F3E6` | `#7AA116`・塗り `#F2F6E8` |
  | Private subnet | `#147EBA`・塗り `#E6F2F8` | `#00A4A6`・塗り `#E6F6F7` |

- **Decision**: AWS の `DESIGN.md` に、サービスの色と枠の色を記載しない。`drawio_search` の結果の style に書体の指定だけを追加して使用し、`DESIGN.md` には書体・大きさ・配置・線の決まりだけを記載する
- **Rationale**: 値を記載すると、draw.io の図形が変わるたびに一致しなくなる

## R12. 重複した説明

- **Decision**: 次のとおりに 1 か所にまとめる

  | 説明 | 現在の場所 | 変更後の場所 |
  |---|---|---|
  | `drawio_create` と `drawio_export` の引数・失敗への対応・書体 | v-drawio の `SKILL.md`・`drawio-export.md`・v-diagram-creator | `drawio-export.md` |
  | インフォグラフィックのデザイン | `infographic/ja` と `infographic/en`。名前と説明の行のほかは同じ | `infographic/DESIGN.md`。ラベルの言語は、依頼とスライドの言語に合わせる |
  | プレビューと PPTX 変換の手順 | v-slidev の `SKILL.md`・`implementation-guide.md` | `SKILL.md` |
  | 利用者への質問の方法 | v-drawio と v-slidev | v-slidev だけ |

- **Rationale**: 一方だけを修正すると、2 か所の内容が一致しなくなる

## R13. 作業に使用しない説明と、強調の表現

- **Decision**: 次の説明を削除する
  - `evidence-spec.md` の、CLI の終了コード、呼び出しでは返らないエラー、`evidence_create` が決める注釈の枠の寸法
  - v-drawio の、PNG と HTML の内部の形式の説明。ただし、HTML を読み込まない決まりは残す
  - 「全力で」「最高品質」などの強調
  - 同じ PNG の 2 回目の確認
- **Rationale**: Claude の公式の案内は、[スキルに Claude がすでに知っていることを記載しない](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices)よう勧め、
  [強い強調と過剰な確認の指示を減らす](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices)よう勧めている
- **出力先のディレクトリ**: `drawio_create` は出力先のディレクトリを作成するが、`evidence_create` は作成しない。`evidence_create` も作成するように変更し、v-evidence の `mkdir -p` の手順を削除する

## 未確認の点

次の 4 つは公式文書で確認できない。パッケージを公開した後に、実機で確認する。設計はどれにも依存しない。

- AWS Quick のデスクトップ版が、MCP の Resources に対応しているか
- AWS Quick のデスクトップ版のエージェントが、作成した PNG を画像として読めるか。読めないときは、図の崩れをエージェントが確認できないので、利用者が確認する
- AWS Quick のデスクトップ版の MCP サーバーが、エージェントに許可されたフォルダーにファイルを書き出せるか
- AWS Quick のデスクトップ版の、ツールの説明と結果の長さの上限
