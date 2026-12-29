Feature: slide_convert

  Slidev のスライドを、PowerPoint のファイル（PPTX）に変換するツールです。v-slidev が、スライドを PPTX で出力するときに使用します。

  @req-slide_convert-002
  Rule: slide_convert は、スライドデッキを、文字の編集とリンクの表示ができ、使用したフォントを埋め込んだ PPTX に変換する

    @system-integration
    Scenario: クリックすると項目を表示するスライドを、クリックの回数に応じて複数のスライドに変換する
      Given Slidev のプロジェクト `/work/talk` に 3 枚のスライドがあり、2 枚目はクリックを 1 回すると項目を表示する
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "out_path": "/work/talk.pptx"}
        """
      Then `/work/talk.pptx` が作成され、結果の `output` がそのパスになる
      And PPTX のスライドは 4 枚で、1 枚目、2 枚目のクリック前、2 枚目のクリック後、3 枚目の順に並ぶ
      And 各スライドの見出しは画像ではなく文字として PPTX に含まれる

    @system-integration
    Scenario: リンクをスライドに設定すると、PPTX の同じ文字からリンク先を開ける
      Given Slidev のプロジェクト `/work/talk` に、文字 `Spec` から `https://example.com` へのリンクを含むスライドがある
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "out_path": "/work/talk.pptx"}
        """
      Then PPTX の文字 `Spec` に、`https://example.com` へのリンクが設定される

    @system-integration
    Scenario: routerMode に hash を指定したスライドデッキも、すべてのスライドを変換する
      Given Slidev のプロジェクト `/work/talk` に 3 枚のスライドがあり、`slides.md` に `routerMode: hash` を指定している
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "out_path": "/work/talk.pptx"}
        """
      Then PPTX のスライドは 3 枚で、見出しは `slides.md` と同じ順に並ぶ

    @system-integration
    Scenario: スライドによって使用するフォントが異なっていても、すべてのフォントを PPTX に埋め込む
      Given Slidev のプロジェクト `/work/talk` の 1 枚目は本文のフォントだけを使用し、2 枚目は見出しのフォントも使用している
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "out_path": "/work/talk.pptx"}
        """
      Then PPTX に、本文と見出しの両方のフォントが埋め込まれる

    @system
    Scenario: 2 枚のスライドデッキを変換すると、slides.md と同じ順の 2 枚の PPTX を作成する
      Given Slidev のプロジェクト `/work/talk` の `slides.md` に、見出しが `売上の概要` と `今後の予定` の 2 枚のスライドがこの順にある
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "out_path": "/work/talk.pptx"}
        """
      Then `/work/talk.pptx` のスライドが 2 枚になる
      And PPTX の見出しの文字が `売上の概要`、`今後の予定` の順に並ぶ

  @req-slide_convert-001
  Rule: slide_convert は、data-pptx-animation で指定したアニメーションを PPTX に設定する

    @system-integration
    Scenario: data-pptx-animation を指定した要素があると、指定したアニメーションを PPTX に設定する
      Given Slidev のプロジェクト `/work/talk` に、3 つの要素へ `data-pptx-animation` の `fade-in`・`zoom-in`・`fly-in` を 1 つずつ指定したスライドがある
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "out_path": "/work/talk.pptx"}
        """
      Then PPTX のそのスライドに、3 つの要素のアニメーションが、指定した種類で設定される

    @system
    Scenario: 1 枚目の要素に fly-in を指定すると、PPTX の 1 枚目にアニメーションを設定する
      Given Slidev のプロジェクト `/work/talk` の 1 枚目に、`data-pptx-animation="fly-in"` を指定した要素がある
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "out_path": "/work/talk.pptx"}
        """
      Then PPTX の 1 枚目に、`fly-in` のアニメーションが設定される

  @req-slide_convert-012
  Rule: slide_convert は、data-pptx-animation を指定していないスライドを、CSS アニメーションを無効にして変換する

    @system-integration
    Scenario: アニメーションの除去は、section スライドの見た目を変えない
      Given アニメーションを持つ section スライドの deck と、テーマからアニメーションを外した同じ deck がある
      When 利用者が次の引数で slide_convert を呼び、2 つの deck を pptx に変換する
        """
        {"project_dir": "<deck>", "out_path": "<deck>.pptx", "cache": false}
        """
      Then アニメーションを除去した section スライドと、アニメーションを持たない section スライドを描画した PNG が、画素で一致する

    @system
    Scenario: 2 枚目に CSS アニメーションだけがあると、PPTX の 2 枚目にアニメーションを設定しない
      Given Slidev のプロジェクト `/work/talk` の 2 枚目に、CSS アニメーションのある要素がある
      And `/work/talk` の 2 枚目に、`data-pptx-animation` の指定が無い
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "out_path": "/work/talk.pptx"}
        """
      Then PPTX の 2 枚目に、アニメーションが設定されない

  @req-slide_convert-003
  Rule: slide_convert は、スライドの切り替え効果に、指定した種類・時間・単位を設定し、指定を省略するとフェードを 500 ミリ秒で設定する

    @component-integration
    Scenario: 切り替え効果の指定を省略すると、すべてのスライドにフェードを設定する
      Given Slidev のプロジェクト `/work/talk` に 3 枚のスライドがある
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "out_path": "/work/talk.pptx"}
        """
      Then PPTX の 3 枚のスライドすべてに、500 ミリ秒のフェードが設定される

    @component-integration
    Scenario: 変形の効果を文字の単位で指定すると、指定した時間の変形を設定する
      Given Slidev のプロジェクト `/work/talk` に 3 枚のスライドがある
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "out_path": "/work/talk.pptx", "transition_type": "morph", "morph_option": "byChar", "transition_duration_ms": 800}
        """
      Then PPTX の 3 枚のスライドすべてに、文字の単位で 800 ミリ秒の変形が設定される

  @req-slide_convert-004
  Rule: slide_convert は、出力先のパスを省略すると、Slidev のプロジェクトの pptx/ に、slides.md のタイトルを名前にした PPTX を作成する

    @component-integration
    Scenario: タイトルがファイル名に使用できない文字を含むと、その文字を _ に変換した名前で作成する
      Given Slidev のプロジェクト `/work/talk` の `slides.md` に、タイトルとして `四半期/報告` を記載している
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk"}
        """
      Then `/work/talk/pptx/四半期_報告.pptx` が作成され、結果の `output` がそのパスになる

  @req-slide_convert-005
  Rule: slide_convert は、前回から変更していないスライドの変換の結果を再利用する

    @system-integration
    Scenario: 1 枚の本文を変更すると、変更したスライドだけを変換し、ほかのスライドは前回の結果を再利用する
      Given 3 枚のスライドがある Slidev のプロジェクト `/work/talk` を、`slide_convert` で 1 回変換している
      And その後に、2 枚目の見出しを変更している
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "out_path": "/work/talk.pptx"}
        """
      Then 結果の `cache` で、再利用したスライドの数 `hits` が 2、変換したスライドの数 `misses` が 1 になる
      And PPTX の内容は前回の結果を再利用せずに変換した PPTX と一致する

    @system
    Scenario: 3 枚のうち 1 枚のスライドを変更すると、2 枚のスライドの変換の結果を再利用する
      Given 3 枚のスライドがある Slidev のプロジェクト `/work/talk` を、エージェントが `slide_convert` で 1 回変換した
      And 利用者が 3 枚目の本文を変更した
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "out_path": "/work/talk.pptx"}
        """
      Then 結果の `cache` で、`hits` が 2、`misses` が 1 になる
      And PPTX の 3 枚目が変更後の本文になる

  @req-slide_convert-011
  Rule: slide_convert は、前回の変換の後にスライドの本文・画像・テーマ・index.html が変更されると、変更を PPTX に反映する

    @system-integration
    Scenario: public/ の画像ファイルを置き換えると、新しい画像を PPTX に含める
      Given Slidev のプロジェクト `/work/talk` に、`public/photo.png` の赤い画像を表示するスライドがある
      And `slide_convert` で 1 回変換した後に、`public/photo.png` を青い画像に差し替えている
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "out_path": "/work/talk.pptx"}
        """
      Then PPTX のそのスライドの画像は、青い画像になる

    @system-integration
    Scenario: ローカルのテーマのレイアウトを編集すると、編集した見た目で変換する
      Given Slidev のプロジェクト `/work/talk` は、ローカルのパス `file:/work/theme` でテーマを参照している
      And `slide_convert` で 1 回変換した後に、テーマのレイアウトの見出しの色を変更している
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "out_path": "/work/talk.pptx"}
        """
      Then そのレイアウトを使用するスライドの見出しは、PPTX で変更後の色になる

    @system-integration
    Scenario: index.html の文字の色を赤から青に変更すると、PPTX の文字の色が青になる
      Given Slidev のプロジェクト `/work/talk` に、見出しの文字の色を赤に指定した `index.html` がある
      And エージェントが `slide_convert` で `/work/talk` を 1 回変換した
      And 利用者が `index.html` の見出しの文字の色を青に変更した
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "out_path": "/work/talk.pptx"}
        """
      Then PPTX の見出しの文字の色が青になる

    @system
    Scenario: public/chart.png の画像を置き換えると、PPTX の画像も変更する
      Given Slidev のプロジェクト `/work/talk` の 3 枚のうち、2 枚目だけが `public/chart.png` を表示している
      And エージェントが `slide_convert` で `/work/talk` を 1 回変換した
      And 利用者が `public/chart.png` を別の画像に置き換えた
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "out_path": "/work/talk.pptx"}
        """
      Then PPTX の 2 枚目の画像が置き換えた後の画像になる

  @req-slide_convert-006
  Rule: slide_convert は、cache に false を指定されると、前回の変換の結果を再利用せずに、すべてのスライドを変換する

    @system-integration
    Scenario: スライドを追加してから cache に false を指定すると、総数を表示するほかのスライドも変換し直す
      Given Slidev のプロジェクト `/work/talk` に 3 枚のスライドがあり、1 枚目はスライドの総数を表示している
      And `slide_convert` で 1 回変換した後に、4 枚目のスライドを追加している
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "out_path": "/work/talk.pptx", "cache": false}
        """
      Then PPTX の 1 枚目に表示される総数は 4 になる
      And 結果の `cache` で、`hits` が 0、`misses` が 4 になる

    @system
    Scenario: 変更していない 3 枚のスライドデッキで cache に false を指定すると、3 枚とも変換し直す
      Given 3 枚のスライドがある Slidev のプロジェクト `/work/talk` を、エージェントが `slide_convert` で 1 回変換した
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "out_path": "/work/talk.pptx", "cache": false}
        """
      Then 結果の `cache` で、`hits` が 0、`misses` が 3 になる

  @req-slide_convert-007
  Rule: slide_convert は、PPTX を作成できると、変換に失敗した要素・確認を省略した要素・保存の失敗を、成功の結果に含める

    @system-integration
    Scenario: 変換できない要素があると、PPTX を作成し、その要素と理由を返す
      Given Slidev のプロジェクト `/work/talk` の 2 枚目に、画像への変換に失敗する要素が 1 つある
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "out_path": "/work/talk.pptx"}
        """
      Then 結果はエラーにならず、`/work/talk.pptx` にすべてのスライドが含まれる
      And 結果の `errors` は 1 件で、スライドの番号・要素のセレクタ・失敗の理由が記載される

    @component-integration
    Scenario: 前回の結果を再利用すると、要素の確認を省略したことを警告で返す
      Given 3 枚のスライドがある Slidev のプロジェクト `/work/talk` を、`slide_convert` で 1 回変換し、警告は返っていない
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "out_path": "/work/talk.pptx"}
        """
      Then 結果の `warnings` は 1 件で、3 枚の要素を確認していないことが記載される

    @component-integration
    Scenario: 変換の結果を保存できないと、PPTX を作成し、保存の失敗を警告で知らせる
      Given Slidev のプロジェクト `/work/talk` で、変換の結果を保存する `pptx/cache` にディレクトリを作成できない
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "out_path": "/work/talk.pptx"}
        """
      Then 結果はエラーにならず、`/work/talk.pptx` が作成される
      And 結果の `warnings` に、保存に失敗したことが記載される

    @system
    Scenario: 1 枚目の要素を画像に変換できないと、PPTX を作成し、1 枚目の要素と理由を返す
      Given Slidev のプロジェクト `/work/talk` の 1 枚目に、画像への変換に失敗する要素が 1 つある
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "out_path": "/work/talk.pptx"}
        """
      Then 結果はエラーにならない
      And `/work/talk.pptx` が作成される
      And 結果の `errors` が 1 件になる
      And その 1 件に、スライドの番号 1・要素のセレクタ・失敗の理由が記載される

  @req-slide_convert-008
  Rule: slide_convert は、必要なソフトウェア・Slidev のプロジェクト・出力先に問題があると、PPTX を作成せずに、問題ごとの対処の方法をエラーで返す

    @component-integration
    Scenario: 実行時依存をインストールできないと、PPTX を作成せずに、対処の方法を返す
      Given Slidev のプロジェクト `/work/talk` があり、実行時依存がインストールされておらず、npm のレジストリに接続できない
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "out_path": "/work/talk.pptx"}
        """
      Then 結果の `isError` が `true`、`kind` が `runtime-install-failed` になる
      And 結果の `detail` に、ネットワークとプロキシの設定の確認が記載される
      And `/work/talk.pptx` は作成されない

    @component-integration
    Scenario: slides.md が存在しないディレクトリを指定すると、Slidev のプロジェクトの指定を案内する
      Given ディレクトリ `/work/empty` に `slides.md` が無い
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/empty", "out_path": "/work/talk.pptx"}
        """
      Then 結果の `isError` が `true`、`kind` が `project-not-found` になる
      And 結果の `detail` に、`slides.md` がある Slidev のプロジェクトを指定することが記載され、`/work/talk.pptx` は作成されない

    @component-integration
    Scenario: テーマを参照していない Slidev のプロジェクトを指定すると、slide_sync の呼び出しを案内する
      Given Slidev のプロジェクト `/work/old` は、テーマを参照していない
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/old", "out_path": "/work/talk.pptx"}
        """
      Then 結果の `isError` が `true`、`kind` が `theme-none` になる
      And 結果の `detail` に、`slide_sync` の呼び出しが案内され、`/work/talk.pptx` は作成されない

    @component-integration
    Scenario: 出力先のパスに書き込めないと、出力先の変更を案内する
      Given Slidev のプロジェクト `/work/talk` があり、出力先の `/work/out.pptx` という名前のディレクトリが存在する
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "out_path": "/work/out.pptx"}
        """
      Then 結果の `isError` が `true`、`kind` が `merge-failed` になる
      And 結果の `detail` に、書き込める出力先を `out_path` に指定することが記載される

  @req-slide_convert-009
  Rule: slide_convert は、スライドの発表者ノートを PPTX のノートに設定する

    @system-integration
    Scenario: 発表者ノートを記載すると、改行を含めて PPTX のノートに設定する
      Given Slidev のプロジェクト `/work/talk` に 3 枚のスライドがあり、1 枚目に `自己紹介をする` と `目的を話す` の 2 行の発表者ノートを記載している
      And 3 枚目のスライドには、`質問を受ける` の発表者ノートを記載している
      And 2 枚目のスライドには、発表者ノートを記載していない
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "out_path": "/work/talk.pptx"}
        """
      Then PPTX の 1 枚目のノートは `自己紹介をする` と `目的を話す` の 2 行、3 枚目のノートは `質問を受ける` になる
      And PPTX の 2 枚目のノートは空になる

    @system-integration
    Scenario: クリックすると項目を表示するスライドは、変換後のすべてのスライドに発表者ノートを設定する
      Given Slidev のプロジェクト `/work/talk` の 1 枚目は、クリックを 1 回すると項目を表示し、`内訳を説明する` の発表者ノートを記載している
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "out_path": "/work/talk.pptx"}
        """
      Then PPTX のクリック前のスライドとクリック後のスライドの両方のノートが、`内訳を説明する` になる

    @system-integration
    Scenario: 発表者ノートに Slidev と Markdown の記法があると、記載した文字のまま PPTX のノートに設定する
      Given Slidev のプロジェクト `/work/talk` の 1 枚目に、`[click] **内訳**を説明する` の発表者ノートを記載している
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "out_path": "/work/talk.pptx"}
        """
      Then PPTX の 1 枚目のノートは `[click] **内訳**を説明する` になる

    @system
    Scenario: 2 枚のうち 1 枚のスライドに発表者ノートを記載すると、PPTX の 1 枚のスライドだけにノートを設定する
      Given Slidev のプロジェクト `/work/talk` に、2 枚のスライドがある
      And 2 枚目のスライドだけに、`前年と比較する` の発表者ノートを記載している
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "out_path": "/work/talk.pptx"}
        """
      Then PPTX の 1 枚目のノートが空になる
      And PPTX の 2 枚目のノートが `前年と比較する` になる

  @req-slide_convert-010
  Rule: slide_convert は、Slidev のプロジェクトの index.html と dist を変更しない

    @system-integration
    Scenario: index.html と dist/keep.txt があると、どちらも変更せずに PPTX を作成する
      Given Slidev のプロジェクト `/work/talk` に、利用者の `index.html` がある
      And `/work/talk/dist` に、`keep.txt` だけがある
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "out_path": "/work/talk.pptx"}
        """
      Then `/work/talk.pptx` が作成される
      And `/work/talk/index.html` の内容が呼び出しの前と同じになる
      And `/work/talk/dist` のファイルが `keep.txt` だけになる

    @system-integration
    Scenario: スライドのビルドに失敗しても、index.html と dist/keep.txt を変更しない
      Given Slidev のプロジェクト `/work/talk` に、利用者の `index.html` がある
      And `/work/talk/dist` に、`keep.txt` だけがある
      And `/work/talk` の 1 枚目のスライドに、ビルドに失敗する記述がある
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "out_path": "/work/talk.pptx"}
        """
      Then 結果の `isError` が `true`、`kind` が `slidev-build-failed` になる
      And `/work/talk/index.html` の内容が呼び出しの前と同じになる
      And `/work/talk/dist` のファイルが `keep.txt` だけになる

    @system
    Scenario: dist に以前のビルドの index.html があると、変更せずに PPTX を作成する
      Given Slidev のプロジェクト `/work/talk` の `dist` に、利用者が以前にビルドした `index.html` がある
      When エージェントが `slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "out_path": "/work/talk.pptx"}
        """
      Then `/work/talk.pptx` が作成される
      And `/work/talk/dist` のファイルは、呼び出しの前と同じ内容になる
