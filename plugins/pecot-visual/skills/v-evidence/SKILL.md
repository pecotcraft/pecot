---
name: v-evidence
description: |
  スクリーンショット画像を統一フォーマットの作業エビデンス xlsx にまとめます。
  Use when the user has screenshots and wants them compiled into an evidence workbook — takes the images the user points to, decides the title, captions, order, and annotations the request leaves out, then generates the xlsx and reports it. Triggers: "エビデンス作成", "エビデンスxlsx", "スクリーンショットをxlsxに", "作業証跡".
  Do NOT use for diagrams (use v-drawio) or slide decks (use v-slidev).
when_to_use: "作業の証跡を残したい、スクリーンショットをエビデンス表にまとめたい"
argument-hint: "[画像のパス]"
---

# 作業エビデンスの xlsx

**項目の収集→注記座標の解決→仕様 JSON の組み立てと xlsx の生成→結果の報告。**

利用者が用意したスクリーンショット画像を、通し番号・キャプション・注記つきの統一フォーマット xlsx にまとめる場面で使う。依頼に無い項目は既定の値で決め、生成パス・項目数・除外された画像を利用者に報告したら完了する。
スクリーンショットの撮影・取得はこのスキルの範囲に含めない。画像は利用者が用意したものを受け取る。

エビデンスの各項目は、見出しに確認する内容を一行で記述し、確認結果を画像と赤枠と注釈で説明する。操作だけを撮った画像でも、見出しには操作でなく、その工程の確認の内容を記述する。見出しはキャプション（`caption`）、赤枠は強調（`highlight`）、注釈は吹き出し（`callout`）に対応する。

## 手順

書式の詳細（全フィールド・記入例・座標の換算・エラーの対応表）は、[EvidenceSpec 書式リファレンス](references/evidence-spec.md) にある。

### Step 1: 項目の収集

項目は指示から集め、指示に無い項目は次の表のとおりに決める。仕様 JSON（EvidenceSpec）は、スキルが組み立てる。

| 収集項目 | 未指定時の扱い |
|---|---|
| 画像群（フォルダ指定またはファイル列挙） | 必須。指示に無ければ、「エビデンスにする画像（PNG か JPEG）のフォルダかファイルのパスを教えてください。」の 1 文だけを返信し、利用者の返信を待つ |
| タイトル | 必須。指示に無ければ、依頼の文と画像の内容からスキルが決める（空文字は検証エラーになる） |
| 作成日 | 当日の日付（`YYYY-MM-DD`）を既定にする |
| 各画像のキャプション | 画像を `Read` で閲覧し、スキルがその工程の確認の内容を記述する |
| 並び順 | ファイル名の自然順で `items` を構成する。ゼロ埋めの有無が混在していても自然順にする |
| 追加ヘッダー（作成者・環境など） | `extraHeaders` を省略する |
| 注記（吹き出し、強調、矢印） | 画像を `Read` で閲覧し、確認結果を赤枠（`highlight`）と注釈（`callout`）で説明する |
| SQL や操作のコマンド | 画像の工程で実行した SQL やコマンドを、その画像の項目の `command` に記述する。利用者がスレッドに記載したものは、改行も含めてスレッドの文のまま記述する。Claude が実行したものは、実行に使った文字列のまま、確認のために足した部分（標準エラーのリダイレクト・終了コードの表示など）も除かずに記述する。MCP ツールで実行したものは、ツールに渡した SQL やコマンドの引数の値を記述する。どちらも無ければ `command` を省略する |

収集の決まりは次のとおり。

- 必須項目の画像群が揃ってから、生成に進む。画像群は利用者が指定したものだけを使う。利用者が尋ねられずに xlsx を受け取れるよう、ほかの項目は表の既定で決めて生成まで進む
- 対応形式は PNG と JPEG だけにする。WebP・GIF・SVG などが含まれていると `unsupported-format` として除外され、その画像は xlsx に載らない
- 並び順は `evidence_create` 側に既定が無く、`items` の配列順がそのまま通し番号と縦の並び順になる。そのため、スキルが並び順を決めて組み立てる。
  自然順の定義とゼロ埋めの注意は、[EvidenceSpec 書式リファレンス](references/evidence-spec.md) の「並び順（自然順）」にある
