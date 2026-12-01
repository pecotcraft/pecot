---
name: skill-writing
description: pecot のプラグイン（pecot-c・pecot-w・pecot-v）のスキルを書く・直す手順。plugins/*/skills/ の SKILL.md と references を新しく書くとき、書き直すとき、一部を直すときに使う。スキルの見出し・文・description・references の分け方を決めるときや、スキルが思ったとおりに動かないのを直すときにも使う。
---

# pecot のスキルの書き方

**依頼文を今のプラグインで試す→書き方の根拠と既存のスキルを読む→SKILL.md を書く→references を書く→文を見直す→子の Claude に使わせて直す→テストを通す。**

スキルを読むのは、賢いが pecot を知らない Claude だ。Claude は description をいつも、SKILL.md をスキルを使うときに、references をリンクに当たったときだけ読む。
だから SKILL.md には、スキルを使うたびに踏む手順を書き、references には、ある場面でだけ要る決まりを書く。どちらにも、pecot に固有のことと、決まりの目的を書く。
スキルを書いた Claude は、なぜそう書いたかを全部知っている。文の抜けは、スキルを知らない子の Claude に使わせて初めて見つかる。

## 手順

### Step 1: 依頼文を今のプラグインで試す

利用者がこのスキルを使うときに Claude へ書きそうな依頼文を、2〜3 個決める。例: 「ボードの列ごとに Issue が何件あるか教えて」。
既存のスキルを直すときは、子の Claude が直す Step まで進むように、依頼文を 1 個決める。

新しく書くときと、Step を足す・組み替えるときは、その依頼文を今のプラグインのまま子の Claude に渡し、どの Step で手順と違う動きをするかを見る。子の動かし方は Step 6 と同じにする。
SKILL.md に書く決まりを、思い込みでなく、子の Claude が手順と違う動きをした Step から決めるためだ。1 つの Step の中の文を直すときは、今のプラグインで試すのを省き、Step 6 で依頼文を渡す。

### Step 2: 書き方の根拠と既存のスキルを読む

[スキルの書き方の根拠](references/principles.md) を読む。決まりの多くは、Claude がスキルを読む仕組みから出ている。仕組みが分かれば、どの決まりにも当たらない場面でも同じ判断ができる。

続けて、作成・修正の対象のスキルと、そのスキルがリンクする references を読む。新しく書くときと、Step を足す・組み替えるときは、同じプラグインの SKILL.md を 3 つと、それぞれがリンクする references も読む。3 つに満たなければ、あるものを全部読む。どのプラグインのスキルでも、pecot-w の次の 3 つを読む。

- `plugins/pecot-workflow/skills/w-active/SKILL.md`
- `plugins/pecot-workflow/skills/w-quick/SKILL.md`
- `plugins/pecot-workflow/skills/w-help/references/ask-user.md`

見出し・Step・リンクの形は、同じプラグインのスキルに合わせる。形がそろっていれば、Claude はどのスキルでも同じ所に同じものを探せる。文は Step 5 の決まりに合わせる。

### Step 3: SKILL.md を書く

スキルが起こされてから終わるまでにすることを、ひとまとまりの作業ごとに分けて並べ、1 つのまとまりを 1 つの Step にする。
Step の名前を `→` でつないだ太字の 1 行を、題の下に置く。Claude は、この 1 行で全体の順番をつかんでから Step を読む。

frontmatter・題・太字の 1 行・Step は、[SKILL.md と references の形](references/skill-md.md) のとおりに書く。
Claude がスキルを使うかは、ほぼ description だけで決まる。description には、Step 1 の依頼文に出てくる語を入れる。

### Step 4: references を書く

Step の本文に収まらない決まり・ツールの手順・表・例を、references のページに書く。SKILL.md の本文はスキルを使う間ずっと文脈に残るので、ある場面でだけ要る決まりは、その場面でだけ読ませる。
置き場所とリンクの形は、[SKILL.md と references の形](references/skill-md.md) の「references」のとおりにする。

### Step 5: 文を見直す

作成・修正した SKILL.md と references を、[文の決まり](references/wording.md) の節ごとに読み直して直す。

### Step 6: 子の Claude に使わせて直す

作成・修正したスキルを作業ツリーのプラグインの置き場所に置き、Step 1 の依頼文を子の Claude Code に渡す。1 行だけ直したときも渡す。SKILL.md の文が読まれ、そのとおりに動くかは、子に使わせて初めて分かるからだ。
リポのルートで次を打つ。

```bash
claude -p "<依頼文>" --plugin-dir "$PWD/plugins/<プラグインのディレクトリ>" --output-format stream-json --verbose > .pecot/work/<Issue番号>/<名前>.jsonl
```

権限の渡し方と出力の読み方は、[agent-cli-check](../agent-cli-check/SKILL.md) のとおりにする。
GitHub やボードに書き込むスキルは、依頼文に検証用のリポ `pecotcraft/pecot-sandbox` を書き、そこに書き込ませる。書き込んだものは [sandbox-check](../sandbox-check/SKILL.md) のとおりに片付ける。

出力の `tool_use` を順に読み、手順と違う動きがあれば、次の表の右の列の箇所を直す。直したら、同じ依頼文をもう一度渡す。

| 出力で確かめること | 手順と違ったときに直す箇所 |
|:---|:---|
| スキルが呼ばれたか | `description`・`when_to_use` |
| Step の順にツールを呼んだか | 太字の 1 行と Step の本文 |
| その場面で読むべき references を開いたか | Step の本文のリンクと、いつリンク先を開くかを書いた文 |
| 開いた references を使ったか、同じファイルを読み直していないか | references の分け方 |
| 結果が決まりに合うか | 決まりの文と、添えた目的 |

依頼文の語だけを足して合わせるのでなく、子の Claude が手順と違う動きをした理由を、決まりの目的として書く。スキルは、Step 1 の依頼文のほかの、多くの依頼で使われるからだ。
渡した依頼文と結果は、PR の Verified に CUJ として載せる。

### Step 7: テストを通す

作成・修正したスキルのプラグインで、スキルの本文を読むテストを動かす。スキルの名前・見出し・変更箇所の文で検索し、検索で見つかったテストのファイルだけを動かす。

| プラグイン | テストの置き場所 | 動かし方 |
|:---|:---|:---|
| pecot-w | `plugins/pecot-workflow/cli/tests/skills/` | ルートで `pnpm exec nx run workflow-core:build` を打ってから、`plugins/pecot-workflow/cli` で `pnpm exec vitest run --project skills tests/skills/<ファイル>` |
| pecot-c | `plugins/pecot-coordinator/tests/skills/` | `plugins/pecot-coordinator` で `pnpm exec vitest run tests/skills/<ファイル>` |
| pecot-v | `plugins/pecot-visual/scripts/ci/tests/` | ルートで `BATS_LIB_PATH="$PWD/.githooks/scripts/test_report/bats:$PWD/node_modules" node_modules/.bin/bats plugins/pecot-visual/scripts/ci/tests/<ファイル>` |

テストが本文の文をそのまま確かめているときは、テストと本文を同じ commit で直す。commit すると、pre-commit の文の規則（`check-text`）が SKILL.md と references を確かめる。`check-text` が指摘した文は、Step 5 の決まりに合う形で直す。
