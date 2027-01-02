---
paths:
  - ".github/workflows/pages-build.yml"
  - ".github/workflows/pages-deploy.yml"
  - ".github/workflows/pages-publish.yml"
  - ".github/workflows/test-report.yml"
  - "tools/ci/src/pages_site/**"
  - "tools/ci/src/test_report/**"
  - ".github/rulesets/pages-store.json"
  - ".github/rulesets/release-tags.json"
  - "tools/docs-site/docs/**"
---

# ドキュメントサイトの起動・やり直しと、管理者の設定

ドキュメントサイトは GitHub Pages で、公開元は保管ブランチ `pages-store` の全体。決まりの正は `specs/028-pages-site/contracts/pages.md`、確かめの手順は同じ場所の `quickstart.md`。workflow の役割は `.claude/rules/github-workflows.md` の一覧にある。

| 側 | URL | 作られるとき |
|---|---|---|
| リリース版 | `https://pecotcraft.github.io/pecot/` | 本番のリリースの land の後（release.yml が起こす） |
| 開発版 | `https://pecotcraft.github.io/pecot/dev/` | main への push |
| PR 版 | `https://pecotcraft.github.io/pecot/pr/<番号>/` | サイトの材料に触る、同じリポのブランチの PR を開いたときと、push のたび。ci の tests は待たない |

- サイトの材料は、`pages-build.yml` の `on.pull_request.paths` にある。材料に触らない PR には、PR 版と `pages / preview` が出ない
  - `paths` は PR の diff の最初の 300 ファイルしか見ない。材料が 301 番目以降にある大きな PR では、PR 版が作られない
- リリース版・開発版がまだ無いときは、その URL に案内のページが出る
- PR 版は、PR の checks の `pages / preview` の Details から開く。マージかクローズの後の保管で消える
- 定義書は、どの側も `pages-build.yml` がテストを動かさずに作る
- テストレポートは、`pages-deploy.yml` が `test-report.yml` の run を受けて、開発版・リリース版の `test-report/` に置く。PR 版には置かない。起動と保守は「テストレポート」の節にある

## ページの紹介文

題の直後の紹介文は、次の表の形で記載します。

| ページ | 最初の文 | 次の文 |
|---|---|---|
| プラグイン | 〈名前〉は、〈何を〉〈どうする〉〈種類〉です。 | 〈何を〉〈どうする〉ことができます。 |
| ツール・action | 〈何を〉〈どうする〉〈種類〉です。 | 〈誰が・いつ〉使用します。 |
| pecot-actions のワークフロー | 〈何を〉〈どうする〉ワークフローです。 | 〈いつ〉実行されます。 |
| スキル | 〈何を〉〈どうする〉スキルです。 | 〈いつ〉使用します。 |
| ツール・リソースなどの一覧 | 〈何を〉〈どうする〉〈種類〉です。 | 〈誰が・いつ〉使用します。 |
| リファレンスの先頭・開発者向け・ファイル形式 | 〈何〉の〈項目〉です。 | 〈どんな〉ときに参照します。 |
| 共通仕様 | すべての〈種類〉に共通する〈項目〉です。 | 記載しない |

- pecot-actions のページは、プラグインと同じ形にする
- 1 文は 60 字までにする
- 題の言葉だけで説明しない（例: 「共通仕様」を「共通の仕様」と説明する）
- 「このページは」「掲載しています」のように、ページ自体を説明しない
- 紹介文の「MCP サーバ」は「コネクタ」と記載する
- ツール・action・ワークフロー・スキルの紹介文は、その機能の `.feature` の `Feature:` の下に記載する。サイトの側には記載しない
  - GitHub やファイルを変更するツールでは、変更する対象も記載する
  - スキルの紹介文には、`SKILL.md` の `description` と本文の文を写さない
  - 説明文の無い機能か、`SKILL.md` の `description` と同じ文のあるスキルがあると、`interface-spec validate` が終了コード 1 で終了する

## 起動とやり直し