- キャプションには、その工程の確認の内容を記述する。`caption` キーを省くとファイル名が見出しになり、空文字を明示すると空の見出しになる

### Step 2: 注記座標の解決

注記の位置は 0.0–1.0 の相対値（原点は画像左上）で指定する。利用者は「送信ボタンのところ」のような言葉で指示するので、スキルが座標に解決する。注記の指示が無いときは、画像を読んで確認結果の箇所をスキルが決める。

1. 対象画像を `Read` で閲覧する
2. 指示された箇所か確認結果の箇所の、画像内の位置を読み取り、相対値に換算する。換算の手順は [EvidenceSpec 書式リファレンス](references/evidence-spec.md) の「座標の換算手順」にある
3. 指示に該当する箇所が複数あるとき（同種のアイコンが複数並んでいるなど）は、依頼の文と画像の内容から、指示に最も合致する箇所を 1 つ選び、注記を追加する

注記を組み立てるときの制約は [EvidenceSpec 書式リファレンス](references/evidence-spec.md) の「Annotation」と「callout の配置」にある。

### Step 3: 仕様 JSON の組み立てと xlsx の生成

1. 出力先ディレクトリを作る。`evidence_create` は `out_path` の親ディレクトリを作らないので、無いまま呼ぶと `output-write-failed` で失敗する

   ```bash
   mkdir -p <出力先ディレクトリの絶対パス>
   ```

2. 仕様 JSON を `<出力先ディレクトリ>/<name>-spec.json` として書き出す
3. `pecot-visual` サーバの `evidence_create` を呼ぶ
   - `input_path`: 仕様 JSON の絶対パス
   - `out_path`: 出力 xlsx の絶対パス

- 仕様 JSON と出力 xlsx の置き場はどちらも `<project_root>/.pecotv/work/evidence/` 配下の絶対パスにする。
  利用者が出力先を指定したときは、そちらへ出力する。`.pecotv/work/` は git 管理から外れているので、実行先のリポジトリを汚さない
- `imagePath`・`input_path`・`out_path` は、すべて絶対パスで組み立てる。
  `input_path` と `out_path` の相対パスは実行前に拒否される。
  `imagePath` の相対パスは仕様 JSON の位置ではなくプロセスのカレントディレクトリを基準に解決されるので、画像が `not-found` になる

失敗したら、エラーの文に従って直し、呼び直す。
エラーごとの回復手順は [EvidenceSpec 書式リファレンス](references/evidence-spec.md) の「エラー（`evidence.create.error`）」にある。文章規則の違反（`violations[].item`）と判定器が動かないときの直し方も、同じ節にある。規則・除外は変えない。

### Step 4: 結果の報告

ツールの結果を正として、次を返信で報告し、作業を完了する。

- 生成した xlsx の絶対パス（`outPath`）
- 項目数（`items`）と注記数（`annotations`）
- 除外された画像があれば、`skipped` の各エントリのパスと理由を、すべて列挙する。除外は警告で、実行自体は成功するので、省略せずに報告する

注記が 1 件も配置できなくても、有効画像が 1 件以上あれば成功で終わる。`annotations` が、仕様 JSON に記述した注記の数と食い違うときは、注記を付けた画像が `skipped` に含まれていないかを確認する。

利用者が報告の後に座標・文言などの修正を依頼したら、仕様 JSON を修正して再生成し、もう一度報告する。

有効な画像が 1 枚も無く `no-valid-images` で失敗したときは、除外された画像のパスと理由を返信に記載し、同じ返信の最後に、Step 1 の表の画像群の 1 文で画像の場所を尋ねる。理由の調べ方は [EvidenceSpec 書式リファレンス](references/evidence-spec.md) の「エラー（`evidence.create.error`）」にある。
