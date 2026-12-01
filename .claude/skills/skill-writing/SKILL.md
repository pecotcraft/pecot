---
name: skill-writing
description: pecot のプラグイン（pecot-c・pecot-w・pecot-v）のスキルを書く・直す手順。plugins/*/skills/ の SKILL.md と references を新しく書くとき、書き直すとき、一部を直すときに使う。スキルの見出し・文・description・references の分け方を決めるときや、スキルが思ったとおりに動かないのを直すときにも使う。
---

# pecot のスキルの書き方

**試す依頼で今の動きを見る→考え方と既存のスキルを読む→流れを組む→SKILL.md に流れを書く→決まりを references に書く→文を見直す→子の Claude で試して直す→テストを通す。**

スキルを読むのは、賢いが pecot を知らない Claude だ。Claude は description をいつも、SKILL.md を使うときに、references を要るときだけ読む。
だから SKILL.md には毎回通る流れを、references には場面ごとの決まりを書き、どちらにも pecot に固有のことと、その目的を書く。
書いた側の Claude には、書いた事情が全部見えている。文の抜けは、スキルを知らない子の Claude に流して初めて見つかる。

## 手順

### Step 1: 試す依頼で今の動きを見る

スキルが起こされる場面で、利用者が言いそうな依頼を 2〜3 個決める。直すときは、直す Step を通る依頼を 1 個決める。
新しく書くときと、Step を足す・組み替えるときは、今のプラグインのまま依頼を子の Claude に流し、どこで外れるかを見る。流し方は Step 7 と同じにする。
書く中身を、思い込みでなく、子の Claude の外れ方から決めるためだ。1 つの Step の中の文を直すときは、決めた依頼を Step 7 で流す。

### Step 2: 考え方と既存のスキルを読む

[スキルの考え方](references/principles.md) を読む。決まりの多くは Claude がスキルを読む仕組みから出ているので、仕組みを知れば、決まりの無い場面でも同じ判断ができる。

続けて、書く・直すスキルと、そのスキルが指す references を読む。新しく書くときと、Step を足す・組み替えるときは、同じプラグインの SKILL.md を 3 つと、それぞれが指す references も読む。3 つに満たなければ、あるものを全部読む。どのプラグインのスキルでも、pecot-w の次の 3 つを読む。

- `plugins/pecot-workflow/skills/w-active/SKILL.md`
- `plugins/pecot-workflow/skills/w-quick/SKILL.md`
- `plugins/pecot-workflow/skills/w-help/references/ask-user.md`

見出し・Step・リンクの形は、読んだスキルに合わせる。形がそろっていれば、Claude はどのスキルでも同じ所に同じものを探せる。文は Step 6 の決まりに合わせる。

### Step 3: 流れを組む

スキルが起こされてから終わるまでにすることを、段に分けて並べる。1 つの段を 1 つの Step にする。
並べた段の名前を `→` でつなぎ、太字の流れの 1 行にする。Claude は、この 1 行で全体の順番をつかんでから Step を読む。

### Step 4: SKILL.md に流れを書く

[SKILL.md と references の形](references/skill-md.md) のとおりに、frontmatter・題・流れの 1 行・Step を書く。
Claude がスキルを使うかは、ほぼ description だけで決まる。description には、Step 1 の依頼に出てくる語を入れる。

### Step 5: 決まりを references に書く

Step の本文に収まらない決まり・ツールの手順・表・例を、references のページに書く。SKILL.md の本文はスキルを使う間ずっと文脈に残るので、ある場面でだけ要る決まりは、要るときだけ読ませる。
置き場所とリンクの形は、[SKILL.md と references の形](references/skill-md.md) の「references」のとおりにする。

### Step 6: 文を見直す

書いた SKILL.md と references を、[文の決まり](references/wording.md) の節ごとに読み直して直す。

### Step 7: 子の Claude で試して直す

書いたスキルを作業ツリーのプラグインの置き場所に置き、Step 1 の依頼を子の Claude Code に流す。1 行の直しでも流す。書いた文が読まれ、そのとおりに動くかは、流して初めて分かるからだ。
リポのルートで次を打つ。

```bash
claude -p "<依頼>" --plugin-dir "$PWD/plugins/<プラグインのディレクトリ>" --output-format stream-json --verbose > .pecot/work/<Issue番号>/<名前>.jsonl
```

権限・出力の読み方は [agent-cli-check](../agent-cli-check/SKILL.md) のとおりにする。
GitHub やボードに書き込むスキルは、検証用のリポ `pecotcraft/pecot-sandbox` を流す先にして試す。依頼に流す先を書き、[sandbox-check](../sandbox-check/SKILL.md) のとおりに片付ける。出力の `tool_use` を順に読み、次の表で外れた所を直す。直したら、同じ依頼で流し直す。

| 見るもの | 外れたときに直す所 |
|:---|:---|
| スキルが呼ばれたか | `description`・`when_to_use` |
| Step の順にツールを呼んだか | 流れの 1 行と Step の本文 |
| 要る references を開いたか | Step の本文のリンクと、リンクを読む場面の文 |
| 開いた references を使ったか、同じファイルを読み直していないか | references の分け方 |
| 結果が決まりに合うか | 決まりの文と、添えた目的 |

その依頼の語だけを足す直しにせず、外れた理由を決まりの目的として書く。スキルは、試した依頼のほかの多くの依頼でも使われるからだ。
流した依頼と結果は、PR の Verified に CUJ として載せる。

### Step 8: テストを通す

変えたスキルのプラグインで、スキルの本文を読むテストを動かす。スキルの名前・見出し・変えた文で検索し、当たるテストのファイルだけを動かす。

| プラグイン | テストの置き場所 | 動かし方 |
|:---|:---|:---|
| pecot-w | `plugins/pecot-workflow/cli/tests/skills/` | ルートで `pnpm exec nx run workflow-core:build` を打ってから、`plugins/pecot-workflow/cli` で `pnpm exec vitest run --project skills tests/skills/<ファイル>` |
| pecot-c | `plugins/pecot-coordinator/tests/skills/` | `plugins/pecot-coordinator` で `pnpm exec vitest run tests/skills/<ファイル>` |
| pecot-v | `plugins/pecot-visual/scripts/ci/tests/` | ルートで `BATS_LIB_PATH="$PWD/.githooks/scripts/test_report/bats:$PWD/node_modules" node_modules/.bin/bats plugins/pecot-visual/scripts/ci/tests/<ファイル>` |

テストが本文の文をそのまま確かめているときは、テストと本文を同じ commit で直す。commit すると、pre-commit の文の規則（`check-text`）が SKILL.md と references を確かめる。外れた文は、Step 6 の決まりに合う形で直す。
