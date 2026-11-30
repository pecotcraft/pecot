<div align="center">

# pecot-coordinator plugin

</div>

<!-- markdownlint-disable MD013 -->
![claude.ai](https://img.shields.io/badge/claude.ai-Projects-D97757?style=flat-square&logo=anthropic&logoColor=white) ![GitHub Projects](https://img.shields.io/badge/GitHub_Projects_V2-181717?style=flat-square&logo=github&logoColor=white)
<!-- markdownlint-enable MD013 -->

claude.ai のプロジェクトの coordinator が、pecot の流れでボードの Issue を作業場所に割り振り、スレッドを起こすためのスキルを提供します。

---

## スキル

| スキル | 内容 |
|:------|:----|
| `/pecot-c:c-coordinate` | Ready の Issue を起動するかをカードで聞き、承認された Issue を RC の作業場所とクラウドのスレッドに割り振って、スレッドを起こす。定期の巡回を置く。利用者に上げる判断を決め、プラグインの版と pecot の action が入っているかを確かめる |

スレッドの中の作業（着手・計画・PR・マージの待ち受け）は、pecot-w のスキルが行います。

## 動作要件

- claude.ai のプロジェクト。coordinator とスレッドが、claude.ai に入れたプラグインを読む
- pecot-w（pecot-workflow）のプラグイン。スレッドが使う
- GitHub 公式の MCP のコネクタ `GitHub-projects`。coordinator とスレッドが、この 1 つでボード・Issue・PR・ブランチ・ファイル・Actions を読み書きする
- 扱うリポに、pecot の action の雛形 `pecot-github-ops.yml` が入っていること。無ければ、スレッドで pecot-workflow の MCP ツール `workflow_install`（`name: "github-ops"`）を使って入れる

### 入れ方

1. claude.ai の **Customize > Plugins**（<https://claude.ai/customize/plugins>）を開く
2. **Add > Add marketplace** に `pecotcraft/pecot` を入れる
3. 一覧の `pecot-c` と `pecot-w` を入れる
4. **Customize > Connectors**（<https://claude.ai/customize/connectors>）で **Add custom connector** を押す。次の名前と URL で足し、GitHub でサインインする
   - 名前は `GitHub-projects` にする
   - URL は次の 1 本にする

     ```text
     https://api.githubcopilot.com/mcp/x/all?features=issue_dependencies,mcp_apps_disable_form_deferral
     ```

コネクタは、足した後に始めた会話とスレッドで読まれます。要らないツールは、コネクタの設定で個別に切れます。

### 新しい版の受け取り方

- **Customize > Plugins** で **Check for updates** を押す。marketplace の **Sync automatically** をオンにしておくこともできる
- 版が上がった後は、新しい会話で coordinator を始め直す。続いている会話では、版が変わったプラグインのスキルが動かない。pecot-c 自身の版が上がったときは、`c-coordinate` も動かない

## 値の読み先

`c-coordinate` は、リポ・ボード・RC の作業場所を、次の出どころから読みます。プロジェクト指示に値を書く必要はありません。

| 値 | 読む先 |
|:--|:------|
| リポ | claude.ai のプロジェクトにつないだリポ |
| ボード | 各リポの既定のブランチの `.pecot/config/projects/*.json` のうち、`repositories` にそのリポがあるもの |
| RC の作業場所 | 利用者の端末の一覧のうち、フォルダの名前がリポの名前と同じもの |

利用者が用意するのは、次の 2 つです。

- 扱うリポを、claude.ai のプロジェクトの設定でプロジェクトにつなぐ
- 扱うリポの既定のブランチに、pecot-w の `w-onboarding` が作るボードの設定の JSON を入れる

プロジェクト指示は、利用者がそのプロジェクトでの方針と好みを書く場所です。スキルとプロジェクト指示が食い違うときは、プロジェクト指示が優先されます。食い違った点は、coordinator が利用者に伝えます。

## 定期の巡回

coordinator は、利用者が話しかけたときに動きます。決まった間隔でボードを見させたいときは、定期の巡回を置きます。

巡回で起きた coordinator は、割り振り済みでない Ready の Issue ごとに、起動するかを決定のカードで聞きます。スレッドが起きるのは、承認した Issue だけです。

| すること | coordinator への頼み方 |
|:--------|:--------------------|
| 置く | 「定期の巡回を始めて」と送る。間隔を決めたいときは「2 時間おきに」のように添える |
| 間隔を変える | 「巡回を 3 時間おきにして」と送る |
| 止める | 「巡回を止めて」と送る |

- 巡回は、claude.ai のクラウドの予定タスクで動く。置いた予定タスクは、プロジェクトの **Scheduled tasks** に並ぶ
- 間隔の既定は 1 時間。予定タスクは、1 時間より短い間隔を受け付けない
- 実行は、予定タスクを置いた人の claude.ai の使用量を使う。予定タスクはその人のアカウントに属し、チームのほかの人には共有されない
- 予定の実行には、アカウントごとに毎時の上限がある。超えた実行は、上限が戻るまで待つ。使用量を使い切ると、戻るまで実行されない
- 予定タスクは研究プレビュー。振る舞いと上限は変わることがある

カードに答えるまで、その Issue は始まりません。カードの開いている Issue と、断った Issue は、次の巡回で聞き直されません。

次のときは、巡回が止まります。

- プロジェクトを止めた・しまった・消したとき
- GitHub とのつなぎが切れたとき。つなぎ直すまで実行が飛ばされ、72 時間つながらないと予定タスクが切られる
- Team・Enterprise の Owner が、組織の設定で予定タスクを切ったとき。今ある予定タスクも止まる
- 使用量のクレジットの要るモデルを使っていて、クレジットが無いとき。実行は飛ばされ、予定タスクも切られることがある

決まりの元は、Claude Code の文書の [Automate work with scheduled tasks](https://code.claude.com/docs/en/routines) です。

## ライセンス

MIT License です。全文は [LICENSE](../../LICENSE) にあります。
