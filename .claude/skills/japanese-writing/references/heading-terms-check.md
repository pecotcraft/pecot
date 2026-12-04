# heading-terms の結果の確認

規則「項目名の造語」の違反を、textlint の規則 `@pecot/ja-writing/heading-terms` が報告します。
規則の本体は `libs/ja-writing` の textlint のプリセットで、リポのルートの `.textlintrc.json` が有効にします。

## 参照する文書

規則は、次の公式の日本語の文書を参照します。
取得する版とパスは、`libs/ja-writing/scripts/resources/heading-terms-sources.json` に記載しています。

| 文書 | 取得するもの | ライセンス |
|---|---|---|
| Kubernetes の文書 | kubernetes/website の `content/ja` | CC BY 4.0 |
| MDN Web Docs | mdn/translated-content の `files/ja` | CC BY-SA 2.5 |
| Python の文書 | python/python-docs-ja の PO ファイル | PSF ライセンス |
| Visual Studio Code の UI | microsoft/vscode-loc の `vscode-language-pack-ja` | MIT |

導入のスクリプトは、これらの文書から次の 2 つの一覧を作ります。

| 一覧 | 内容 |
|---|---|
| 項目名 | Markdown の見出しと front matter の `title`、表のセル（20 字以下）、箇条書きの先頭の太字、PO の訳文（20 字以下で「、」「。」を含まない）、UI の文字列（20 字以下で「。」を含まない）。どれも 40 字以下で、日本語の文字を含むもの |
| 本文 | 文書の全文。空白を除いた行 |

## 検出の仕組み

規則は、見出し・表のセル・箇条書きの先頭の太字を項目名とし、項目名ごとに次の順で調べます。

1. 先頭の番号（`1.`・`2.a` など）を外す。「:」の前後は、別の項目名として調べる
2. 項目名の全体が項目名の一覧にあれば、報告しない
3. 文節が 1 つの項目名は、文節の全体が項目名の一覧のいずれかに含まれていれば、報告しない。名詞の続く複合語は、英字の語を除く構成語のそれぞれが含まれていれば、報告しない
4. 文節が 2 つ以上の項目名は、隣り合う文節の組ごとに、組の文字列が本文の一覧にあるかを調べる。無い組があれば、報告する
   - 後の語がサ変名詞か動詞で、助詞が「の」「を」「が」のときは、助詞を入れ替えた形と、助詞を外した形も探す（「クラスターの復元」は「クラスターを復元」でも見つかる）
   - 英字の語（製品名・識別子）を含む組は調べない

文節の区切りは、形態素解析器 kuromojin（kuromoji.js と IPADIC）の結果から決めます。

報告の文は英語で、次の形です。一覧に無かった語か組を、引用符で示します。

```text
The item name "落ちたケース" uses words not found in the reference documents: "落ちたケース". Use a term that those documents use.
```

## 置き換える方法

報告された項目名は、出典を示しても残さず、参照する文書の語に置き換えます。

1. 項目名で示したい内容を、参照する文書でどう呼んでいるかを探す。項目名の一覧は、導入先の `labels.txt` を `grep -F` で探す
2. 見つけた語で項目名を書き直す。元の項目名と同じ内容を示す語にし、内容の違う語で報告を消さない
3. 文書をもう一度 `pnpm exec textlint` に渡し、`heading-terms` の報告が無くなったことを確かめる

内容を示す語が一覧に無いときは、項目名の内容を分け、一覧にある語で書きます。見出しを 2 つに分ける・表の列を分ける・項目名の説明を本文の文に移す、のように直します。
分けても書けないときは、その内容を扱う公式の文書を探し、次の節の手順で参照する文書に追加します。

```bash
grep -F 'テスト' "${XDG_CACHE_HOME:-$HOME/.cache}/pecot/ja-writing/heading-terms/labels.txt"
```

テストレポートの項目名であれば、次のように置き換えます。

- 「合否」は「状態」にする
- 「通った」は「パス」にする
- 「落ちた」は「失敗」にする
- 「飛ばした」は「スキップ」にする
- 「落ちたケース」は「失敗したすべてのテスト」にする

人が書いた見出しでも、4 割前後が報告されます（Vue の文書の見出し 150 個で 43%）。報告された項目名は、自然に読める語でも置き換えます。

## 参照する文書を追加する

項目名の語を使う分野の公式の日本語の文書が GitHub のリポジトリにあれば、`heading-terms-sources.json` の `sources` に追加します。公式の文書は、製品・プロジェクト・標準の開発元が公開する文書です。各項目には、次のキーを記載します。

| キー | 値 |
|---|---|
| `name` | 取得先のディレクトリの名前 |
| `repository` | clone の URL |
| `commit` | 取得するコミットの SHA |
| `paths` | 取得するパス。`git sparse-checkout set --no-cone` に渡す形（`/content/ja/`・`*.po` など） |
| `license` | 文書のライセンス |

一覧は、拡張子が `.md`・`.po`・`.json` のファイルから作ります。
追加したら、リポのルートで `bash libs/ja-writing/scripts/setup-resources.sh heading-terms` を実行し、一覧を作り直します。
定義の変更は PR の差分に表れ、利用者がレビューします。

## 確認できない場合

次のときは、項目名の確認ができなかったことと、その理由を最後の応答に記載します。報告が無かったとは記載しません。

- Step 1 の `setup-resources.sh` が 0 以外で終わった。理由は、出力の `error:` で始まる行にある
- textlint が、`The reference list for item names is not installed` で始まる文を報告した

一覧の作成は、文書の取得を含めて約 15 秒かかり、導入先に約 60 MB を使います。
導入先は `${XDG_CACHE_HOME:-~/.cache}/pecot/ja-writing/heading-terms` です。
