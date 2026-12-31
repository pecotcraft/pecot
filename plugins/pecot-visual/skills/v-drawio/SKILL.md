---
name: v-drawio
description: |
  draw.io のダイアグラムを生成し、ブラウザで直接開ける URL を書き出したファイルと、PDF のファイルとして出力します。
  Use when the user wants a diagram — AWS (aws4) / Azure (azure2) architecture, infographic, comparison, dashboard, timeline, poster/report visual. Triggers: "draw.io", "構成図", "アーキテクチャ図", "ポスター", "可視化", "障害分析".
  Do NOT use for slide decks (use v-slidev) or screenshot evidence xlsx (use v-evidence).
when_to_use: "構成図や図解を作りたい、ポスターやインフォグラフィックにしたい、draw.io で描きたい"
argument-hint: "[図の内容]"
---

# draw.io のダイアグラム

**スタイルと出力先の決定→`.drawio` の作成→書き出しと PNG の確認→PDF の書き出し→結果の報告。**

利用者が図の作成を依頼したときと、ほかのスキルの手順で図を作成するときに使う。図のファイルのパスを利用者に報告したら完了する。

## 手順

依頼された図ごとに、案を 1 つ作成する。図が複数あるときは、1 つの図で Step 1 から Step 4 までを完了してから、次の図に進む。

### Step 1: スタイルと出力先の決定

図の用途から、次の表のスタイルを 1 つ選ぶ。

| スタイル名 | 用途 | 設計仕様（DESIGN.md） |
|-----------|------|-------------|
| `aws` | AWS の構成図 | [AWS Architecture](references/architecture/aws/DESIGN.md) |
| `azure` | Azure の構成図 | [Azure Architecture](references/architecture/azure/DESIGN.md) |
| `infographic` | スライドや発表に添える図と、担当の分担が依頼に無い処理の流れの図。ラベルは、依頼の文かスライドの言語で記述する | [Presentation Infographic](references/infographic/DESIGN.md) |
| `poster/general` | ポスター・報告書の一枚絵で、レイアウトの指定が無いもの | [Poster / Report Design System（日本語）](references/poster/general/DESIGN.md) |
| `poster/swimlane-flow` | 担当ごとの分担が依頼にある処理の流れの図 | [Poster / Swimlane Flow（日本語）](references/poster/swimlane-flow/DESIGN.md) |

出力先ディレクトリは、利用者が図のファイルを開ける場所にするため、次の表の上の行から順に当てはめて決める。

| 状況 | 出力先ディレクトリ |
|---|---|
| 利用者か、呼び出し元のスキルが、出力先を指定した | 指定されたパス |
| プロジェクトのディレクトリがある | `<project_root>/.pecotv/work/drawio/`。`.pecotv/.gitignore` が無ければ、`drawio_create` が作成し、`.pecotv/` のファイルを git の管理の対象から外す |
| プロジェクトのディレクトリが存在しないが、利用を許可されたフォルダーを特定できる | 許可されたフォルダーの直下 |
| プロジェクトのディレクトリが存在せず、利用を許可されたフォルダーも特定できない | 図の作成に進まず、「図のファイルを保存するフォルダーのパスを教えてください。」の 1 文だけを返信し、利用者の返信を待つ |

`<project_root>` は、作業ディレクトリを含む Git リポジトリのルートにする。作業ディレクトリが Git リポジトリの外にあれば、作業ディレクトリにする。
利用者が図のファイルを 1 か所で探せるよう、サブディレクトリではなく、`<project_root>` の `.pecotv/` に保存する。
`.pecotv/.gitignore` の作成は `drawio_create` に任せ、Claude はこのファイルを作成・変更しない。

作業ディレクトリがプロジェクトのディレクトリではないときは、書き込めても出力先の候補にしない。アプリの内部のディレクトリに作成すると、利用者が図のファイルを見つけられない。

### Step 2: `.drawio` の作成

1. Step 1 で選んだスタイルの DESIGN.md と、[XML の基本構造](references/xml-structure.md) を読む
2. [draw.io の書き出しの決まり](references/drawio-export.md) の「書体と文字サイズ」に従い、図の書体と文字サイズを決める
3. 図に使う図形とアイコンを、`pecot-visual` サーバの `drawio_search` で検索する
   - AWS と Azure のサービスは DESIGN.md の「Components」に従って検索し、結果の `style` を使用する
   - ほかのアイコンは `library` に `icon` を指定して検索し、[draw.io の書き出しの決まり](references/drawio-export.md) の「アイコンの参照」のとおりに記述する
4. XML を、ファイルを書き込むツール（Claude Code では `Write`）で `<出力先ディレクトリ>/<name>.drawio` に書き出す

図に描く要素とラベルの語は、利用者の依頼の文と、依頼で指定された資料に出てきたものだけにする。
XML を書く前に要素を書き出し、依頼に無いもの（経由するサービス、VPC などの境界、担当、補足の文、数値）を除く。依頼に無いものを描くと、読み手が事実と受け取る。
依頼に経路の指定が無いときは、依頼された要素どうしを 1 本の線で直接つなぐ。中継に使うサービスを図に追加せず、Step 5 の報告で候補として案内する。
構成や流れの提案を依頼されたときは、提案した要素を描いてよい。

### Step 3: 書き出しと PNG の確認

1. `pecot-visual` サーバの `drawio_create` を呼び、表示用 HTML と PNG を書き出す。引数と、エラーか警告が返ったときの修正方法は、[draw.io の書き出しの決まり](references/drawio-export.md) にある
2. PNG（`<name>.drawio.png`）を、画像を閲覧するツール（Claude Code では `Read`）で開き、次の点を確認する
   - 図形・線・矢じり・ラベルが図の枠の中に収まっている
   - 図形・線・ラベルが重ならず、すべての文字を読める
   - 文字と図形の枠の間に余白があり、文が単語や文節の途中で折り返していない
   - 線が途中で不要に折れず、流れが左から右に進んでいる
   - 分岐の条件のラベルが、分かれた後の線のそばにあり、どちらの線の条件か分かる
   - 境界の中の余白が左右と上下でそろい、広い空白が残っていない
   - 依頼された要素とつながりがすべて図にあり、依頼に無い要素が図に無い
3. 当てはまらない点があれば、`.drawio` を修正して 1 からやり直す

確認には PNG を使う。表示用 HTML は長い URL だけのファイルで、開くと文脈を消費する。

### Step 4: PDF の書き出し

PNG の確認が済んだ `.drawio` を、`pecot-visual` サーバの `drawio_export` に渡し、SVG と PDF を書き出す。引数と、失敗したときの扱いは、[draw.io の書き出しの決まり](references/drawio-export.md) の「PDF の書き出し」にある。

### Step 5: 結果の報告

次を返信で報告し、作業を完了する。

- 表示用 HTML の絶対パス。ブラウザで開くと、draw.io で図を編集できることも伝える
- PDF の絶対パス。PDF を書き出せなかったときは、その理由と、エラーか警告の文にある対処の方法
- 読み込めなかったテーマの書体の名前と、代わりの書体で文字の収まりを確認したこと。`drawio_create` が書体の警告を返した場合だけ報告する
- 図形が draw.io に無く、四角形で描画したサービスの名前。該当するサービスがある場合だけ報告する
- 図に追加しなかった中継のサービスの候補。経路の指定が依頼に無い場合だけ報告する

利用者が報告の後に図の修正を依頼したら、`.drawio` を修正し、Step 3 からやり直す。