| したいこと | 打つもの |
|---|---|
| 開発版を作り直す | `gh workflow run pages-build.yml --ref main -f side=dev` |
| リリース版を作り直す | `gh workflow run pages-build.yml --ref main -f side=release` |
| `pages-store` の最新の内容を公開し直す | `gh workflow run pages-deploy.yml --ref main` |
| PR 版を作り直す | その PR へ push する |

- 同じ側の `pages-build.yml` の run は、後に起動したものだけが残る。手で起こした開発版は、その後の main への push の run に取り消される
- リリース版は、リリース版の単位（定義書の対象と、スキルのあるプラグイン）ごとの最新のタグ（プレリリースを除く）から作る
- 定義書かテストレポートの中身に誤りがあると、`pages-deploy.yml` の run の verify の job が失敗し、誤りの内容が job のログに出る
- run が成功しても公開されないときは、verify の job summary を読む。受けた run・側・採否と、捨てた理由が出る
  - job summary は API で読めない。手元で読むときは、同じ判定を次のコマンドで出す

    ```bash
    python3 tools/ci/src/pages_site/verify.py --run-id <run> --repo pecotcraft/pecot --out .pecot/work/<Issue番号>/verify
    ```

  - 受ける run なら、artifact を `--out` の親の `pages-raw` に落とし（前の中身は消す）、`--out` に写す。`--out` は、上のように `.pecot/work/<Issue番号>/` の 1 段下にする

- `pages-deploy.yml` の run が `cancelled` で終わるのは、公開の待機中に、後の run の公開に置き換わったとき。失敗ではなく、やり直さない
  - 保管は済んでいて、後の run が同じ内容を公開する。PR 版の `pages / preview` も、後の run が付ける
- `pages-deploy.yml` の publish の job（`publish / upload` か `publish / deploy`）が失敗したら、後の run の公開が成功しているかを確認する

  ```bash
  gh run list -R pecotcraft/pecot -w pages-deploy.yml -L 5
  ```

  - 後の run の公開が成功していれば、公開は追いついているので、何もしない
  - 後に成功した run が無ければ、次のコマンドで `pages-store` の最新の内容を公開し直す

    ```bash
    gh workflow run pages-deploy.yml -R pecotcraft/pecot --ref main
    ```

  - 失敗した run の `--failed` でやり直さない。artifact はその run がアップロードした時点の `pages-store` なので、後の run の後にやり直すと古い中身を公開する

- deploy の job は、公開の後に目印 `pages-version.txt` を読み戻し、出そろうまで待つ。出そろわなければ 60 秒待って 1 回 deploy し直す。決まりは `specs/028-pages-site/contracts/pages.md` の「公開の確かめ」
  - `Redeploy to GitHub Pages` が動いた run は、最初の deploy の作成が断られたか、成功を報告しても公開されなかった run。ログの `Check served` の行に、読んだ値と `x-cache` が出る
  - `Check redeployed` で失敗したら、deploy し直しても公開されていない。上のコマンドで公開し直す
  - 公開中の目印は、次のコマンドで読む。CDN の写しを避けるため、ファイル名の文字を符号化する

    ```bash
    curl -s https://pecotcraft.github.io/pecot/pages-versio%6E.txt
    ```

- store の job が失敗したら、失敗した job だけをやり直す。やり直しの store は、保管の変更が無くても公開まで進める

  ```bash
  gh run rerun <run> -R pecotcraft/pecot --failed
  ```

- 側を作る run は、テストの結果に左右されない。失敗するのは、`sphinx-build -W` が警告を出したときなど、サイトを作れなかったとき
- artifact は、どの側のものも 7 日で消える。保管が終わっていれば、消えても公開は変わらない
- 保管の job が落ち続けて artifact が消えたら、開発版とリリース版を上の起動で作り直す

## テストレポート

