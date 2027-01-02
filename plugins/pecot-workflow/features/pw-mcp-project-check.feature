@component-integration
Feature: project_check

  ボードに不足する欄と選択肢と、変更で失われるカードの値を確認するツールです。w-backlog が、ボードの欄を変更する前に使用します。

  @PW-MCP-PROJECT_CHECK-001
  Rule: project_check は、もし pecot が使用する欄か選択肢がボードに無いなら、不足する欄と選択肢を返す

    @PW-MCP-PROJECT_CHECK-001-001
    Scenario: 欄 `pecot-status` が無いと、欄と、作成する 7 つの列を返す
      Given ボードに、欄 `pecot-status` が無い
      When エージェントが、ボードに不足する欄と選択肢を確認する
      Then 欄 `pecot-status` が不足していると判定される
      And 作成する列が、Pending・Backlog・Blocked・Ready・Active・In Review・Archived の順に返される

    @PW-MCP-PROJECT_CHECK-001-002
    Scenario: `pecot-status` に Blocked の列だけが無いと、Backlog の次に追加する列として Blocked を返す
      Given ボードの `pecot-status` に、Blocked 以外の 6 つの列がある
      When エージェントが、ボードに不足する欄と選択肢を確認する
      Then Blocked の列を Backlog の次に追加するように案内される

    @PW-MCP-PROJECT_CHECK-001-003
    Scenario: `Status` の選択肢が In Progress と Done だけだと、Todo と Needs Attention を返す
      Given ボードの `Status` に、In Progress と Done の選択肢だけがある
      When エージェントが、ボードに不足する欄と選択肢を確認する
      Then `Status` に、Todo と Needs Attention が不足していると判定される

    @PW-MCP-PROJECT_CHECK-001-004
    Scenario: 欄 `Status` が無いと、欄と、作成する Todo・In Progress・Needs Attention を返す
      Given ボードに、欄 `Status` が無い
      When エージェントが、ボードに不足する欄と選択肢を確認する
      Then 欄 `Status` が不足していると判定される
      And 作成する選択肢として、Todo・In Progress・Needs Attention が返される

  @PW-MCP-PROJECT_CHECK-002
  Rule: project_check は、作業の領域を指定されると、`pecot-lane` の選択肢に無い領域を返す

    @PW-MCP-PROJECT_CHECK-002-001
    Scenario: `pecot-lane` に `web` だけがあると、指定された `web` と `api` のうち、`api` を返す
      Given ボードの `pecot-lane` に、`web` の選択肢だけがある
      When エージェントが、作業の領域の `web` と `api` がボードにあるかを確認する
      Then `pecot-lane` に、`api` が不足していると判定される

    @PW-MCP-PROJECT_CHECK-002-002
    Scenario: 欄 `pecot-lane` が無いと、欄と、指定された `web` と `api` を返す
      Given ボードに、欄 `pecot-lane` が無い
      When エージェントが、作業の領域の `web` と `api` がボードにあるかを確認する
      Then 欄 `pecot-lane` が不足していると判定される
      And 作成する選択肢として、`web` と `api` が返される

  @PW-MCP-PROJECT_CHECK-003
  Rule: project_check は、もし pecot が使用する欄が単一選択の欄でないなら、欄を作成し直すように案内する

    @PW-MCP-PROJECT_CHECK-003-001
    Scenario: `pecot-status` がテキストの欄だと、単一選択の欄として作成し直すように案内する
      Given ボードの `pecot-status` が、テキストの欄になっている
      When エージェントが、ボードに不足する欄と選択肢を確認する
      Then `pecot-status` を、単一選択の欄として作成し直すように案内される
      And 今の `pecot-status` を削除する前に、利用者の承認を得るように案内される

  @PW-MCP-PROJECT_CHECK-004
  Rule: project_check は、pecot が使用する欄と選択肢がすべてボードにあると、不足が無いことを返す

    @PW-MCP-PROJECT_CHECK-004-001
    Scenario: `pecot-status` の 7 つの列と、`Status` の Todo・In Progress・Needs Attention があると、不足が無いと判定する
      Given ボードの `pecot-status` に、pecot が使用する 7 つの列がある
      And ボードの `Status` に、Todo・In Progress・Needs Attention の選択肢がある
      When エージェントが、ボードに不足する欄と選択肢を確認する
      Then 不足が無いと判定される

    @PW-MCP-PROJECT_CHECK-004-002
    Scenario: 作業の領域を指定しないと、欄 `pecot-lane` が無くても、不足が無いと判定する
      Given ボードの `pecot-status` に、pecot が使用する 7 つの列がある
      And ボードの `Status` に、Todo・In Progress・Needs Attention の選択肢がある
      And ボードに、欄 `pecot-lane` が無い
      When エージェントが、作業の領域を指定せずに、ボードに不足する欄と選択肢を確認する
      Then 不足が無いと判定される

  @PW-MCP-PROJECT_CHECK-005
  Rule: project_check は、もし変更によってカードの値が失われるなら、失われる値を、利用者の承認が必要な値として返す

    @PW-MCP-PROJECT_CHECK-005-001
    Scenario: `Status` の選択肢の変更に In Progress が無いと、In Progress の値が失われることを返す
      Given ボードの `Status` に、Todo・In Progress・Done の選択肢がある
      When エージェントが、`Status` の選択肢を Todo・Done・Needs Attention にする変更を確認する
      Then カードの In Progress の値が失われると判定される
      And 変更の前に、利用者の承認を得るように案内される

    @PW-MCP-PROJECT_CHECK-005-002
    Scenario: `pecot-status` を削除して同じ名前で作成し直すと、すべての列の値が失われることを返す
      Given ボードの `pecot-status` に、pecot が使用する 7 つの列がある
      When エージェントが、`pecot-status` を削除し、同じ 7 つの列で作成し直す変更を確認する
      Then カードの `pecot-status` の値がすべて失われると判定される
      And 変更の前に、利用者の承認を得るように案内される

  @PW-MCP-PROJECT_CHECK-006
  Rule: project_check は、もし進行の状態の欄が旧い版の名前のままなら、カードの値を維持できるように、欄の名前の変更を案内する

    @PW-MCP-PROJECT_CHECK-006-001
    Scenario: `pecot-status` が無く、旧い版の欄 `pecot-workflow-acme` があると、名前の変更を案内する
      Given ボードに、欄 `pecot-status` が無い
      And ボードに、旧い版の pecot が作成した欄 `pecot-workflow-acme` がある
      When エージェントが、ボードに不足する欄と選択肢を確認する
      Then 欄 `pecot-workflow-acme` の名前を、`pecot-status` に変更するように案内される

  @PW-MCP-PROJECT_CHECK-007
  Rule: project_check は、もし旧い版の pecot だけが使用する欄がボードに残っているなら、その欄を、利用者の承認の後に削除できる欄として返す

    @PW-MCP-PROJECT_CHECK-007-001
    Scenario: 旧い版の欄 `pecot-size` と、利用者の作成した欄 `Estimate` があると、`pecot-size` だけを返す
      Given ボードに、旧い版の pecot が作成した欄 `pecot-size` がある
      And ボードに、利用者の作成した欄 `Estimate` がある
      When エージェントが、ボードに不足する欄と選択肢を確認する
      Then 利用者の承認の後に削除できる欄として、`pecot-size` だけが返される

    @PW-MCP-PROJECT_CHECK-007-002
    Scenario: `pecot-status` と、旧い版の欄 `pecot-workflow-acme` の両方があると、`pecot-workflow-acme` を返す
      Given ボードの `pecot-status` に、pecot が使用する 7 つの列がある
      And ボードに、旧い版の pecot が作成した欄 `pecot-workflow-acme` がある
      When エージェントが、ボードに不足する欄と選択肢を確認する
      Then 利用者の承認の後に削除できる欄として、`pecot-workflow-acme` が返される

  @PW-MCP-PROJECT_CHECK-008
  Rule: project_check は、もし指定された変更がボードの欄の有無か種類に合わないなら、その変更と理由を返す

    @PW-MCP-PROJECT_CHECK-008-001
    Scenario: ボードにある `Status` を作成する変更があると、`Status` が既にあることを返す
      Given ボードに、欄 `Status` がある
      When エージェントが、欄 `Status` を作成する変更を確認する
      Then `Status` が既にあるため、作成できないと判定される

    @PW-MCP-PROJECT_CHECK-008-002
    Scenario: ボードに無い `Priority` の名前を変更すると、`Priority` が無いことを返す
      Given ボードに、欄 `Priority` が無い
      When エージェントが、欄 `Priority` の名前を `Importance` にする変更を確認する
      Then `Priority` がボードに無いため、名前を変更できないと判定される

  @PW-MCP-PROJECT_CHECK-009
  Rule: project_check は、変更を指定されると、すべての変更の後のボードに不足する欄と選択肢を返す

    @PW-MCP-PROJECT_CHECK-009-001
    Scenario: 旧い版の欄の名前だけを変更すると、変更の後の `pecot-status` に不足する Blocked を返す
      Given ボードに、Blocked 以外の 6 つの列がある旧い版の欄 `pecot-workflow-acme` がある
      When エージェントが、`pecot-workflow-acme` の名前を `pecot-status` にする変更を確認する
      Then `pecot-status` に、Blocked が不足していると判定される

    @PW-MCP-PROJECT_CHECK-009-002
    Scenario: 旧い版の欄の名前を変更し、Blocked の列も追加すると、不足が無いと判定する
      Given ボードに、Blocked 以外の 6 つの列がある旧い版の欄 `pecot-workflow-acme` がある
      And ボードの `Status` に、Todo・In Progress・Needs Attention の選択肢がある
      When エージェントが、`pecot-workflow-acme` の名前を `pecot-status` にし、Blocked の列を追加する変更を確認する
      Then 不足が無いと判定される

  @PW-MCP-PROJECT_CHECK-010
  Rule: project_check は、もしボードの欄をすべて読み取っていないなら、ボードと変更を判定せずに、残りの欄の読み取りを案内する

    @PW-MCP-PROJECT_CHECK-010-001
    Scenario: 欄の一覧に続きのページがあると、`pecot-status` の作成を案内せずに、続きのページの読み取りを案内する
      Given ボードの欄の一覧が、2 ページある
      And 欄 `pecot-status` が、2 ページ目にある
      When エージェントが、1 ページ目だけを読み取って、ボードに不足する欄と選択肢を確認する
      Then 続きのページを読み取るように案内される
      And `pecot-status` の作成は案内されない
      And 削除できる欄は返されない

    @PW-MCP-PROJECT_CHECK-010-002
    Scenario: 欄の一覧を読み取っていないと、欄の一覧の読み取りを案内する
      Given エージェントが、ボードの欄の一覧を読み取っていない
      When エージェントが、ボードに不足する欄と選択肢を確認する
      Then 欄の一覧を読み取るように案内される
