Feature: pr_restack

  スタックしたブランチを、base の最新の位置に rebase して push するツールです。w-pr が、親の PR の更新かマージの後に使用します。

  @req-pr_restack-001
  Rule: pr_restack は、別の PR の上にスタックしたブランチを、PR の差分が子の変更だけになるように、親のブランチの新しい先頭へスタックし直して push する

    @system-integration @scenario-pr_restack-001
    Scenario: 親のブランチ `feat/demo/11` に commit が追加されていると、子の commit を `feat/demo/11` の新しい先頭に移動して push する
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が開いている
      And remote の `feat/demo/11` に commit が 1 件追加されている
      When エージェントが、子のブランチをスタックし直す
      Then 子のブランチが、`feat/demo/11` の新しい先頭にスタックし直される
      And スタックし直したブランチが、remote に push される

    @system-integration @scenario-pr_restack-002
    Scenario: 子のブランチ `feat/demo/12` が remote に無いと、手元だけでスタックし直し、push しない
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されていない
      And 親の PR が開いている
      And remote の `feat/demo/11` に commit が 1 件追加されている
      When エージェントが、子のブランチをスタックし直す
      Then 子のブランチが、`feat/demo/11` の新しい先頭にスタックし直される
      And 子のブランチが、remote に作成されない

    @system @scenario-pr_restack-003
    Scenario: 親のブランチ `feat/demo/11` が強制 push で書き換えられていると、子の commit だけを `feat/demo/11` の新しい先頭に移動して push する
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が開いている
      And remote の `feat/demo/11` が、強制 push で別の commit に書き換えられている
      When エージェントが、子のブランチをスタックし直す
      Then 子のブランチが、`feat/demo/11` の新しい先頭にスタックし直される
      And スタックし直したブランチが、remote に push される

  @req-pr_restack-002
  Rule: pr_restack は、親の PR がマージされると、マージ済みの親の commit を PR の差分に残さず、子のブランチをマージ先のブランチへスタックし直す

    @system-integration @scenario-pr_restack-004
    Scenario: 親の PR が squash で開発ブランチの `main` にマージされていると、親の commit を除いて、`main` へスタックし直す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が、squash で `main` にマージされている
      And 親のブランチ `feat/demo/11` が、remote から削除されている
      When エージェントが、子のブランチをスタックし直す
      Then 子のブランチが、`main` の新しい先頭にスタックし直される
      And スタックし直したブランチが、remote に push される

    @system-integration @scenario-pr_restack-005
    Scenario: 親の PR のマージの後に、GitHub が remote の子のブランチを `main` の上に書き換えていると、push せずに、手元を remote のブランチに一致させる
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が、squash で `main` にマージされている
      And 親のブランチ `feat/demo/11` が、remote から削除されている
      And GitHub が、remote の `feat/demo/12` を `main` の上に書き換えている
      When エージェントが、子のブランチをスタックし直す
      Then 手元の子のブランチが、remote の子のブランチに一致する
      And スタックし直した先として、`main` が返される
      And remote の子のブランチが、変化しない

    @system-integration @scenario-pr_restack-006
    Scenario: 親の PR が開発ブランチ以外の `feat/demo/10` にマージされていると、`feat/demo/10` へスタックし直す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And `feat/demo/10`・`feat/demo/11`・`feat/demo/12` が、この順に 3 段でスタックされ、remote に push されている
      And 親の PR が、squash で `feat/demo/10` にマージされている
      And 親のブランチ `feat/demo/11` が、remote から削除されている
      When エージェントが、子のブランチをスタックし直す
      Then 子のブランチが、`feat/demo/10` の新しい先頭にスタックし直される
      And スタックし直したブランチが、remote に push される

    @system @scenario-pr_restack-007
    Scenario: 親の PR のマージの後に、GitHub が remote の子のブランチを `integration/demo` の上に書き換えていると、push せずに、手元を remote のブランチに一致させる
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が、`integration/demo` にマージされている
      And GitHub が、remote の `feat/demo/12` を `integration/demo` の上に書き換えている
      When エージェントが、子のブランチをスタックし直す
      Then 手元の子のブランチが、remote の子のブランチに一致する
      And スタックし直した先として、`integration/demo` が返される
      And 子のブランチが、push されない

  @req-pr_restack-003
  Rule: pr_restack は、スタックし直しが要らないブランチを変更せずに、up-to-date を返す

    @system-integration @scenario-pr_restack-008
    Scenario: 親のブランチに commit が追加されていないと、ブランチを変更せずに up-to-date を返す
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が開いている
      And remote の `feat/demo/11` が、スタックしたときから変化していない
      When エージェントが、子のブランチをスタックし直す
      Then `up-to-date` が返される
      And 手元の子のブランチが、変化しない
      And remote の子のブランチが、変化しない

    @system-integration @scenario-pr_restack-009
    Scenario: スタックし直した後にもう一度スタックし直すと、up-to-date を返す
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And remote の `feat/demo/11` に commit が 1 件追加されている
      And 子のブランチが、親のブランチの新しい先頭にスタックし直されている
      When エージェントが、子のブランチをスタックし直す
      Then `up-to-date` が返される

    @system-integration @scenario-pr_restack-010
    Scenario: 開発ブランチの `main` から作成したブランチをスタックし直すと、ブランチを変更せずに up-to-date を返す
      Given ブランチ `feat/demo/12` が、開発ブランチの `main` から作成され、remote に push されている
      And remote の `main` に commit が 1 件追加されている
      When エージェントが、ブランチをスタックし直す
      Then `up-to-date` が返される
      And スタックし直した先として、`main` が返される
      And 手元の子のブランチが、変化しない
      And remote の子のブランチが、変化しない

    @component-integration @scenario-pr_restack-057
    Scenario: `feat/demo/12` の作業の途中で `main` をチェックアウトしてスタックし直すと、スタックし直した先として `main` を返す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、前提の Issue のブランチ `feat/demo/11` から開始されている
      And 同じ worktree で、`main` がチェックアウトされている
      When エージェントが、ブランチをスタックし直す
      Then `up-to-date` が返される
      And スタックし直した先として、`main` が返される
      And 手元の `main` が、変化しない

  @req-pr_restack-004
  Rule: pr_restack は、追跡しているファイルに commit していない変更があると、変更を失わないように、スタックし直しを開始しない

    @system-integration @scenario-pr_restack-012
    Scenario: 追跡している `upper.txt` に commit していない変更があると、変更を維持して失敗を返す
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が開いている
      And remote の `feat/demo/11` に commit が 1 件追加されている
      And 作業ツリーの `upper.txt` に、commit していない変更がある
      When エージェントが、子のブランチをスタックし直す
      Then commit していない変更があることを理由に、失敗する
      And `upper.txt` の変更が残る
      And 手元の子のブランチが、変化しない

  @req-pr_restack-005
  Rule: `pr_restack` は、もし remote の子のブランチが手元に無い変更を持つなら、強制 push で消さずに、スタックし直す前の位置へ戻して停止する

    @system @scenario-pr_restack-013
    Scenario: remote の子のブランチに、手元に無い commit があると、push せずに、手元をスタックし直す前の位置に戻す
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が開いている
      And remote の `feat/demo/11` に commit が 1 件追加されている
      And remote の `feat/demo/12` に、手元に無い commit が 1 件追加されている
      When エージェントが、子のブランチをスタックし直す
      Then remote の子のブランチに、手元に無い commit があることを理由に、失敗する
      And remote の子のブランチが、変化しない
      And 手元の子のブランチが、スタックし直す前の位置に戻る

    @system-integration @scenario-pr_restack-066
    Scenario: remote の子のブランチに、`only-in-merge.txt` を変更したマージコミットが追加されていると、push せずに、手元をスタックし直す前の位置に戻す
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が開いている
      And remote の `feat/demo/11` に commit が 1 件追加されている
      And remote の `feat/demo/12` に、`main` をマージしたマージコミットが追加されている
      And 追加されたマージコミットだけに、`only-in-merge.txt` の変更がある
      When エージェントが、子のブランチをスタックし直す
      Then remote の子のブランチに、手元に無い commit があることを理由に、失敗する
      And remote の子のブランチが、変化しない
      And 手元の子のブランチが、スタックし直す前の位置に戻る

  @req-pr_restack-006
  Rule: pr_restack は、コンフリクトすると停止し、解消の後の続行と、スタックし直す前の位置への復元のどちらも受け付ける

    @system-integration @scenario-pr_restack-014
    Scenario: `upper.txt` のコンフリクトを解消して続行すると、スタックし直しを完了して push する
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And remote の `feat/demo/11` に、`upper.txt` の別の変更が追加されている
      And 前回のスタックし直しが、`upper.txt` のコンフリクトで停止している
      And 利用者が、`upper.txt` のコンフリクトを解消した
      When エージェントが、停止しているスタックし直しを続行する
      Then 子のブランチが、`feat/demo/11` の新しい先頭にスタックし直される
      And スタックし直したブランチが、remote に push される

    @system-integration @scenario-pr_restack-015
    Scenario: `upper.txt` のコンフリクトを解消せずに続行すると、もう一度 `upper.txt` をコンフリクトしたファイルとして返す
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And remote の `feat/demo/11` に、`upper.txt` の別の変更が追加されている
      And 前回のスタックし直しが、`upper.txt` のコンフリクトで停止している
      When エージェントが、停止しているスタックし直しを続行する
      Then コンフリクトしたファイルとして、`upper.txt` が返される

    @system-integration @scenario-pr_restack-016
    Scenario: 停止しているスタックし直しを中止すると、スタックし直す前の位置に戻す
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And remote の `feat/demo/11` に、`upper.txt` の別の変更が追加されている
      And 前回のスタックし直しが、`upper.txt` のコンフリクトで停止している
      When エージェントが、停止しているスタックし直しを中止する
      Then スタックし直しが中止される
      And 手元の子のブランチが、スタックし直す前の位置に戻る
      And rebase の途中の状態が残らない

    @system-integration @scenario-pr_restack-017
    Scenario: 停止しているスタックし直しがあるのに、新しくスタックし直すと、続行か中止を選択するように案内する
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And remote の `feat/demo/11` に、`upper.txt` の別の変更が追加されている
      And 前回のスタックし直しが、`upper.txt` のコンフリクトで停止している
      When エージェントが、子のブランチをスタックし直す
      Then 停止しているスタックし直しがあることを理由に、失敗する
      And スタックし直しを続行するか中止するように案内される
      And rebase の途中の状態が、変化しない

    @system-integration @scenario-pr_restack-018
    Scenario: 利用者が停止した rebase を完了した後に続行すると、push だけを実行する
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And remote の `feat/demo/11` に、`upper.txt` の別の変更が追加されている
      And 前回のスタックし直しが、`upper.txt` のコンフリクトで停止している
      And 利用者が、`upper.txt` のコンフリクトを解消した
      And 利用者が、停止した rebase を完了した
      When エージェントが、停止しているスタックし直しを続行する
      Then 子のブランチが、`feat/demo/11` の新しい先頭にスタックし直される
      And スタックし直したブランチが、remote に push される

    @system-integration @scenario-pr_restack-019
    Scenario: 停止しているスタックし直しが無いのに続行すると、失敗を返す
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      When エージェントが、停止しているスタックし直しを続行する
      Then 停止しているスタックし直しが無いことを理由に、失敗する
      And 手元の子のブランチが、変化しない

  @req-pr_restack-007
  Rule: pr_restack は、利用者が自分で開始した rebase の途中では、その rebase を変更せずに、git のコマンドでの終了を案内する

    @system-integration @scenario-pr_restack-020
    Scenario: 利用者が開始した rebase が停止しているときにスタックし直すと、git のコマンドで終了するように案内する
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が開いている
      And 利用者が開始した rebase が、コンフリクトで停止している
      When エージェントが、子のブランチをスタックし直す
      Then 利用者が開始した rebase が終了していないことを理由に、失敗する
      And git のコマンドで、rebase を続行するか中止するように案内される
      And rebase の途中の状態が、変化しない

    @system-integration @scenario-pr_restack-021
    Scenario: 利用者が開始した rebase が停止しているときにスタックし直しを続行しても、git のコマンドで終了するように案内する
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And 利用者が開始した rebase が、コンフリクトで停止している
      When エージェントが、停止しているスタックし直しを続行する
      Then 利用者が開始した rebase が終了していないことを理由に、失敗する
      And git のコマンドで、rebase を続行するか中止するように案内される
      And rebase の途中の状態が、変化しない

    @system-integration @scenario-pr_restack-022
    Scenario: スタックし直しの停止を利用者が中止し、別の rebase を開始した後に続行すると、利用者の rebase を変更しない
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And remote の `feat/demo/11` に、`upper.txt` の別の変更が追加されている
      And 前回のスタックし直しが、`upper.txt` のコンフリクトで停止している
      And 利用者が、停止した rebase を中止した
      And 利用者が開始した rebase が、コンフリクトで停止している
      When エージェントが、停止しているスタックし直しを続行する
      Then 利用者が開始した rebase が終了していないことを理由に、失敗する
      And rebase の途中の状態が、変化しない
      And remote の子のブランチが、変化しない

  @req-pr_restack-008
  Rule: pr_restack は、push の失敗の後に呼び直すと、commit を重複させずに、push から再開する

    @system-integration @scenario-pr_restack-023
    Scenario: remote が push を拒否すると、手元をスタックし直した状態で維持して、失敗を返す
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が、squash で `main` にマージされている
      And 親のブランチ `feat/demo/11` が、remote から削除されている
      And remote が、push を拒否する状態になっている
      When エージェントが、子のブランチをスタックし直す
      Then push が拒否されたことを理由に、失敗する
      And 手元の子のブランチが、`main` の先頭にスタックし直された状態で残る
      And remote の子のブランチが、変化しない

    @system-integration @scenario-pr_restack-024
    Scenario: push が拒否された後にもう一度スタックし直すと、push して完了する
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が、squash で `main` にマージされている
      And 親のブランチ `feat/demo/11` が、remote から削除されている
      And 前回のスタックし直しの push が、remote に拒否されている
      And remote が、push を受け付ける状態に戻っている
      When エージェントが、子のブランチをスタックし直す
      Then 子のブランチが、`main` の新しい先頭にスタックし直される
      And スタックし直したブランチが、remote に push される

    @system-integration @scenario-pr_restack-025
    Scenario: push が拒否された後に親の PR が squash で `main` にマージされていると、古い親の commit を除いて、`main` へスタックし直す
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And remote の `feat/demo/11` に commit が 1 件追加されている
      And 前回のスタックし直しの push が、remote に拒否されている
      And remote が、push を受け付ける状態に戻っている
      And 親の PR が、squash で `main` にマージされている
      And 親のブランチ `feat/demo/11` が、remote から削除されている
      When エージェントが、子のブランチをスタックし直す
      Then 子のブランチが、`main` の新しい先頭にスタックし直される
      And スタックし直したブランチが、remote に push される

    @system-integration @scenario-pr_restack-026
    Scenario: push が 10 分で終了しないと、git を終了させて、手動の push を案内する
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And remote の `feat/demo/11` に commit が 1 件追加されている
      And push の前に実行される Git のフックが、終了しない状態になっている
      When エージェントが、子のブランチをスタックし直す
      Then push が 10 分で終了しないことを理由に、失敗する
      And 子のブランチを手動で push するコマンドが案内される

    @system-integration @scenario-pr_restack-027
    Scenario: push の時間切れの後に、利用者が手動で push していると、手元と remote の一致を返す
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And remote の `feat/demo/11` に commit が 1 件追加されている
      And 前回のスタックし直しの push が、時間切れになっている
      And 利用者が、案内されたコマンドで `feat/demo/12` を push した
      When エージェントが、子のブランチをスタックし直す
      Then 手元の子のブランチが、remote の子のブランチに一致する

  @req-pr_restack-009
  Rule: pr_restack は、親の PR がマージされずに親のブランチが削除されていると、スタックし直す先が無いので停止する

    @system-integration @scenario-pr_restack-028
    Scenario: 親の PR がマージされずに閉じ、親のブランチが削除されていると、失敗を返す
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が、マージされずに閉じている
      And 親のブランチ `feat/demo/11` が、remote から削除されている
      When エージェントが、子のブランチをスタックし直す
      Then 親の PR がマージされずに、親のブランチが削除されたことを理由に、失敗する
      And 手元の子のブランチが、変化しない

    @system-integration @scenario-pr_restack-029
    Scenario: 親のブランチの PR が 1 件も無く、親のブランチが削除されていると、失敗を返す
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And 親のブランチの PR が、1 件も無い
      And 親のブランチ `feat/demo/11` が、remote から削除されている
      When エージェントが、子のブランチをスタックし直す
      Then 親のブランチが削除され、マージ済みの PR も無いことを理由に、失敗する

  @req-pr_restack-010
  Rule: pr_restack は、開発ブランチへスタックし直した PR がマージで Issue を閉じるように、PR の本文の保存し直しを案内する

    @system-integration @scenario-pr_restack-030
    Scenario: 子の PR の本文に `Closes` があると、子の PR の本文の保存し直しを案内する
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が、squash で `main` にマージされている
      And 親のブランチ `feat/demo/11` が、remote から削除されている
      And 子の PR が開いていて、マージ先が `main` になっている
      And 子の PR の本文に、`Closes` がある
      When エージェントが、子のブランチをスタックし直す
      Then 子のブランチが、`main` の新しい先頭にスタックし直される
      And 子の PR の本文を、変更せずに保存し直すように案内される

    @system-integration @scenario-pr_restack-031
    Scenario: GitHub が remote の子のブランチを書き換えていて、手元を一致させるだけのときも、子の PR の本文の保存し直しを案内する
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が、squash で `main` にマージされている
      And 親のブランチ `feat/demo/11` が、remote から削除されている
      And GitHub が、remote の `feat/demo/12` を `main` の上に書き換えている
      And 子の PR が開いていて、マージ先が `main` になっている
      And 子の PR の本文に、`Closes` がある
      When エージェントが、子のブランチをスタックし直す
      Then 手元の子のブランチが、remote の子のブランチに一致する
      And 子の PR の本文を、変更せずに保存し直すように案内される

    @system-integration @scenario-pr_restack-032
    Scenario: 子の PR のマージ先が親のブランチのままだと、マージ先を `main` に変更して保存し直すように案内する
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が、squash で `main` にマージされている
      And 親のブランチ `feat/demo/11` が、remote から削除されている
      And 子の PR が開いていて、マージ先が `feat/demo/11` になっている
      And 子の PR の本文に、`Closes` がある
      When エージェントが、子のブランチをスタックし直す
      Then 子の PR のマージ先を `main` に変更し、本文を変更せずに保存し直すように案内される

    @system-integration @scenario-pr_restack-033
    Scenario: 子の PR の本文に `Closes` が無いと、保存し直しを案内しない
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が、squash で `main` にマージされている
      And 親のブランチ `feat/demo/11` が、remote から削除されている
      And 子の PR が開いていて、マージ先が `main` になっている
      And 子の PR の本文に、`Closes` が無い
      When エージェントが、子のブランチをスタックし直す
      Then 子のブランチが、`main` の新しい先頭にスタックし直される
      And 子の PR の保存し直しが案内されない
      And スタックし直しの警告が表示されない

    @system-integration @scenario-pr_restack-034
    Scenario: 子の PR を読み取っていないと、子の PR を読み取るように警告する
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が、squash で `main` にマージされている
      And 親のブランチ `feat/demo/11` が、remote から削除されている
      When エージェントが、子の PR を読み取らずに、子のブランチをスタックし直す
      Then 子のブランチが、`main` の新しい先頭にスタックし直される
      And 子の PR の保存し直しが案内されない
      And 子の PR を、公式の MCP のツール `pull_request_read` で読み取るように警告される

    @system-integration @scenario-pr_restack-035
    Scenario: 親のブランチの新しい先頭にスタックし直すと、保存し直しと警告を返さない
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が開いている
      And remote の `feat/demo/11` に commit が 1 件追加されている
      When エージェントが、子のブランチをスタックし直す
      Then 子のブランチが、`feat/demo/11` の新しい先頭にスタックし直される
      And 子の PR の保存し直しが案内されない
      And スタックし直しの警告が表示されない

    @system-integration @scenario-pr_restack-036
    Scenario: コンフリクトの後に続行して `main` へのスタックし直しを完了したときも、子の PR の本文の保存し直しを案内する
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And remote の `main` に、`upper.txt` の別の変更が追加されている
      And 親の PR が、squash で `main` にマージされている
      And 親のブランチ `feat/demo/11` が、remote から削除されている
      And 前回のスタックし直しが、`upper.txt` のコンフリクトで停止している
      And 利用者が、`upper.txt` のコンフリクトを解消した
      And 子の PR が開いていて、マージ先が `main` になっている
      And 子の PR の本文に、`Closes` がある
      When エージェントが、停止しているスタックし直しを続行する
      Then 子のブランチが、`main` の新しい先頭にスタックし直される
      And 子の PR の本文を、変更せずに保存し直すように案内される

  @req-pr_restack-011
  Rule: pr_restack は、親の PR の読み取りの結果が reads に無いと、読み取りに使用するツールと入力を返す

    @system-integration @scenario-pr_restack-037
    Scenario: 親の PR を読み取っていないと、読み取りに使用する list_pull_requests と、その入力を案内する
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      When エージェントが、親の PR を読み取らずに、子のブランチをスタックし直す
      Then 親の PR を、`list_pull_requests` に親のブランチ `feat/demo/11` を指定して読み取るように案内される
      And 手元の子のブランチが、変化しない

  @req-pr_restack-012
  Rule: `pr_restack` は、もし base のブランチが削除され、そのブランチの PR の読み取りの結果が reads に無いなら、読み取りに使用するツールと入力を返す

    @system @scenario-pr_restack-038
    Scenario: `feat/demo/10` の PR を読み取らずにスタックし直すと、ブランチを変更せずに、`feat/demo/10` の PR の読み取りを案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And `feat/demo/10`・`feat/demo/11`・`feat/demo/12` が、この順に 3 段でスタックされ、remote に push されている
      And 親の PR が、squash で `feat/demo/10` にマージされている
      And ブランチ `feat/demo/10` が、remote から削除されている
      When エージェントが、`feat/demo/10` の PR を読み取らずに、子のブランチをスタックし直す
      Then `feat/demo/10` の PR を、`list_pull_requests` で読み取るように案内される
      And 手元の子のブランチが、変化しない

    @system @scenario-pr_restack-039
    Scenario: `feat/demo/10` の PR が 1 件も無いと、ブランチを変更せずに、`feat/demo/10` の PR の読み取りと、利用者への確認を案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And `feat/demo/10`・`feat/demo/11`・`feat/demo/12` が、この順に 3 段でスタックされ、remote に push されている
      And 親の PR が、squash で `feat/demo/10` にマージされている
      And `feat/demo/10` の PR が、1 件も無い
      And ブランチ `feat/demo/10` が、remote から削除されている
      When エージェントが、子のブランチをスタックし直す
      Then `feat/demo/10` の PR を、`list_pull_requests` で読み取るように案内される
      And 読み取りの結果が空なら、利用者に確認するように案内される
      And 手元の子のブランチが、変化しない

    @system @scenario-pr_restack-047
    Scenario: `integration/demo` の PR を読み取らずにスタックし直すと、ブランチを変更せずに、`integration/demo` の PR の読み取りを案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` が、親の PR のマージ先の `integration/demo` へスタックし直されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And ブランチ `integration/demo` が、remote から削除されている
      When エージェントが、`integration/demo` の PR を読み取らずに、子のブランチをスタックし直す
      Then `integration/demo` の PR を、`list_pull_requests` で読み取るように案内される
      And 手元の子のブランチが、変化しない

    @system @scenario-pr_restack-048
    Scenario: `integration/demo` の PR が 1 件も無いと、ブランチを変更せずに、`integration/demo` の PR の読み取りと、利用者への確認を案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` が、親の PR のマージ先の `integration/demo` へスタックし直されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And `integration/demo` の PR が、1 件も無い
      And ブランチ `integration/demo` が、remote から削除されている
      When エージェントが、子のブランチをスタックし直す
      Then `integration/demo` の PR を、`list_pull_requests` で読み取るように案内される
      And 読み取りの結果が空なら、利用者に確認するように案内される
      And 手元の子のブランチが、変化しない

  @req-pr_restack-013
  Rule: `pr_restack` は、base のブランチが、そのブランチの PR のマージの後に削除されると、そのブランチの PR のマージ先を base とする

    @system-integration @scenario-pr_restack-040
    Scenario: `feat/demo/10` が `main` へマージされて削除された後に、子のブランチをスタックし直すと、`main` へスタックし直す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And `feat/demo/10`・`feat/demo/11`・`feat/demo/12` が、この順に 3 段でスタックされ、remote に push されている
      And 親の PR が、squash で `feat/demo/10` にマージされている
      And `feat/demo/10` の PR が、squash で `main` にマージされている
      And ブランチ `feat/demo/10` が、remote から削除されている
      When エージェントが、子のブランチをスタックし直す
      Then 子のブランチが、`main` の新しい先頭にスタックし直される
      And スタックし直したブランチが、remote に push される

    @system @scenario-pr_restack-041
    Scenario: `feat/demo/10` が開発ブランチ以外の `feat/demo/9` へマージされて削除された後に、子のブランチをスタックし直すと、`feat/demo/9` へスタックし直す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And `feat/demo/9`・`feat/demo/10`・`feat/demo/11`・`feat/demo/12` が、この順に 4 段でスタックされ、remote に push されている
      And 親の PR が、squash で `feat/demo/10` にマージされている
      And `feat/demo/10` の PR が、squash で `feat/demo/9` にマージされている
      And ブランチ `feat/demo/10` が、remote から削除されている
      When エージェントが、子のブランチをスタックし直す
      Then 子のブランチが、`feat/demo/9` の新しい先頭にスタックし直される
      And スタックし直したブランチが、remote に push される

    @system-integration @scenario-pr_restack-042
    Scenario: `feat/demo/10` と `feat/demo/9` が順にマージされて削除された後に、子のブランチをスタックし直すと、`main` へスタックし直す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And `feat/demo/9`・`feat/demo/10`・`feat/demo/11`・`feat/demo/12` が、この順に 4 段でスタックされ、remote に push されている
      And 親の PR が、squash で `feat/demo/10` にマージされている
      And `feat/demo/10` の PR が、squash で `feat/demo/9` にマージされている
      And `feat/demo/9` の PR が、squash で `main` にマージされている
      And ブランチ `feat/demo/10` が、remote から削除されている
      And ブランチ `feat/demo/9` が、remote から削除されている
      When エージェントが、子のブランチをスタックし直す
      Then 子のブランチが、`main` の新しい先頭にスタックし直される
      And スタックし直したブランチが、remote に push される

    @system-integration @scenario-pr_restack-049
    Scenario: `integration/demo` へスタックし直した後に、`integration/demo` が `main` へマージされて削除されていると、`main` へスタックし直す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` が、親の PR のマージ先の `integration/demo` へスタックし直されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And `integration/demo` の PR が、squash で `main` にマージされている
      And ブランチ `integration/demo` が、remote から削除されている
      When エージェントが、子のブランチをスタックし直す
      Then 子のブランチが、`main` の新しい先頭にスタックし直される
      And スタックし直したブランチが、remote に push される

    @system @scenario-pr_restack-050
    Scenario: `integration/demo` から開始した作業で、`integration/demo` が `main` へマージされて削除されていると、`main` へスタックし直す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`integration/demo` から開始されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And `integration/demo` の PR が、squash で `main` にマージされている
      And ブランチ `integration/demo` が、remote から削除されている
      When エージェントが、ブランチをスタックし直す
      Then 子のブランチが、`main` の新しい先頭にスタックし直される
      And スタックし直したブランチが、remote に push される

  @req-pr_restack-014
  Rule: `pr_restack` は、もし親の PR のブランチ以外の base がマージ前に削除されたなら、base を推測せずに、そのブランチが未マージで利用者への確認が必要なことを返す

    @system-integration @scenario-pr_restack-043
    Scenario: `feat/demo/10` が PR のマージ前に削除された状態で、子のブランチをスタックし直すと、ブランチを変更せずに失敗を返す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And `feat/demo/10`・`feat/demo/11`・`feat/demo/12` が、この順に 3 段でスタックされ、remote に push されている
      And 親の PR が、squash で `feat/demo/10` にマージされている
      And `feat/demo/10` の PR が、マージされずに閉じている
      And ブランチ `feat/demo/10` が、remote から削除されている
      When エージェントが、子のブランチをスタックし直す
      Then `feat/demo/10` の PR がマージされずに、`feat/demo/10` が削除されたことを理由に、失敗する
      And `feat/demo/10` の変更の扱いを、利用者に確認するように案内される
      And 手元の子のブランチが、変化しない

    @system-integration @scenario-pr_restack-051
    Scenario: `integration/demo` が PR のマージ前に削除された状態で、子のブランチをスタックし直すと、ブランチを変更せずに失敗を返す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` が、親の PR のマージ先の `integration/demo` へスタックし直されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And `integration/demo` の PR が、マージされずに閉じている
      And ブランチ `integration/demo` が、remote から削除されている
      When エージェントが、子のブランチをスタックし直す
      Then `integration/demo` の PR がマージされずに、`integration/demo` が削除されたことを理由に、失敗する
      And `integration/demo` の変更の扱いを、利用者に確認するように案内される
      And 手元の子のブランチが、変化しない

    @system @scenario-pr_restack-052
    Scenario: `integration/demo` の過去の PR が `main` へマージされていても、最新の PR がマージされずに閉じていると、ブランチを変更せずに失敗を返す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` が、親の PR のマージ先の `integration/demo` へスタックし直されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And `integration/demo` の過去の PR が、`main` にマージされている
      And `integration/demo` の最新の PR が、マージされずに閉じている
      And ブランチ `integration/demo` が、remote から削除されている
      When エージェントが、子のブランチをスタックし直す
      Then `integration/demo` の PR がマージされずに、`integration/demo` が削除されたことを理由に、失敗する
      And `integration/demo` の変更の扱いを、利用者に確認するように案内される
      And 手元の子のブランチが、変化しない

  @req-pr_restack-015
  Rule: `pr_restack` は、開発ブランチでも前提の Issue のブランチでもない remote のブランチの上で作業している間、そのブランチを base とする

    @system-integration @scenario-pr_restack-044
    Scenario: `integration/demo` へスタックし直した後に、`integration/demo` に commit が追加されていると、`integration/demo` の新しい先頭へスタックし直す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` が、親の PR のマージ先の `integration/demo` へスタックし直されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And remote の `integration/demo` に commit が 1 件追加されている
      When エージェントが、ブランチをスタックし直す
      Then 子のブランチが、`integration/demo` の新しい先頭にスタックし直される
      And スタックし直したブランチが、remote に push される

    @system @scenario-pr_restack-045
    Scenario: `integration/demo` へスタックし直した後に、`integration/demo` に commit が追加されていないと、スタックし直した先として `integration/demo` を返す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` が、親の PR のマージ先の `integration/demo` へスタックし直されている
      And ブランチ `feat/demo/12` が、remote に push されている
      When エージェントが、ブランチをスタックし直す
      Then `up-to-date` が返される
      And スタックし直した先として、`integration/demo` が返される

    @system @scenario-pr_restack-046
    Scenario: 前提の Issue が無い作業を `feat/demo/10` から開始した後に、`feat/demo/10` に commit が追加されていると、`feat/demo/10` の新しい先頭へスタックし直す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`feat/demo/10` から開始されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And remote の `feat/demo/10` に commit が 1 件追加されている
      When エージェントが、ブランチをスタックし直す
      Then 子のブランチが、`feat/demo/10` の新しい先頭にスタックし直される
      And スタックし直したブランチが、remote に push される

  @req-pr_restack-016
  Rule: `pr_restack` は、開発ブランチ以外で作業している間、もし別のブランチの作業の記録があるか Issue のブランチに記録が無いなら、ブランチを変更せずに作業を開始したブランチの記録を案内する

    @component-integration @scenario-pr_restack-053
    Scenario: `feat/demo/12` の作業の途中で `feat/demo/11` をチェックアウトしてスタックし直すと、`feat/demo/11` の作業を開始したブランチの記録を案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/11` が、`feat/demo/10` から作成され、remote に push されている
      And ブランチ `feat/demo/12` の作業が、前提の Issue のブランチ `feat/demo/11` から開始されている
      And 同じ worktree で、`feat/demo/11` がチェックアウトされている
      When エージェントが、ブランチをスタックし直す
      Then `feat/demo/11` の作業を開始したブランチを記録するように案内される
      And 手元の `feat/demo/11` が、変化しない

    @component-integration @scenario-pr_restack-054
    Scenario: `feat/demo/12` の作業の途中で、`main` から作成した `feat/demo/30` をチェックアウトしてスタックし直すと、`feat/demo/30` の作業を開始したブランチの記録を案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/30` が、`main` から作成され、remote に push されている
      And ブランチ `feat/demo/12` の作業が、前提の Issue のブランチ `feat/demo/11` から開始されている
      And 同じ worktree で、`feat/demo/30` がチェックアウトされている
      When エージェントが、ブランチをスタックし直す
      Then `feat/demo/30` の作業を開始したブランチを記録するように案内される
      And 手元の `feat/demo/30` が、変化しない

    @component-integration @scenario-pr_restack-055
    Scenario: 作業の開始が記録されていない `feat/demo/12` をスタックし直すと、作業を開始したブランチの記録を案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` が、作業の開始を記録せずに、`feat/demo/11` から作成されている
      And remote の `feat/demo/11` に commit が 1 件追加されている
      When エージェントが、ブランチをスタックし直す
      Then `feat/demo/12` の作業を開始したブランチを記録するように案内される
      And 手元の `feat/demo/12` が、変化しない

    @component-integration @scenario-pr_restack-056
    Scenario: `feat/demo/12` の作業の途中で、番号の無い `topic` をチェックアウトしてスタックし直すと、作業を開始したブランチの記録を案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、前提の Issue のブランチ `feat/demo/11` から開始されている
      And 同じ worktree で、`topic` がチェックアウトされている
      When エージェントが、ブランチをスタックし直す
      Then 作業を開始したブランチを記録するように案内される
      And 手元の `topic` が、変化しない

  @req-pr_restack-017
  Rule: `pr_restack` は、もし base の PR のマージ先へのスタックし直しで未マージの commit が失われるなら、ブランチを変更せずに、commit の扱いを利用者に確認するように案内する

    @system-integration @scenario-pr_restack-058
    Scenario: `feat/demo/11` の PR のマージの後に、`feat/demo/11` に commit が追加されていると、追加された commit の扱いを利用者に確認するように案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And `feat/demo/11` の PR が、squash で `main` にマージされている
      And PR のマージの後に、`feat/demo/11` に commit が 1 件追加されている
      And 追加された commit の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And ブランチ `feat/demo/11` が、remote から削除されている
      When エージェントが、子のブランチをスタックし直す
      Then 未マージの commit として、追加された commit が案内される
      And 未マージの commit の扱いを、利用者に確認するように案内される
      And 手元の子のブランチが、変化しない
      And remote の子のブランチが、変化しない

    @system @scenario-pr_restack-059
    Scenario: `integration/demo` の PR のマージの後に、`integration/demo` に commit が追加されていると、追加された commit の扱いを利用者に確認するように案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And `integration/demo` の PR が、squash で `main` にマージされている
      And PR のマージの後に、`integration/demo` に commit が 1 件追加されている
      And ブランチ `feat/demo/12` の作業が、追加された commit の上から開始され、remote に push されている
      And ブランチ `integration/demo` が、remote から削除されている
      When エージェントが、ブランチをスタックし直す
      Then 未マージの commit として、追加された commit が案内される
      And 未マージの commit の扱いを、利用者に確認するように案内される
      And 手元の子のブランチが、変化しない
      And remote の子のブランチが、変化しない

    @system @scenario-pr_restack-060
    Scenario: 追加された commit の PR がマージされずに閉じていると、追加された commit の扱いを利用者に確認するように案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And `feat/demo/11` の 1 件目の PR が、squash で `main` にマージされている
      And 1 件目の PR のマージの後に、`feat/demo/11` に commit が 1 件追加されている
      And 追加された commit の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And `feat/demo/11` の 2 件目の PR が、マージされずに閉じている
      And ブランチ `feat/demo/11` が、remote から削除されている
      When エージェントが、子のブランチをスタックし直す
      Then 未マージの commit として、追加された commit が案内される
      And 未マージの commit の扱いを、利用者に確認するように案内される
      And 手元の子のブランチが、変化しない

    @system-integration @scenario-pr_restack-061
    Scenario: PR のマージの後に、`feat/demo/11` が `main` の上の新しい commit に書き換えられていると、新しい commit の扱いを利用者に確認するように案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And `feat/demo/11` の PR が、squash で `main` にマージされている
      And PR のマージの後に、`feat/demo/11` が、強制 push で `main` の上の新しい commit に書き換えられている
      And 新しい commit の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And ブランチ `feat/demo/11` が、remote から削除されている
      When エージェントが、子のブランチをスタックし直す
      Then 未マージの commit として、新しい commit が案内される
      And 未マージの commit の扱いを、利用者に確認するように案内される
      And 手元の子のブランチが、変化しない

    @system-integration @scenario-pr_restack-062
    Scenario: `feat/demo/10` のマージの後に `feat/demo/11` が `feat/demo/10` へマージされていると、`feat/demo/11` の commit の扱いを利用者に確認するよう案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And `feat/demo/10`・`feat/demo/11`・`feat/demo/12` が、この順に 3 段でスタックされ、remote に push されている
      And `feat/demo/10` の PR が、squash で `main` にマージされている
      And `feat/demo/10` の PR のマージの後に、`feat/demo/11` の PR が、`feat/demo/10` にマージされている
      And ブランチ `feat/demo/10` とブランチ `feat/demo/11` が、remote から削除されている
      When エージェントが、子のブランチをスタックし直す
      Then 未マージの commit として、`feat/demo/11` の commit が案内される
      And 未マージの commit の扱いを、利用者に確認するように案内される
      And 手元の子のブランチが、変化しない

  @req-pr_restack-018
  Rule: `pr_restack` は、もしスタックし直しで子のブランチから削除した commit がマージ済みかを特定できないなら、削除した commit を警告に表示する

    @system @scenario-pr_restack-063
    Scenario: PR のマージの前に `feat/demo/11` の commit が書き換えられていると、`main` へスタックし直し、書き換えの前の commit を警告に表示する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And `feat/demo/11` の commit が、強制 push で書き換えられている
      And 書き換えの後に、`feat/demo/11` の PR が、squash で `main` にマージされている
      And ブランチ `feat/demo/11` が、remote から削除されている
      When エージェントが、子のブランチをスタックし直す
      Then 子のブランチが、`main` の新しい先頭にスタックし直される
      And 子のブランチから削除した commit として、書き換えの前の commit が、警告に表示される

    @system-integration @scenario-pr_restack-067
    Scenario: PR のマージの前に `integration/demo` の commit が書き換えられていると、`main` へスタックし直し、書き換えの前の commit を警告に表示する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`integration/demo` から開始され、remote に push されている
      And `integration/demo` の commit が、強制 push で書き換えられている
      And 書き換えの後に、`integration/demo` の PR が、squash で `main` にマージされている
      And ブランチ `integration/demo` が、remote から削除されている
      When エージェントが、ブランチをスタックし直す
      Then 子のブランチが、`main` の新しい先頭にスタックし直される
      And 子のブランチから削除した commit として、書き換えの前の commit が、警告に表示される

  @req-pr_restack-019
  Rule: `pr_restack` は、もしマージコミットだけにある変更がスタックし直しで失われるなら、push の前に、変更のあるファイルを案内する

    @system-integration @scenario-pr_restack-064
    Scenario: `main` をマージしたマージコミットだけに `only-in-merge.txt` の変更があると、手元をスタックし直す前の位置に戻し、`only-in-merge.txt` を案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` で、`main` をマージしたマージコミットが作成されている
      And マージコミットだけに、`only-in-merge.txt` の変更がある
      And 親の PR が、squash で `main` にマージされている
      And 親のブランチ `feat/demo/11` が、remote から削除されている
      When エージェントが、子のブランチをスタックし直す
      Then マージコミットだけに変更があるファイルとして、`only-in-merge.txt` が案内される
      And 手動でスタックし直し、`only-in-merge.txt` の変更を commit してから、もう一度スタックし直すように案内される
      And 手元の子のブランチが、スタックし直す前の位置に戻る
      And remote の子のブランチが、変化しない

    @system @scenario-pr_restack-065
    Scenario: `upper.txt` のコンフリクトで停止したときに、マージコミットだけに `only-in-merge.txt` の変更があると、`only-in-merge.txt` も案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` で、`main` をマージしたマージコミットが作成されている
      And マージコミットだけに、`only-in-merge.txt` の変更がある
      And 親の PR が開いている
      And remote の `feat/demo/11` に、`upper.txt` の別の変更が追加されている
      When エージェントが、子のブランチをスタックし直す
      Then コンフリクトしたファイルとして、`upper.txt` が返される
      And マージコミットだけに変更があるファイルとして、`only-in-merge.txt` が案内される
