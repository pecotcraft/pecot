# Contract: `skill_read`

スキルの Resources を読み出す、読み取り専用のツール。Resources を読めないクライアントのエージェントが使用する。
返す内容は、同じ URI の `resources/read` と一致する。

## ツールの説明

次の 2 つを英語で記載する。スキルの `description` は frontmatter の文のまま記載し、サーバーの起動時に組み立てる。

- 図・スライド・エビデンスの作成を依頼されたら、作業の前に、スキルの `SKILL.md` をこのツールで読むこと。`SKILL.md` の中の相対パスは、`SKILL.md` の URI を基準に解決すること
- 3 つのスキルの `SKILL.md` の URI と `description`

## 入力

| 引数 | 必須 | 内容 |
|---|---|---|
| `uri` | はい | 読み出すファイルの URI。例は `skill://v-drawio/SKILL.md`、`skill://v-drawio/references/xml-structure.md` |

## 出力

`structuredContent` と、同じ内容の JSON のテキストを返す。

| キー | 内容 |
|---|---|
| `contents` | `resources/read` の結果の `contents` と同じ配列。要素は `uri`・`mimeType`・`text` |

`SKILL.md` を読み出したときは、結果の `content` に、そのスキルのほかのファイルの `resource_link` も追加する。

## エラー

既存のツールと同じ形で、`kind` と `detail` を返す。

| `kind` | 条件 | `detail` |
|---|---|---|
| `skill-resource-not-found` | `uri` のファイルが無い。スキルのディレクトリの外を指す URI も含む | 配信しているスキルの `SKILL.md` の URI。スキルの名前が正しいときは、そのスキルのファイルの URI も含める |
