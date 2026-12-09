# スライド実装ガイド

アウトラインの承認の後、SKILL.md の Step 3〜5 でスライドを実装するときに読むページ。

## 目次

- [図表作成（1図表 = 1サブエージェント）](#図表作成1図表--1サブエージェント)
- [slides.md にページを事前に登録](#slidesmd-にページを事前に登録)
- [スライド作成（自分で 1 枚ずつ順に作る）](#スライド作成自分で-1-枚ずつ順に作る)
- [スライド固有アセット](#スライド固有アセット)
- [プレビューと出力](#プレビューと出力)

## 図表作成（1図表 = 1サブエージェント）

アウトライン表で図の枠を持つレイアウトを選んだ枚ごとに、スライド作成に先立って図表を作る。

1. 1 図表ずつ、Agent ツールで `v-diagram-creator` エージェントを並列起動する（最大 5 並列）
2. 全エージェントの完了後、出力ファイルの存在を一括で確認する

### サブエージェントのプロンプトに含める情報

| 情報 | 内容 |
|------|------|
| 目的 | 何を伝えるための図か（アウトライン表のメッセージ） |
| 主要要素 | 図に描く要素の全量（アウトライン表の描画内容）。図の文字はこの語だけで書かせる |
| スタイル | 日本語のデッキは `infographic/ja`、英語のデッキは `infographic/en`。AWS・Azure の構成図だけは `aws` / `azure`（`${CLAUDE_PLUGIN_ROOT}/skills/v-drawio/SKILL.md` の Step 1 の表） |
| 表示サイズ | スライドに載せる図。図の外接矩形（線幅を含む）の上限で、これを超えると縮小される。寸法は `slide_theme` の `declaration.drawio.panels` の、選んだレイアウトの値（`width` × `height`） |
| 出力パス | `<プレゼンディレクトリ>/public/slides/diagrams/{filename}.drawio` |
| プレゼンテーションの概要 | タイトル、対象者 |
| 対象スライドの概要 | タイトル・説明内容 |

## slides.md にページを事前に登録

スライドを作り始める前に、`slides.md` に全ページの `src:` エントリを揃え、root frontmatter に `description:` を指定する。pages ファイル本体は未作成でよい。

```yaml
---
theme: <参照するテーマの名前>
title: ...
description: ...   # 全スライドのヘッダーに伝播
---
<!-- markdownlint-disable -->

---
src: ./pages/title-slide.md
---

---
src: ./pages/overview.md
---
```

## スライド作成（自分で 1 枚ずつ順に作る）

スライドはアウトラインの順に自分で 1 枚ずつ作る。サブエージェントには任せない。
スライド番号を正しく書けるよう、目次のスライドは、全スライドの構成が決まった後の最後に作る。
ページは前後のつながりと語の統一で互いに依存するので、前のページで使った語と主張を踏まえて次を書く。

1 枚ごとに、次の順で進める。

1. `pecot-visual` サーバの `slide_page` を呼ぶ。`layout` はアウトライン表のレイアウト名、`dir` はプレゼンディレクトリの絶対パス、`file` は `pages/` 直下のファイル名にする。
   `<プレゼンディレクトリ>/pages/{file}` に、雛形のフロントマターができる
2. 応答の `reference`（レイアウト仕様）と `includes`（`_common` などの共通仕様）を読み切る。
   同じレイアウトの 2 枚目からはすでに読んだ仕様を使う
3. `reference` の `examples` を元に、そのスライドの内容へ差し替える
4. 雛形のファイルを、作った内容で埋める
5. lint の違反を、その場で直す。同じ違反が残らないよう、直してから次のページへ進む

### 記述規則

- スライドは YAML フロントマターだけで書く
- 生成済みの `---` を使い、末尾に改行を 1 つ追加する
- `text_constraints` を遵守する。`max_chars` ぎりぎりまで文字を記載する（HTML タグは数えない。タグを除いた全角換算の文字数で判定される）
- 文面は具体的な事実を短く言い切る。誇張した表現、回りくどい助動詞、同じ助詞の連続、文体の混在は避ける。
  見出しやラベルなどの断片の文には句点を付けない
- `required: true` の Props はすべて設定する
- `best_practices` に従い、`anti_patterns` を避ける
- 図を持つ枚は `v-diagram-creator` が作ったファイルのパスを `xmlSrc` に設定するだけにする。
  例: `/slides/diagrams/workflow-overview.drawio`
- コードと HTML はスライドの価値を大きく左右するので、時間をかけて作り込む
- `slide_page` が失敗の応答を返したら、失敗の内容を利用者に伝える

### ファイル命名

`{英語名}.md` にする（例: `title-slide.md`）。英字で始める（数字で始める `01-title-slide.md` は lint 違反になる）。

## スライド固有アセット

`pecot-visual` サーバの `slide_create`（SKILL.md の Step 1 と同じ）が、次のディレクトリを自動で生成する。ファイルは `slides/` 直下ではなく、必ずサブディレクトリに置く。

```text
public/
  └── slides/
      ├── images/       ← スクリーンショット・写真（src: "/slides/images/xxx.png"）
      ├── diagrams/     ← draw.io図（xmlSrc: "/slides/diagrams/xxx.drawio"）
      └── html/         ← カスタムHTML（iframeContent等で参照）
```

テーマの素材（画像など）はテーマのパッケージから `/theme/<path>` で配られる。`public/` へ写す必要はない。

## プレビューと出力

### プレビュー確認

`pecot-visual` サーバの `slide_dev`（`dir`: プレゼンディレクトリの絶対パス）を呼ぶ。
応答の `url` を返信に書き、ブラウザでプレビューを確認した結果を SKILL.md の Step 4 のとおり決定のカードで聞く。停止は `stop: true` で行う。

### PPTX 変換（任意）

PPTX が必要なときは、`pecot-visual` サーバの `slide_convert`（`project_dir`: プレゼンディレクトリの絶対パス）で生成する。

出力先は `<プレゼンディレクトリ>/pptx/<slides.md の title>.pptx`。title のファイル名に使えない文字は `_` に正規化する。title が無ければ `<basename>.pptx` になる。

差分キャッシュは初期状態で有効で、2 回目以降は未変更スライドの変換をスキップする。変更が想定どおり反映されないときは、`cache: false` を指定して変換する（詳細は SKILL.md の Step 5）。