テストレポートは Allure Report で、`test-report.yml` がレポートのテストスイートを動かして作る。
レポートのテストスイートは、`tools/ci/src/test_report/report-lanes.json` の `results` を持つ 44 本。
テスト環境につなぐ `test-features-github`・`test-features-aws` も、ほかのテストスイートと同じ扱いにする。
開発版は結果が無ければ実行し、リリース版は毎回実行する。どちらも `test-report.yml` の `system-tests` の job が実行する。
この job は、`system-integration.yml` の同じ名前の job と同じ手順で、テスト用のリポを作成して終了後に削除する。
タグのコミットの表で `ci_only` が `true` のテストスイートは、実行せず、レポートに含めない。
決まりの正は `specs/030-allure-test-report/contracts/test-report.md`、確かめの手順は同じ場所の `quickstart.md`。

| 側 | URL | 作られるとき |
|---|---|---|
| リリース版 | `https://pecotcraft.github.io/pecot/test-report/` | 本番のリリースの land の後（release.yml が `side=release` で起こす） |
| 開発版 | `https://pecotcraft.github.io/pecot/dev/test-report/` | main の先頭の commit の `system-integration.yml` の完了の後 |

- 定義書の振る舞いの項目は、サイトに表示しない。テストレポートにも、項目の ID を記録しない
- 要件の表の列は「ID」と「要件」にする。ID の列には、識別子の全体を表示する。#1944 より前にリリースしたタグの要件（`@req-<ファイル名>-<番号>`）だけは、ファイル名を省いた `REQ-<番号>` を表示する。ID のリンクは `test-report/index.html?tags=%40<要件の識別子>` を開き、その要件のテストだけを表示する
- MCP のツールと Action のページの右側の「ID」には、要件の識別子から番号を除いた値を表示する。例: `PW-MCP-ISSUE_CHECK`・`PA-ACTION-BOARD_SYNC`。定義書の ID（`PW-ISSUE-CHECK`）は、サイトに表示しない
- 要件の表は、`.feature` の Rule に付与した要件の識別子から作成する。識別子の形は、`.claude/rules/test-features.md` の「要件の識別子」にある。Feature の名前が製品・MCP のツール・Action・スキル・pecot-actions のワークフローの名前と同じ要件は、そのページに表示する
  - 製品の名前は、`targets.json` のキーと、スキルのあるプラグインの名前で、共通仕様のページに表示する。スキルだけのプラグイン（pecot-coordinator）には、定義書が無い
  - MCP のツールと Action の名前は `generated.json` の `name` で、そのページに出す
  - スキルの名前は `plugins/*/skills/<名前>/` の名前で、そのスキルのページに表示する。ページは `docs/_ext/iface_defs.py` が `SKILL.md` ごとに作成する
  - pecot-actions のワークフローの名前は、`packages/pecot-actions/workflows/<名前>.yml` の `<名前>` にし、そのワークフローのページに表示する。ページは `docs/_ext/iface_defs.py` がファイルごとに作成する
  - ほかの Feature の要件は、`.feature` を配置した project のページに、Feature の名前の見出しの下の表に表示する。project は、`.feature` のパスに最も近い `project.json` で決める
    - `targets.json` に名前のある project と、スキルのあるプラグインは製品で、共通仕様のページに表示する
    - ほかの project の要件は、「開発者向け」にある project ごとのページに表示する。要件の無い project のページは作成しない
      - 「開発者向け」は、次の 3 つに分ける。要件の無い種類は表示せず、その一覧のページも作成しない
        - 「開発ツール」: `tools/` の下の project と `.githooks` のページ
        - 「開発スキル」: `.claude/skills` の project `dev-skills` の 1 ページ
        - 「ライブラリ」: `libs/` の下の project のページ
    - Feature に説明文があると、見出しと要件の表の間に表示する。`` ` `` で囲んだ名前だけの段落は、MCP のツールのページのツール名と同じ体裁にする。ライブラリの関数の名前と説明文を表示するため
  - `docs` target が `interface-spec requirements` を実行し、`docs/_generated/requirements.json` を書く。JSON には、要件（`requirements`）と、`.feature` の説明文（`features`）がある
    - `docs/_ext/iface_defs.py` が、`iface_requirements` の設定の JSON を読み、要件の表とページの紹介文を表示する
  - `interface-spec requirements` は、重複した ID と、2 つ以上のページの名前と同じ Feature の名前で、終了コード 1 で終了する。`targets.json` に無く、スキルも無いプラグインの `.feature` で、Feature の名前がどのページの名前でもないときも同じ。`lint-defs` も同じ確かめを行う
  - 共通仕様のページと、「開発者向け」にある project ごとのページでは、表を「機能要件」と「非機能要件」の見出しの下に分けて表示する。要件の無い種類の見出しは表示しない
    - 非機能要件は、Feature の名前が、w-active のスキルの `requirement-items.md` の「非機能要件」の 18 項目のどれかと同じ要件にする。ほかの要件は機能要件にする
    - 18 項目は `tools/docs-site/src/domain/requirements.ts` にも記載する。`requirement-items.md` の項目を変更するときは、同じ変更で修正する
  - MCP のツール・Action・ワークフロー・スキルのページの見出しは「機能要件」にする。要件の無いページには、見出しと表を出さない
  - MCP のツール・Action・ワークフローのページでは、表の前の文に、ID のリンクからテストの結果を確認できることを記載する
  - スキルのページでは、`@eval` のシナリオのある要件の ID だけにリンクを付け、表の前の文に、ID のリンクから eval の結果を確認できることを記載する。`@eval` のシナリオが 1 つも無いスキルのページには、eval が無いことを記載する
  - レポートの URL が無い側（PR 版・手元）は、ID にリンクを付けず、リンクの説明と `data-requirements-url` を出さない
  - `requirements.js` はどの側でも全ページで読み込むが、`data-requirements-url` の無いページでは `requirements.json` を読まない
- レポートの側は、`test-report/requirements.json` を持つ。`docs/_static/requirements.js` がこれを読み、テストの結果が無い要件の文の下に「テストの結果がありません」と表示する
- 開発版は、main でテストを実行し直さずに作る。材料は、`ci.yml` と `system-integration.yml` の run の結果と、前の開発版の run が持ち回す結果（artifact `lane-latest`）。main で実行するのは、結果の無いテストスイートと、マージキューを通らないコミット（リリースの land）で変わったテストスイートだけ
  - 各テストスイートの結果のコミットと、試した run の URL は、レポートの先頭の変数に出る
- 履歴はリリース版だけが持ち、10 回分（`allurerc.mjs` の `historyLimit`）で、1 回 1 行で残る。開発版は履歴を持たない
  - 置き場所は S3 のバケット `pecot-test-report-history-<アカウント ID>`（ap-southeast-2）の `release/history.jsonl`。`pages-store` には置かない
  - 保守は下の「リリース版の履歴」の節
- テストの「履歴」のタブは、前の回までを並べる。今の回は並ばない
- レポートが無い側には「テストレポートはまだありません」の案内のページが出る
- リリース版では、結果を出せるタグの無い単位はレポートに入らず、その名前をフッターのリンクのそばに出す。そういう単位しか無いときの動きは、下の「起動とやり直し」の節にある
  - 結果を出せるタグ: そのコミットの `report-lanes.json` に、その単位のテストスイートで `results` を持つものがあるタグ

### レポートが公開されるまでの時間

2026-11-26 に測った値。開発版は 3 回（#698・#704 の push と、手での起動）で測った。リリース版は、pecot-workflow v10.0.0 と pecot-visual・pecot-tools v3.1.0 のリリースの 1 回で測った。

| 区間 | 開発版 | リリース版 |
|---|---|---|
| `test-report.yml` の run（最初の job の開始から最後の job の終わりまで） | 6 分 48 秒〜10 分 48 秒 | 10 分 20 秒 |
| 同じ run の、起動から最後の job の終わりまで | 10 分 53 秒〜18 分 49 秒 | 10 分 35 秒 |
| 結果がそろってから公開が変わるまで（最後の tests の job の終わりから、`pages-deploy.yml` の deploy の job の終わりまで） | 2 分 57 秒〜5 分 35 秒 | 3 分 37 秒 |
| `pages-deploy.yml` の deploy の job | 26 秒〜30 秒 | 46 秒 |

- deploy の job の値は、upload と deploy が 1 つの job だったとき（#804 で分ける前）に測った
- run の実行の時間が長いのは、どちらの側も `pecot-workflow:test-mcp`（測定のときの名前は `test-cli`）の tests の job
- 起動からの時間には、前の run の終わりを concurrency で待つ時間が入る
- 結果がそろってから公開が変わるまでは、どの回も SC-008 の 30 分に収まる。開発版の長い回は、PR 版の保管と同時に動き、store の job が待った。リリース版の回は、ほとんど report・verify・store・deploy の job の時間で、job の間の空きは合わせて 27 秒だった
- deploy の job は、`actions/deploy-pages` に渡す `timeout`（300000 ms）に余裕がある。公開の確かめを足した後（#872）は、出そろうまでの 30 秒ほどが加わる
- リリース版で測った run
  - `release.yml` が起こした `test-report.yml` の run 45750823897
  - それを受けた `pages-deploy.yml` の run 45751913227

- Pages の応答は `cache-control: max-age=600` なので、deploy の後の 10 分ほどは、前の中身を返すことがある。`index.html` の `last-modified` で、新しい中身かを見分ける
  - CDN は問い合わせの文字列（`?x=1`）を見ずに写しを返す。写しを避けて読むときは、`%69ndex.html` のようにファイル名の文字を符号化する。応答の `x-cache: MISS` で、写しでないことが分かる

### 起動とやり直し

| したいこと | 打つもの |
|---|---|
| 開発版のレポートを作り直す | `gh workflow run test-report.yml --ref main -f side=dev` |
| リリース版のレポートを作り直す | `gh workflow run test-report.yml --ref main -f side=release` |

- どちらも main からだけ起動できる。コミットは指定できず、開発版は main の先頭、リリース版は単位ごとの最新のタグで作る
- 開発版の作り直しも、全テストスイートを実行し直さない。`system-integration.yml` の完了で起動した run と同じく、結果の無いテストスイートだけを実行する。前の開発版の run の artifact が 90 日で消えた後と、初めての run は、全テストスイートを実行する
- 同じ側の run は、動いているものを取り消さず、後の run が待つ。待っている run は、さらに新しい run に置き換わる。待っている手での起動は、開発版なら `system-integration.yml` の完了で起動した run に、リリース版なら `release.yml` が起こす run に置き換わることがある。取り消されたら打ち直す
- テストが落ちても run は成功で終わり、落ちたテストがレポートに載る
- run が落ちるのは、main 以外から起こしたとき、`release_sources.py` が材料を決められなかったとき、`allure generate` が失敗したとき
- 結果を残さずに止まったテストスイートか、結果のコミットが材料と違うテストスイートがあるときも落ちる（ResultsCheck）
- リリース版で、結果を出せるタグを持つ単位が無いときは、side の job だけが動いて成功で終わる。レポートは作らず、公開も変わらない
- 開発版は、保管中のレポートより古いコミットの run を保管しない

### レポートが出ないときに読む所

| 読む所 | 分かること |
|---|---|
| `test-report.yml` の side の job summary | リリース版に入れない単位と、レポートを作らなかったこと |
| `test-report.yml` の side の job のログ（開発版） | コミットごとの判定。各テストスイートの結果を、どの run から拾ったか・main で実行するのはなぜか |
| `test-report.yml` の report の job のログ | 結果の欠けたテストスイートと、結果のコミットが材料と違うテストスイートの名前（ResultsCheck） |
| `test-report.yml` の history-get の job summary | S3 の履歴に入れなかったか、読めない行があったので、空の履歴で作り、書き戻さないこと |
| `test-report.yml` の history-put の job summary | S3 の履歴が、その run が読んだ後に変わったので、書き戻さなかったこと |
| `pages-deploy.yml` の verify の job のログ | レポートの中身の誤り。レポートの中身に誤りがあると、verify の job が失敗する |
| `pages-deploy.yml` の verify の job summary | 受けた run の種類（定義書かレポート）・側・採否と、捨てた理由 |

- job summary は API で読めず、ログインしないと画面にも出ない。手元で同じ判定を出すときは、次のコマンドを打つ。`release_sources.py` は読むだけで、`verify.py` は上の「起動とやり直し」の節のとおり `pages-raw` に落とす

  ```bash
  # side の job と同じ判定（リリース版の材料）
  python3 tools/ci/src/pages_site/release_sources.py --report release --main origin/main
  # side の job と同じ判定（開発版の材料。API を読むだけ）
  python3 tools/ci/src/test_report/dev_sources.py resolve --head origin/main --repo pecotcraft/pecot
  # verify の job と同じ判定
  python3 tools/ci/src/pages_site/verify.py --run-id <test-report.yml の run> --repo pecotcraft/pecot --out .pecot/work/<Issue番号>/verify
  ```

- 保管の push は、`store.py` が出力を捨てるので、GitHub が出す 50 MB 超の警告はログに出ない。大きさは次のコマンドで読む。手元の clone は `pages-store` を取らないので、API で読む

  ```bash
  sha=$(gh api 'repos/pecotcraft/pecot/contents/dev?ref=pages-store' --jq '.[] | select(.name=="test-report") | .sha')
  gh api "repos/pecotcraft/pecot/git/trees/$sha?recursive=1" --jq '.tree[] | select(.type=="blob") | "\(.size)\t\(.path)"'
  ```

### リリース版の履歴

S3 の `release/history.jsonl` は、`history-get` の job が取り、`history-put` の job が条件付きの書き込みで戻す。どちらも environment `test-report-history` の変数でロールとバケットを知る。

- 大きさと行の数は、`claude-agent` で読む。10 行で約 225 MB

  ```bash
  bucket=$(aws cloudformation describe-stacks --stack-name pecot-test-report-history --query "Stacks[0].Outputs[?OutputKey=='BucketName'].OutputValue" --output text)
  aws s3api head-object --bucket "$bucket" --key release/history.jsonl
  ```

- `history-get` が `unreadable` のときは、レポートは空の履歴で作られ、S3 は変わらない。原因（ロールに入れない・S3 の失敗・読めない行）を job のログで見て直し、リリース版を作り直す
- `history-put` が条件で断られたときは、その run の後に別の run が履歴を書いている。新しい方の履歴が残っているので、やり直さない
- 書き損じた履歴は、バージョニングで 7 日の間、前の版に戻せる。`aws s3api list-object-versions` で版の ID を読み、`claude-agent` で前の版を写し直す
- 履歴を捨てて 1 回目から始めるときは、`release/history.jsonl` を消す

### 手元でレポートを作る

```bash
# 見たいテストスイートを動かす（例: pecot-tools:test-mcp）
pnpm exec nx run pecot-tools:test-mcp
python3 tools/ci/src/test_report/generate.py --local --output <作業ディレクトリ>
pnpm exec allure open <作業ディレクトリ>
```

- 結果の無いテストスイートは、名前を出して飛ばす。結果のあるテストスイートが 1 つも無ければ止まる
- 履歴は読まず、書かない

### Allure の版を上げるとき

`package.json` の `allure` を上げたら、次を見る。

| 見る所 | 理由 |
|---|---|
| `tools/docs-site/features/docs-site-screen-docs-site.feature` の、要件のテストの結果を開くシナリオ | `?tags=` の絞り込みを、作ったレポートを Chromium で開いて確かめる |
| `tools/ci/tests/test_report_generate.py` の `test_real_allure_keeps_history_of_a_test_name_with_line_separator` | 3.33.0 は、U+2028・U+2029 を含む履歴を次の回に読めない。`generate.py` がエスケープしている |
| `generate.py` の `read_history`・`_LINE_BREAK`・`_JS_TRIM` | Allure の履歴の読み方（readline と `trim()`）を写している。`test-report.yml` の history-get の確かめも使う |
| `allurerc.mjs` の `groupBy`・`defaultSortBy`・`reportLanguage`・`historyLimit` | 木の段・並び順・画面の言葉・履歴の数が変わりうる |
| `allurerc.mjs` の `categories` と、`tools/ci/tests/test_report_generate.py` の `test_real_allure_sorts_failures_into_categories_by_epic` | 規則の形（`matchers`）と当てる順、結果の無い既定の分類を出さない扱いが変わりうる |
| `tools/ci/tests/test_report_generate.py` の `test_real_allure_shows_only_environment_values_shared_by_all_lanes`・`test_real_allure_shows_no_environment_when_no_key_is_shared` | `generate.py` の環境の情報のまとめは、Allure の読み方に頼っている。結果のディレクトリを渡した順に読み、`environment.properties` を読むたびにメタデータを置き換え、コメントだけのファイルで空にする |
| `tools/ci/src/test_report/allure-result.sh` と、`test_bats_report.py` の `test_real_allure_reads_the_results` | bash のテストの結果のファイルは手で書いている。Allure の読み手が読む欄が変わりうる |
| `@allurereport/web-commons` の `generateTestingPyramidChart` の `DEFAULT_LAYERS` と、`@allurereport/charts-api` の `defaultChartsConfig` の `groupBy: "layer"` | テストのピラミッドと、`layer` でまとめる時間のグラフは、`layer` の値（テストのファイルのタグのテストレベル）で集める。`allurerc.mjs` の `charts` は `defaultChartsConfig` の写しに、ピラミッドの `layers` を足したもの。既定のグラフが変わったら、`charts` も合わせる |

## 管理者の設定

リポの管理者が設定する。エージェントは打つコマンドと画面の場所を示し、ユーザーが操作する。

| 対象 | 場所 | 値 |
|---|---|---|
| GitHub Pages | Settings → Pages → Build and deployment → Source | 「GitHub Actions」 |
| `pages-store` の ruleset | `.github/rulesets/pages-store.json` | 作成・更新・削除を止める。bypass は pages-store の App だけ |
| リリースのタグの ruleset | `.github/rulesets/release-tags.json` | `*-v*` の作成・更新・削除を止める。bypass は `pecot-release` の App だけ |
| pages-store の App | org の Settings → Developer settings → GitHub Apps → `pecot-pages-store` | 権限は Contents: write だけ。Webhook なし。このリポにだけ入れる |
| environment `pages-store` | Settings → Environments → `pages-store` | 変数 `PECOT_PAGES_STORE_APP_CLIENT_ID` と secret `PECOT_PAGES_STORE_APP_PRIVATE_KEY`。デプロイ先は「Selected branches and tags」で、種類が Branch の `main` だけ |
| environment `github-pages` | Settings → Environments → `github-pages` | デプロイ先は、種類が Branch の `main` だけ |
| environment `test-report-history` | Settings → Environments → `test-report-history` | 変数 `PECOT_TEST_REPORT_HISTORY_ROLE_ARN`・`PECOT_TEST_REPORT_HISTORY_BUCKET`（スタック `pecot-test-report-history` の Outputs の値）。secret は置かない。デプロイ先は「Selected branches and tags」で、種類が Branch の `main` だけ |

- ruleset を変えるときは、JSON を直してから次のコマンドで入れる。id は `gh api repos/pecotcraft/pecot/rulesets` で読む

  ```bash
  gh api -X PUT repos/pecotcraft/pecot/rulesets/<id> --input .github/rulesets/<名前>.json
  ```

- environment のデプロイ先の種類を Tag にしない。`main` という名前のタグが通る
- `pages-store` へ書くのは pages-store の App だけにする。リリースの App（`pecot-release`）は main とタグにも書けるので、使わない
- App の秘密鍵は environment `pages-store` の secret にだけ置く。リポの secret には置かない
