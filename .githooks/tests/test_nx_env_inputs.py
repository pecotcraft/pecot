"""結果を左右する環境変数が、nx.json の env 系 namedInput・プラグインの env・_EXEMPT のどれかに載っていることを確かめる静的テスト。

載っていないと、値が変わっても nx の task cache が前回の成功を再利用し、退行を見逃す。
"""

from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path

import allure
import pytest
from scenario import given_step, then_step, when_step

pytestmark = [allure.feature("GITHOOKS-HOOK-REPOSITORY_LAYOUT"), pytest.mark.component]

# parents[0]=tests, [1]=.githooks, [2]=リポルート。
_REPO_ROOT = Path(__file__).resolve().parents[2]

# 宣言しない変数と理由。値が結果を左右しない変数・テストスイートの外で決まる変数・テストスイートが必ず上書きする変数に限る。
# 読まれなくなった変数は test_exempt_entries_are_still_read が落とす。
_EXEMPT: dict[str, str] = {
    "PATH": (
        "実行ファイルの版は runtime 入力（node / uv / aws の --version）で見る。値そのものは"
        "端末・フック・IDE ごとに揺れ、入れると無関係な再実行が増える"
    ),
    "AWS_REGION": (
        "2 つの project の test-features-aws が読む。CI の aws-actions/configure-aws-credentials が渡す値で、"
        "組織の変数で決まり、PR の変更では変わらない"
    ),
    "GH_TOKEN": (
        "tools/ci/tests/test_sandbox_repo.py の gh のテストダブルが読む。テストが必ず上書きして渡す値で、"
        "外の値は結果を左右しない"
    ),
    "AWS_DOUBLE": "ci の features/ の step が必ず渡し、aws のテストダブルが読む。外の値は読まれない",
    "GH_DOUBLE": (
        "tools/ci/features/ の gh のテストダブルが読む。step 定義が必ず設定して渡す値で、"
        "外の値は結果を左右しない"
    ),
    "NPM_TEST_DOUBLE_DIR": (
        "tools/ci/features/ の npm のテストダブルが読む。step 定義が必ず設定して渡す値で、"
        "外の値は結果を左右しない"
    ),
    "NPM_SHARED_CACHE": (
        "tools/ci/features/ の npm のテストダブルが読む。step 定義が必ず設定して渡す値で、"
        "外の値は結果を左右しない"
    ),
    "REAL_NPM": (
        "tools/ci/features/ の npm のテストダブルが読む。step 定義が必ず設定して渡す値で、"
        "外の値は結果を左右しない"
    ),
    "GIT_DOUBLE_RESPONSES": (
        "tools/ci/tests/git_double.py の git のテストダブルが読む。テストが必ず設定して渡す値で、"
        "外の値は結果を左右しない"
    ),
    "GIT_DOUBLE": (
        "tools/ci/features/ の git のテストダブルが読む。step 定義が設定して渡す値で、"
        "外の値は結果を左右しない"
    ),
    "GIT_DOUBLE_REMOTES": (
        "tools/ci/tests/git_double.py の git のテストダブルが読む。step 定義が設定して渡す値で、"
        "外の値は結果を左右しない"
    ),
    "GIT_DOUBLE_BEFORE_PUSH": (
        "tools/ci/tests/git_double.py の git のテストダブルが読む。step 定義が設定して渡す値で、"
        "外の値は結果を左右しない"
    ),
    "NPM_TEST_DOUBLE_PACK": (
        "tools/ci/features/ の npm のテストダブルが読む。step 定義が設定して渡す値で、"
        "外の値は結果を左右しない"
    ),
    "NPM_TEST_DOUBLE_INSTALL": (
        "tools/ci/features/ の npm のテストダブルが読む。step 定義と bats のテストが必ず設定して渡す値で、"
        "外の値は結果を左右しない"
    ),
    "AWS_SESSION_TOKEN": (
        "2 つの project の test-features-aws が読む。ロールの一時的な資格情報で実行ごとに変わり、入れるとキャッシュに当たらない。"
        "合否は資格情報の値で変わらない"
    ),
    "PECOT_SANDBOX_REPOSITORY": "CI の job が選んだテスト環境の書き先。job ごとに変わるので、入れると前回の結果を使用できない",
    "PECOT_SANDBOX_PROJECT_NUMBER": "PECOT_SANDBOX_REPOSITORY と同じ",
    "PECOT_CI_SANDBOX_WRITER_APP_CLIENT_ID": (
        "3 つの project の test-features-github が読む。CI が渡す GitHub App の値で、"
        "組織の変数で決まり、PR の変更では変わらない"
    ),
    "PECOT_CI_SANDBOX_WRITER_APP_PRIVATE_KEY": "PECOT_CI_SANDBOX_WRITER_APP_CLIENT_ID と同じ。秘密の値をハッシュに入れない点も合う",
    "PECOT_TEST_FEATURES_CACHE_ONLY": (
        "test-features.mjs が読む。値が 1 だと Scenario を実行せずに失敗する。失敗は nx がキャッシュしない。"
        "入れると、確かめの実行と本番の実行でハッシュが分かれる"
    ),
    "PECOTV_SKIP_INSTALL": "test target の command が 1 を渡す。install と共有 build を nx の別 target に分ける",
    "PECOTV_SKIP_LIB_BUILD": (
        "build-slidev の command が 1 を渡す定数。nx では text-rules:build が先に dist を作る。"
        "ミラーの bootstrap は渡さず、build.mjs が text-rules も build する"
    ),
    "PECOT_TOOLS_SKIP_INSTALL": "test target の command が 1 を渡す。PECOTV_SKIP_INSTALL と同じ",
    "NX_TASK_TARGET_PROJECT": "nx が task ごとに渡す project の名前。キャッシュの鍵のテストスイートで値が決まる",
    "NX_TASK_TARGET_TARGET": "NX_TASK_TARGET_PROJECT と同じく、nx が task ごとに渡す target の名前",
    "PECOT_WORKFLOW_SKIP_INSTALL": (
        "test・test-hooks・lint-cli の command が 1 を渡す。PECOTV_SKIP_INSTALL と同じ。"
        "install を nx の別 target に分ける"
    ),
    "PECOTV_TEST": "process.test.ts が子プロセスの env へ渡す値で、外の値は読まれない",
    "PECOTV_PM_GUARD_BEHAVIOR": (
        "install target（cache: false）が pre-push フック経由で渡す。ガード単体の test は"
        "値を自分で env に渡し、source しただけでは読まれない"
    ),
    "PM_GUARD_TIMEOUT": (
        "挙動の確認を打ち切る秒数。値で結果が変わるのは時間切れの失敗だけで、失敗は nx がキャッシュしない。"
        "実行するのは cache: false の install"
    ),
    "NODE_EXTRA_CA_CERTS": (
        "テストが vi.stubEnv で上書きする。null 合体演算子で `process.env.NODE_EXTRA_CA_CERTS` を読む箇所は、テストが書く子プロセスのテストダブルの中にある"
    ),
    "CHROMIUM_DOUBLE": (
        "pecot-visual の features/ の Chromium のテストダブルが読む。step 定義が必ず設定して渡す値で、"
        "外の値は結果を左右しない"
    ),
    "CHROMIUM_DOUBLE_PROJECT": "CHROMIUM_DOUBLE と同じ",
    "NPM_DOUBLE": "pecot-visual の features/ の npm のテストダブルが読む。CHROMIUM_DOUBLE と同じ扱い",
    "CLAUDE_CODE_PLUGIN_DIRS": (
        "run-claude.test.ts が vi.stubEnv で上書きし、claude のテストダブルが子の env に残っていないことを読む。外の値は読まれない"
    ),
    "GITHUB_OUTPUT": "tools/ci の pages_site の CLI が step の出力先として読む。テストが一時ファイルを渡すか、外してから呼ぶ",
    "GITHUB_STEP_SUMMARY": "generate.py が job summary の出力先として読む。テストが一時ファイルを渡すか、外してから呼ぶ",
    "NX_SELF_HOSTED_REMOTE_CACHE_ACCESS_TOKEN": "nx-cache-server.mjs が読む。pecot_fixtures.py が外し、テストが子プロセスに必ず渡す",
    "PECOT_REPORT_HISTORY": "generate.py が allure generate の子プロセスに必ず渡し、allurerc.mjs が読む。外の値は読まれない",
    "PECOT_REPORT_VARIABLES": "PECOT_REPORT_HISTORY と同じ",
    "PECOT_STEP_GATE_OUTPUT": "step-gate.sh が step-gate.mjs に必ず渡す。外の値は読まれない",
    "AWS_PROFILE": "test_board_sync.py が外してから渡し、テストが書く aws のテストダブルが読む。外の値は読まれない",
    "AWS_DEFAULT_PROFILE": "AWS_PROFILE と同じ",
    "FAKE_AWS_CONFIG": "test_board_sync.py が必ず渡し、aws のテストダブルが読む。外の値は読まれない",
    "FAKE_STS_ERROR": "FAKE_AWS_CONFIG と同じ。失敗のケースでだけ渡す",
    "FAKE_AWS_STATE": "FAKE_AWS_CONFIG と同じ。スタックがあるケースでだけ渡す",
    "FAKE_STACK_PARAMS": "FAKE_AWS_STATE と同じ",
    "FAKE_FUNCTION_ENV": "FAKE_AWS_STATE と同じ",
    "FAKE_CODE_SHA256": "FAKE_AWS_STATE と同じ。CodeSha256 が異なるケースでだけ渡す",
    "NPM_STUB_LOG": "テストが export し、heredoc で書く npm スタブが実行時に読む。外の値は読まれない",
    "CUJ_WORK": "シナリオの step が自分で置いて読む作業ディレクトリ。外の値は読まれない",
    "TMPDIR": "plugin-eval.test.ts の claude のテストダブルが、runPluginEval が子に渡した値を読む。外の値は読まれない",
    "EVAL_GH_MOCKS": "plugin-eval.test.ts と gh-mock.steps.ts の claude のテストダブルと mock の gh が、テストの渡した値を読む。外の値は読まれない",
    "FAKE_STACK_STATUS": "test_deploy_board_sync.py が必ず渡し、aws のテストダブルが読む。外の値は読まれない",
    "FAKE_GH_LOG": "test_deploy_board_sync.py が必ず渡し、gh のテストダブルが読む。外の値は読まれない",
    "FAKE_PNPM_CALLS": "dev-install-lib.bats が export し、heredoc で書く pnpm のテストダブルが実行時に読む。外の値は読まれない",
    "FAKE_PNPM_CWD": "FAKE_PNPM_CALLS と同じ",
    "FAKE_PNPM_RC": "dev-install-lib.bats が失敗の @test でだけ export する pnpm のテストダブルの終了コード。外の値は読まれない",
    "GH_STUB_LOG": "release テストが export し、gh スタブが呼び出しを記録する先。外の値は読まれない",
    # --- #1230 プラグインのデータ置き場 ---
    "GITHUB_RUN_ID": (
        "review-finish の action が目印に入れる。vitest の useIsolatedEnvironment が外し、review-finish のテストが自分で渡す"
    ),
    "GITHUB_RUN_ATTEMPT": "GITHUB_RUN_ID と同じ",
    "GITHUB_ACTOR": "GITHUB_RUN_ID と同じ",
    "PECOT_REVIEW_TRIGGER_PHRASE": "GITHUB_RUN_ID と同じ",
    "GITHUB_REPOSITORY": "GITHUB_RUN_ID と同じ",
    "GITHUB_SERVER_URL": "GITHUB_RUN_ID と同じ",
    "GITHUB_API_URL": "GITHUB_RUN_ID と同じ",
    "GITHUB_GRAPHQL_URL": "GITHUB_RUN_ID と同じ",
    "GITHUB_ENV": "action が、レート制限で停止したことを書く先として読む。GITHUB_RUN_ID と同じく、useIsolatedEnvironment が外す",
    "PECOT_RATE_LIMIT_FILE": (
        "test-features-github のテストダブルが、レート制限で停止したことを記録するファイルのパスとして読む。"
        "CI の job が渡す値で、PR の変更では変わらない"
    ),
    "RUNNER_TEMP": "github-ops の action の pr-attach が読む。GITHUB_RUN_ID と同じく、useIsolatedEnvironment が外し、テストが自分で渡す",
    "GITHUB_WORKSPACE": "github-ops の action の workflow-doctor が読む。RUNNER_TEMP と同じく、useIsolatedEnvironment が外し、テストが自分で渡す",
    "PECOT_GITHUB_API_URL": (
        "cli/tests/conftest.py が unset して固定する。前後比較のテストは、子プロセスの env にサーバのテストダブルの URL を"
        "自分で渡す"
    ),
    "CLAUDE_PLUGIN_DATA": (
        "hook と MCP に上流が渡すデータ置き場。pre-push で動く run-tests.sh が unset して固定し、"
        "bootstrap テストと pytest の conftest・vitest の setupFiles は一時ディレクトリを自分で向ける"
    ),
    "PLUGIN_DATA": (
        "MCP サーバの単体配布の登録の env が渡すデータ置き場。pre-push で動く run-tests.sh が"
        "unset して固定し、解決順を確かめるテストだけが自分で env に渡す"
    ),
    "XDG_DATA_HOME": (
        "既定のデータ置き場（${XDG_DATA_HOME}/pecot/<project 名>）の解決にだけ読む。テストは CLAUDE_PLUGIN_DATA で"
        "一時ディレクトリへ向けるので、値は結果を左右しない。既定の場所を確かめるテストだけが子プロセスへ渡す。"
        "全体では付け替えない（pnpm の store と uv の Python の置き場まで動くため）"
    ),
    "PECOT_GITHUB_*_TOKEN": (
        "nx の env は 1 つの名前しか取らず、`*` の名前を宣言できない。cli の読みは"
        "useIsolatedEnvironment が外して固定する。秘密の値をハッシュに入れない点も合う"
    ),
    "GITHUB_COM_TOKEN": "PECOT_GITHUB_*_TOKEN と同じ読みの組なので、同じ扱い",
    "PYTEST_CURRENT_TEST": "pytest がテストごとに設定する。添付するかどうかだけを決め、テストの成否を変えない",
}

_ENV_NAME = r"[A-Z][A-Z0-9_]{2,}"

# シェルの内部変数。環境変数ではない。
_SHELL_BUILTINS = {
    "BASH_SOURCE",
    "BASH_REMATCH",
    "BASH_VERSION",
    "BASH_VERSINFO",
    "BASHPID",
    "EPOCHREALTIME",
    "EPOCHSECONDS",
    "FUNCNAME",
    "IFS",
    "LINENO",
    "OLDPWD",
    "PIPESTATUS",
    "PWD",
    "RANDOM",
    "SECONDS",
    "SHLVL",
}

# `$NAME`・`${NAME}`・`${NAME:-x}` 等。JS のテンプレートリテラル（`${JSON.stringify(...)}`）や
# perl の `$SIG{INT}` など、シェルの展開ではない文字列を拾わないよう、名前の直後を限る。
_SH_READ = re.compile(
    rf"\$(?:\{{({_ENV_NAME})(?=[}}:=+?#%/^,@\[-])|({_ENV_NAME})(?![A-Za-z0-9_{{]))"
)
# `${X:-…}` `${X-…}` `${X:=…}` `${X=…}`。外の値を読んでから既定値を使う展開。
_SH_READ_DEFAULT = re.compile(rf"\$\{{({_ENV_NAME})(?::?[-=])")
_SH_ASSIGN = re.compile(
    rf"(?:^|[;&|(\s])(?:export\s+|local\s+|readonly\s+|declare\s+(?:-\w+\s+)?)?({_ENV_NAME})\+?=",
    re.MULTILINE,
)
_SH_BIND = re.compile(
    rf"\bfor\s+({_ENV_NAME})\s+in\b|\bread\s+(?:-\w+\s+)*({_ENV_NAME})|\bmapfile\s+(?:-\w+\s+)*({_ENV_NAME})"
)
_SH_UNSET = re.compile(r"\bunset\s+(?:-\w+\s+)*([^;&|\n]*)")
_JS_READ = re.compile(rf"process\.env\.({_ENV_NAME})|process\.env\[['\"]({_ENV_NAME})['\"]\]")
# 既定値つきの読み取り。同じファイルで代入していても、その前に外の値を読む。
_JS_READ_DEFAULT = re.compile(
    rf"process\.env\.({_ENV_NAME})\s*(?:\?\?|\|\|)|process\.env\[['\"]({_ENV_NAME})['\"]\]\s*(?:\?\?|\|\|)"
)
_JS_ASSIGN = re.compile(
    rf"process\.env\.({_ENV_NAME})\s*=[^=]|process\.env\[['\"]({_ENV_NAME})['\"]\]\s*=[^=]"
    rf"|stubEnv\(\s*['\"]({_ENV_NAME})|delete\s+process\.env\.({_ENV_NAME})"
)
_PY_READ = re.compile(
    rf"(?:os\.environ(?:\.get)?|environ\.get|os\.getenv|getenv)\s*[(\[]\s*['\"]({_ENV_NAME})['\"]"
)
_PY_ASSIGN = re.compile(
    rf"(?:setenv|delenv)\(\s*['\"]({_ENV_NAME})|os\.environ\[['\"]({_ENV_NAME})['\"]\]\s*=[^=]"
    rf"|os\.environ\.(?:pop|setdefault)\(\s*['\"]({_ENV_NAME})"
)
# package.json の scripts は 1 行のシェル。`NAME=value cmd` の前置代入は代入、`$NAME` は読み取り。
_PKG_ASSIGN = re.compile(rf"(?:^|[;&|(\s])({_ENV_NAME})=")
_PY_INTERFACE_ENV = re.compile(r"^[ \t]*#[ \t]*interface-env:(.*)$", re.MULTILINE)
_JS_INTERFACE_ENV = re.compile(r"^[ \t]*(?://|/\*)[ \t]*interface-env:(.*)$", re.MULTILINE)
# tools/docs-site の isValidEnvironmentName と同じ形。
_INTERFACE_ENV_NAME = re.compile(r"[A-Za-z_]\w*|[A-Z0-9_]+\*[A-Z0-9_]+")

_JS_SUFFIXES = {".ts", ".tsx", ".mts", ".cts", ".mjs", ".cjs", ".js"}


def _flat(matches: list) -> set[str]:
    return {g for m in matches for g in (m if isinstance(m, tuple) else (m,)) if g}


def _interface_env_names(text: str, marker: re.Pattern[str]) -> set[str]:
    """`interface-env:` の行に書かれた名前。`none` と、名前の形でない説明の語は除く。"""
    names: set[str] = set()
    for m in marker.finditer(text):
        for token in re.split(r"[\s,]+", m.group(1).replace("*/", " ")):
            if token != "none" and _INTERFACE_ENV_NAME.fullmatch(token):
                names.add(token)
    return names


def _strip_shell_comments(text: str) -> str:
    return "\n".join(line for line in text.splitlines() if not line.lstrip().startswith("#"))


def _is_shell_in_scope(rel: str) -> bool:
    """テストスイートが呼ぶシェル。cli/bin の CI のスクリプトと、それが読む cli/src の 3 つ・bin の wrapper・setup.sh・tests 配下の *.sh と *.bats。

    hooks 配下は含めない（理由はモジュールの docstring）。
    """
    if "/hooks/" in rel:
        return False
    return bool(
        re.fullmatch(
            r"plugins/[^/]+/cli/bin/(?!publish-mcp-dist|audit-mcp-dist|sandbox-)[^/]+\.sh", rel
        )
        or re.fullmatch(r"plugins/[^/]+/cli/src/(?:pnpm-lib|pm-guard-lib|dev-install-lib)\.sh", rel)
        or re.fullmatch(r"plugins/[^/]+/bin/[^/]+", rel)
        or re.fullmatch(r"plugins/[^/]+/setup\.sh", rel)
        or re.fullmatch(r"plugins/[^/]+/(?:[^/]+/)*tests/(?:[^/]+/)*[^/]+\.(?:sh|bats)", rel)
    )


def _shell_external_reads(code: str) -> set[str]:
    """行の順に見て、その位置より前で代入・束縛していない変数の読み取りを集める。

    ファイルの後ろで代入していても、それより前の行の読み取りは外の値を読む。
    同じ行では、代入より前の読み取りと、既定値つきの展開を数える。
    `X="${X:-1}"` は、代入の右辺で外の値を読む形にあたる。
    `TMP=$(mktemp -d); rm "$TMP"` のような代入より後の読み取りは、数えない。
    """
    assigned: set[str] = set()
    external: set[str] = set()
    for line in code.splitlines():
        assigns = {
            name: min(m.start() for m in _SH_ASSIGN.finditer(line) if name in m.groups())
            for name in _flat(_SH_ASSIGN.findall(line))
        }
        defaults = _flat(_SH_READ_DEFAULT.findall(line))
        for m in _SH_READ.finditer(line):
            name = m.group(1) or m.group(2)
            if name in assigned:
                continue
            if name in assigns and assigns[name] < m.start() and name not in defaults:
                continue
            external.add(name)
        assigned |= set(assigns) | _flat(_SH_BIND.findall(line))
        for unset in _SH_UNSET.findall(line):
            assigned |= {tok for tok in unset.split() if re.fullmatch(_ENV_NAME, tok)}
    return external - _SHELL_BUILTINS


def scan_env_reads(root: Path, rels: list[str]) -> dict[str, set[str]]:
    """rels（root からの相対パス）が外から読む大文字の環境変数 → 読むファイル。

    同じファイルの中で、読む前に代入・束縛している変数は外の値に左右されないので数えない
    （数え方の詳細はモジュールの docstring）。
    """
    reads: dict[str, set[str]] = {}

    def add(names: set[str], rel: str) -> None:
        for name in names:
            reads.setdefault(name, set()).add(rel)

    for rel in rels:
        path = root / rel
        if not path.is_file():
            continue
        suffix = path.suffix
        if rel.endswith("/package.json"):
            try:
                scripts = json.loads(path.read_text(encoding="utf-8")).get("scripts", {})
            except (json.JSONDecodeError, UnicodeDecodeError):
                continue
            for command in scripts.values():
                if not isinstance(command, str):
                    continue
                names = _flat(_SH_READ.findall(command)) | _flat(_JS_READ.findall(command))
                add(names - _flat(_PKG_ASSIGN.findall(command)) - _SHELL_BUILTINS, rel)
            continue
        try:
            text = path.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue
        if _is_shell_in_scope(rel):
            names = _shell_external_reads(_strip_shell_comments(text))
            if suffix == ".bats":
                names = {name for name in names if not name.startswith("BATS_")}
            add(names, rel)
        elif suffix in _JS_SUFFIXES:
            plain = _flat(_JS_READ.findall(text)) - _flat(_JS_ASSIGN.findall(text))
            add(plain | _flat(_JS_READ_DEFAULT.findall(text)), rel)
            add(_interface_env_names(text, _JS_INTERFACE_ENV), rel)
        elif suffix == ".py":
            add(_flat(_PY_READ.findall(text)) - _flat(_PY_ASSIGN.findall(text)), rel)
            add(_interface_env_names(text, _PY_INTERFACE_ENV), rel)
    return reads


def _tracked_plugin_files() -> list[str]:
    """走査する追跡ファイル。プラグインと、ライブラリ（libs/<name>/）と、開発ツール（tools/<name>/）と、製品（packages/<name>/）。"""
    # リポのファイルの一覧はテストの入力で、テスト対象の出力でないので添付しない。
    out = subprocess.run(
        ["git", "ls-files", "plugins", "libs", "tools", "packages"],
        cwd=_REPO_ROOT,
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    # docs-site と living-docs の fixture のソースは検証にかけるデータで、どのテストスイートも実行しない。pecot-actions の dist は src をまとめた生成物。
    return [
        line
        for line in out.splitlines()
        if "/node_modules/" not in line
        and not line.startswith(
            ("tools/docs-site/tests/fixtures/", "tools/living-docs/tests/fixtures/")
        )
        and not re.match(r"packages/pecot-actions/[^/]+/dist/", line)
    ]


# プラグインのディレクトリ名 → そのプラグインのテストスイートが使う env の namedInput。
_PLUGIN_ENV_INPUT = {
    "pecot-workflow": "pecotPluginEnv",
    "pecot-visual": "pecotvPluginEnv",
}
# プラグインのディレクトリ名 → そのプラグインの test / lint の Globals。
_PLUGIN_GLOBALS = {
    "pecot-workflow": ("pecotPluginTestGlobals",),
    "pecot-visual": ("pecotvPluginTestGlobals", "pecotvPluginLintGlobals"),
}


def _named_env(input_name: str) -> set[str]:
    nx_json = json.loads((_REPO_ROOT / "nx.json").read_text(encoding="utf-8"))
    return {
        e["env"]
        for e in nx_json["namedInputs"].get(input_name, [])
        if isinstance(e, dict) and "env" in e
    }


def _declared_env() -> set[str]:
    """全テストスイート共通の env。"""
    return _named_env("env")


# プラグインの配布物に同梱し、そのプラグインのテストスイートが読むライブラリ → プラグインのディレクトリ名。
_BUNDLED_LIBS = {"libs/workflow-core": "pecot-workflow"}


def _plugin_of(rel: str) -> str:
    """ファイルの持ち主。プラグインはディレクトリ名、ライブラリは `libs/<name>`、開発ツールは `tools/<name>`、製品は `packages/<name>`。同梱するライブラリはプラグイン。"""
    parts = rel.split("/")
    if parts[0] == "plugins":
        return parts[1]
    lib = "/".join(parts[:2])
    return _BUNDLED_LIBS.get(lib, lib)


def _target_env(project: str) -> set[str]:
    """project.json の target が、inputs に直接書いた env。1 つの target だけが読む変数の宣言先。"""
    root = project if project.startswith(("libs/", "packages/", "tools/")) else f"plugins/{project}"
    data = json.loads((_REPO_ROOT / root / "project.json").read_text(encoding="utf-8"))
    return {
        e["env"]
        for target in data["targets"].values()
        for e in target.get("inputs", [])
        if isinstance(e, dict) and "env" in e
    }


def _declared_for(plugin: str) -> set[str]:
    """そのプラグインのテストスイートで値の変化が再実行を起こす変数（共通 + プラグイン別 + target の inputs）。

    libs/<name>/ のライブラリ・tools/<name>/ の開発ツール・packages/<name>/ の製品は専用の env を持たず、共通の env と target の inputs だけを宣言済みとみなす。
    """
    if plugin not in _PLUGIN_ENV_INPUT:
        return _declared_env() | (
            _target_env(plugin) if plugin.startswith(("libs/", "packages/", "tools/")) else set()
        )
    return _declared_env() | _named_env(_PLUGIN_ENV_INPUT[plugin]) | _target_env(plugin)


def _all_declared_env() -> set[str]:
    return _declared_env().union(
        *(_named_env(name) | _target_env(plugin) for plugin, name in _PLUGIN_ENV_INPUT.items())
    )


@pytest.fixture(scope="module")
def repo_reads() -> dict[str, set[str]]:
    return scan_env_reads(_REPO_ROOT, _tracked_plugin_files())


@allure.title(
    "環境変数の読み取りは、プラグインの env か共通の env に宣言するか、_EXEMPT に理由を添えて載せる"
)
def test_every_env_read_is_declared_or_exempt(repo_reads: dict[str, set[str]]) -> None:
    """テストスイートが読むコードと設定から抜き出した環境変数の、宣言のテストです。読む変数がすべて、プラグインの `env`・共通の `env`・target の `inputs` のどれかに宣言されているか、`_EXEMPT` に載っていることを確認します。"""
    with given_step("リポジトリの追跡ファイルが読む環境変数の一覧がある"):
        reads = repo_reads

    with when_step("読まれる環境変数から、宣言と免除のどちらも無いものを集める"):
        undeclared: dict[str, list[str]] = {}
        for name, files in sorted(reads.items()):
            if name in _EXEMPT:
                continue
            missing = sorted(f for f in files if name not in _declared_for(_plugin_of(f)))
            if missing:
                undeclared[name] = missing[:3]

    with then_step("宣言と免除のどちらも無い変数は存在しない"):
        assert not undeclared, (
            "次の環境変数が、どこにも宣言されていません。"
            "宣言先は、読むファイルのあるプラグインの env、共通の env、_EXEMPT のどれかです。"
            "プラグインの env は nx.json の pecotPluginEnv / pecotvPluginEnv を指します。"
            "結果を左右するなら、そのプラグインの env へ載せてください。"
            "1 つの target の結果だけを左右するなら、その target の inputs へ載せてください。"
            "全テストスイートに関わるなら、共通の env へ載せてください。"
            "結果を左右しないなら、理由を添えて _EXEMPT へ載せてください:\n"
            + "\n".join(f"  {name}: {files}" for name, files in undeclared.items())
        )


@allure.title("共通の env には、すべてのプラグインが読む変数だけを置く")
def test_common_env_is_only_what_every_plugin_reads(repo_reads: dict[str, set[str]]) -> None:
    """`nx.json` の共通の `env` のテストです。読み取りが見える変数について、一部のプラグインしか読まないものが含まれていないことを確認します。プラグインの env を持たない project（pecot-tools・ライブラリ）が読む変数は、共通の env にしか置けないので対象から外します。"""
    with given_step("リポジトリの追跡ファイルが読む環境変数の一覧と、共通の env がある"):
        reads = repo_reads
        common = sorted(_declared_env())

    with when_step("共通の env の変数ごとに、読むプラグインを集める"):
        narrow = {
            name: sorted({_plugin_of(f) for f in reads[name]} & set(_PLUGIN_ENV_INPUT))
            for name in common
            if name in reads
            and {_plugin_of(f) for f in reads[name]} <= set(_PLUGIN_ENV_INPUT)
            and len({_plugin_of(f) for f in reads[name]} & set(_PLUGIN_ENV_INPUT))
            < len(_PLUGIN_ENV_INPUT)
        }

    with then_step("一部のプラグインしか読まない変数が、共通の env に無い"):
        assert not narrow, f"共通の env にあるが、一部のプラグインしか読まない変数: {narrow}"


@allure.title("{plugin} の env に載せた変数は、そのプラグインのファイルに名前が出てくる")
@pytest.mark.parametrize("plugin", sorted(_PLUGIN_ENV_INPUT))
def test_plugin_env_is_mentioned_in_that_plugin(plugin: str) -> None:
    """プラグインの `env` に載せた変数のテストです。すべての変数の名前が、そのプラグインの追跡しているファイルのどこかに出てくることを確認します。"""
    with given_step(f"{plugin} の env に載せた変数がある"):
        pending = _named_env(_PLUGIN_ENV_INPUT[plugin])

    with when_step(f"{plugin} のファイルを読んで、変数の名前が出てくるか探す"):
        for rel in _tracked_plugin_files():
            if not pending:
                break
            if not rel.startswith(f"plugins/{plugin}/"):
                continue
            try:
                text = (_REPO_ROOT / rel).read_text(encoding="utf-8")
            except (UnicodeDecodeError, OSError):
                continue
            pending = {name for name in pending if name not in text}
        absent = sorted(pending)

    with then_step("どのファイルにも出てこない変数が無い"):
        assert not absent, f"plugins/{plugin} のどのファイルにも出てこない変数: {absent}"


@allure.title(
    "{plugin} のテストスイートの共通入力は、共通の env とそのプラグインの env を含み、ほかのプラグインの env を含まない"
)
@pytest.mark.parametrize("plugin", sorted(_PLUGIN_ENV_INPUT))
def test_lane_globals_include_common_and_plugin_env(plugin: str) -> None:
    """`nx.json` のテストスイートの共通入力（`namedInputs`）のテストです。共通の `env` とプラグインの `env` が含まれ、ほかのプラグインの `env` が含まれていないことを確認します。"""
    with given_step("nx.json がある"):
        nx_json_path = _REPO_ROOT / "nx.json"

    with when_step("nx.json を読む"):
        nx_json = json.loads(nx_json_path.read_text(encoding="utf-8"))

    with then_step("テストスイートの globals に、共通の env とプラグインの env だけが入る"):
        for globals_name in _PLUGIN_GLOBALS[plugin]:
            entries = [e for e in nx_json["namedInputs"][globals_name] if isinstance(e, str)]
            assert "env" in entries, f"{globals_name} に共通の env が無い"
            assert _PLUGIN_ENV_INPUT[plugin] in entries, f"{globals_name} にプラグインの env が無い"
            others = {v for k, v in _PLUGIN_ENV_INPUT.items() if k != plugin}
            assert not others & set(entries), f"{globals_name} に他プラグインの env が入っている"


@allure.title(
    "libs の追跡ファイルは走査し、宣言済みとみなすのは共通の env と target の inputs だけにする"
)
def test_library_project_files_are_scanned_against_the_common_env() -> None:
    """`libs/<name>/` のファイルの走査のテストです。`libs/text-rules/index.ts` が走査の対象に含まれ、宣言済みの扱いが共通の `env` と target の `inputs` だけになることを確認します。"""
    with given_step("libs/text-rules/index.ts を追跡しているリポジトリがある"):
        library_file = "libs/text-rules/index.ts"

    with when_step("追跡しているファイルの一覧を得る"):
        files = _tracked_plugin_files()

    with then_step(
        "libs 配下も走査の対象で、宣言済みとみなすのは共通の env と target の inputs だけになる"
    ):
        assert library_file in files
        assert _plugin_of(library_file) == "libs/text-rules"
        assert _plugin_of("plugins/pecot-tools/cli/src/a.ts") == "pecot-tools"
        assert _declared_for("libs/text-rules") == _declared_env() | {"PECOT_TEST_LEVELS"}


@allure.title("プラグインに同梱するライブラリは、そのプラグインの env で宣言済みとみなす")
def test_bundled_library_is_scanned_against_its_plugin_env() -> None:
    """`libs/workflow-core` の走査のテストです。同梱先の `pecot-workflow` のプラグインに属するものとして扱い、`test-lib` の入力に `pecotPluginEnv` を持つことを確認します。"""
    with given_step("プラグインに同梱するライブラリ libs/workflow-core がある"):
        project_json = _REPO_ROOT / "libs/workflow-core/project.json"

    with when_step("ライブラリの所属するプラグインを調べ、project.json を読む"):
        plugin = _plugin_of("libs/workflow-core/src/infra/paths.ts")
        project = json.loads(project_json.read_text(encoding="utf-8"))

    with then_step(
        "所属するプラグインは pecot-workflow で、test-lib の入力にそのプラグインの env がある"
    ):
        assert plugin == "pecot-workflow"
        assert "pecotPluginEnv" in project["targets"]["test-lib"]["inputs"]


@allure.title("_EXEMPT の変数は、現在も読み取りが存在する")
def test_exempt_entries_are_still_read(repo_reads: dict[str, set[str]]) -> None:
    """`_EXEMPT` に載せた変数のテストです。読まれなくなった変数が残っておらず、すべてがどこかで読まれていることを確認します。"""
    with given_step("リポジトリの追跡ファイルが読む環境変数の一覧と、_EXEMPT がある"):
        reads = repo_reads

    with when_step("読まれていない _EXEMPT の項目を集める"):
        stale = sorted(name for name in _EXEMPT if name not in reads)

    with then_step("読まれていない項目が残っていない"):
        assert not stale, f"_EXEMPT に残っているが、どこからも読まれていない変数: {stale}"


@allure.title("_EXEMPT の変数は、env に宣言済みの変数と重ならない")
def test_exempt_and_declared_do_not_overlap() -> None:
    """`_EXEMPT` と、`env` に宣言した変数のテストです。2 つの集合に共通する変数が存在しないことを確認します。"""
    with given_step("nx.json に宣言済みの変数と、_EXEMPT がある"):
        exempt = set(_EXEMPT)

    with when_step("宣言済みの変数と _EXEMPT の重なりを集める"):
        both = sorted(exempt & _all_declared_env())

    with then_step("重なりが無い"):
        assert not both, f"env に宣言済みの変数が _EXEMPT にもある: {both}"


@allure.title("_EXEMPT のすべての変数に、理由を添える")
def test_exempt_reasons_are_not_empty() -> None:
    """`_EXEMPT` の各項目のテストです。すべての変数の理由が、空ではない文字列であることを確認します。"""
    with given_step("理由を添えた _EXEMPT がある"):
        reasons = list(_EXEMPT.values())

    with when_step("理由の空白を取り除く"):
        stripped = [reason.strip() for reason in reasons]

    with then_step("すべての理由が空でない"):
        assert all(stripped)


# --- 検出の仕組み自体を固定する。走査が対象を取りこぼさないことを確かめる ---


@allure.title(
    "走査は、シェル・JSON・TypeScript・Python などの各種のファイルから、宣言されていない変数を見つける"
)
def test_scan_finds_undeclared_variable_in_each_kind_of_file(tmp_path: Path) -> None:
    """環境変数の走査（`scan_env_reads`）のテストです。シェルのスクリプトと `bin`、`package.json`、設定とソースとテストの TypeScript、Python のファイルに書いた 8 つの変数を、すべて検出することを確認します。"""
    with given_step("種類の違うファイルが、宣言の無い変数をそれぞれ読む"):
        files = {
            "plugins/p/cli/bin/run-tests.sh": 'echo "${UNDECLARED_SH:-x}"\n',
            "plugins/p/cli/bin/run-lint.sh": 'if [ -n "$UNDECLARED_LINT" ]; then :; fi\n',
            "plugins/p/bin/wrapper": "echo $UNDECLARED_BIN\n",
            "plugins/p/cli/package.json": json.dumps(
                {"scripts": {"test": "vitest run $UNDECLARED_PKG"}}
            ),
            "plugins/p/cli/vitest.config.ts": "export default { x: process.env.UNDECLARED_VITEST }\n",
            "plugins/p/cli/src/a.ts": "const v = process.env['UNDECLARED_SRC']\n",
            "plugins/p/cli/tests/a.test.ts": "const v = process.env.UNDECLARED_TS_TEST\n",
            "plugins/p/cli/core.py": 'import os\nv = os.environ.get("UNDECLARED_PY")\n',
        }
        for rel, text in files.items():
            (tmp_path / rel).parent.mkdir(parents=True, exist_ok=True)
            (tmp_path / rel).write_text(text, encoding="utf-8")

    with when_step("ファイルを走査して、環境変数の読み取りを集める"):
        reads = scan_env_reads(tmp_path, list(files))

    with then_step("すべての変数が見つかる"):
        assert set(reads) == {
            "UNDECLARED_SH",
            "UNDECLARED_LINT",
            "UNDECLARED_BIN",
            "UNDECLARED_PKG",
            "UNDECLARED_VITEST",
            "UNDECLARED_SRC",
            "UNDECLARED_TS_TEST",
            "UNDECLARED_PY",
        }


@allure.title("走査は、ファイル自身が代入した変数を数えない")
def test_scan_ignores_variables_the_file_assigns_itself(tmp_path: Path) -> None:
    """シェルの代入や `vi.stubEnv` など、ファイル自身が環境変数を設定する場合のテストです。外の値を読まないため、検出結果が空になることを確認します。"""
    with given_step("ファイル自身が代入した変数を読むファイルがある"):
        files = {
            "plugins/p/cli/bin/run-tests.sh": 'LOCAL_SH=1\nexport EXPORTED_SH=2\necho "$LOCAL_SH $EXPORTED_SH"\n',
            "plugins/p/cli/package.json": json.dumps(
                {"scripts": {"test": "SET_PKG=1 vitest run $SET_PKG"}}
            ),
            "plugins/p/cli/src/a.test.ts": (
                "process.env.SET_TS = 'x'\nconst v = process.env.SET_TS\n"
                "vi.stubEnv('STUBBED', '1')\nconst w = process.env.STUBBED\n"
            ),
            "plugins/p/cli/t.py": (
                'import os\nmonkeypatch.setenv("SET_PY", "1")\nv = os.environ.get("SET_PY")\n'
            ),
        }
        for rel, text in files.items():
            (tmp_path / rel).parent.mkdir(parents=True, exist_ok=True)
            (tmp_path / rel).write_text(text, encoding="utf-8")

    with when_step("ファイルを走査して、環境変数の読み取りを集める"):
        reads = scan_env_reads(tmp_path, list(files))

    with then_step("何も見つからない"):
        assert reads == {}


@allure.title("走査は、コメントの中の変数とシェルの組み込みの変数を数えない")
def test_scan_skips_comments_and_shell_builtins(tmp_path: Path) -> None:
    """コメントの中の変数と、`BASH_SOURCE` や `PWD` のようなシェルの組み込みの変数がある場合のテストです。検出結果が空になることを確認します。"""
    with given_step("コメントとシェルの組み込みの変数だけを持つスクリプトがある"):
        rel = "plugins/p/cli/bin/run-tests.sh"
        (tmp_path / rel).parent.mkdir(parents=True)
        (tmp_path / rel).write_text(
            '# NODE_V8_COVERAGE=\'\' bash run-tests.sh\nDIR="$(dirname "${BASH_SOURCE[0]}")"\ncd "$PWD"\n',
            encoding="utf-8",
        )

    with when_step("スクリプトを走査して、環境変数の読み取りを集める"):
        reads = scan_env_reads(tmp_path, [rel])

    with then_step("何も見つからない"):
        assert reads == {}


def _write_files(root: Path, files: dict[str, str]) -> list[str]:
    for rel, text in files.items():
        (root / rel).parent.mkdir(parents=True, exist_ok=True)
        (root / rel).write_text(text, encoding="utf-8")
    return list(files)


@allure.title("代入があっても、既定値つきの展開（{operator}）は外の値の読み取りとして数える")
@pytest.mark.parametrize("operator", [":-", "-", ":=", "="])
def test_scan_counts_default_expansion_even_when_the_file_assigns_the_variable(
    tmp_path: Path, operator: str
) -> None:
    """同じ変数に `X=${X:-1}` のような既定値つきの展開を代入するシェルのスクリプトのテストです。代入より先に外の値を読むため、その変数を検出することを確認します。"""
    with given_step(f"既定値の展開（{operator}）で、自分が代入する変数を読むスクリプトがある"):
        rels = _write_files(
            tmp_path,
            {
                "plugins/p/cli/bin/run-tests.sh": f'DEFAULTED_SH="${{DEFAULTED_SH{operator}1}}"\necho "$DEFAULTED_SH"\n'
            },
        )

    with when_step("スクリプトを走査して、環境変数の読み取りを集める"):
        reads = set(scan_env_reads(tmp_path, rels))

    with then_step("代入があっても、外の値の読み取りとして数える"):
        assert reads == {"DEFAULTED_SH"}


@allure.title("シェルでは、最初の代入より前の読み取りを、外の値の読み取りとして数える")
def test_scan_counts_shell_reads_before_the_first_assignment(tmp_path: Path) -> None:
    """ファイルの後ろで代入している変数の場合のテストです。代入より前の行で読む `READ_FIRST` は検出し、代入より後で読む `ASSIGNED_FIRST` は検出しないことを確認します。"""
    with given_step("代入の前に変数を読むスクリプトがある"):
        rels = _write_files(
            tmp_path,
            {
                "plugins/p/bin/wrapper": (
                    'if [ "${READ_FIRST:-}" != "1" ]; then :; fi\n'
                    "export READ_FIRST=1\n"
                    'echo "$READ_FIRST"\n'
                    "ASSIGNED_FIRST=0\n"
                    'echo "${ASSIGNED_FIRST:-x}"\n'
                )
            },
        )

    with when_step("スクリプトを走査して、環境変数の読み取りを集める"):
        reads = set(scan_env_reads(tmp_path, rels))

    with then_step("最初の代入より前の読み取りだけを数える"):
        assert reads == {"READ_FIRST"}


@allure.title("代入があっても、JavaScript の既定値つきの読み取り（{read} {default}）は数える")
@pytest.mark.parametrize("default", ["??", "||"])
@pytest.mark.parametrize("read", ["process.env.DEFAULTED_JS", "process.env['DEFAULTED_JS']"])
def test_scan_counts_js_default_reads_even_when_the_file_assigns_the_variable(
    tmp_path: Path, default: str, read: str
) -> None:
    """ファイルの中で代入している環境変数を、`??` か `||` で既定値を付けて読む TypeScript のテストです。`process.env.X` と `process.env['X']` のどちらの書き方でも、その変数を検出することを確認します。"""
    with given_step(f"代入と、既定値つきの読み取り（{read} {default}）を含む JS のファイルがある"):
        rels = _write_files(
            tmp_path,
            {
                "plugins/p/cli/src/a.ts": (
                    f"process.env.DEFAULTED_JS = 'x'\nconst v = {read} {default} 'fallback'\n"
                )
            },
        )

    with when_step("ファイルを走査して、環境変数の読み取りを集める"):
        reads = set(scan_env_reads(tmp_path, rels))

    with then_step("代入があっても、既定値つきの読み取りを数える"):
        assert reads == {"DEFAULTED_JS"}


@allure.title("走査は、tests 配下のシェルは読み、hooks 配下と対象外の場所のシェルは読まない")
def test_scan_reads_shell_under_tests_but_not_under_hooks(tmp_path: Path) -> None:
    """tests 配下、release の tests 配下、hooks 配下、`cli/src` 配下にシェルのスクリプトを置いた場合のテストです。tests 配下の 2 つの変数だけを検出し、hooks 配下と `cli/src` 配下の変数は検出しないことを確認します。"""
    with given_step("tests・hooks・src の下に、それぞれシェルのファイルがある"):
        rels = _write_files(
            tmp_path,
            {
                "plugins/p/cli/tests/bootstrap/run.sh": 'echo "${UNDECLARED_TESTS_SH:-}"\n',
                "plugins/p/cli/tests/release/audit.test.sh": 'echo "$UNDECLARED_RELEASE_TEST"\n',
                "plugins/p/scripts/x/tests/case.bats": 'echo "$UNDECLARED_BATS $BATS_TEST_DIRNAME"\n',
                "plugins/p/hooks/tests/session-start.test.sh": 'echo "$HOOKS_TEST_ONLY"\n',
                "plugins/p/hooks/src/core/dispatcher.sh": 'echo "$HOOKS_LIB_ONLY"\n',
                "plugins/p/cli/src/helper.sh": 'echo "$NOT_IN_SCOPE_SH"\n',
            },
        )

    with when_step("ファイルを走査して、環境変数の読み取りを集める"):
        reads = set(scan_env_reads(tmp_path, rels))

    with then_step("tests 配下のシェルの変数だけを数える"):
        assert reads == {
            "UNDECLARED_TESTS_SH",
            "UNDECLARED_RELEASE_TEST",
            "UNDECLARED_BATS",
        }


@allure.title("名前を定数で渡して読む場合は、interface-env のコメントの名前を数える")
def test_scan_counts_interface_env_names_for_reads_by_a_constant(tmp_path: Path) -> None:
    """TypeScript と Python のファイルに、`interface-env:` のコメントと、定数や変数で名前を渡す読み取りを書く場合のテストです。コメントに書いた 4 つの名前を、同じファイルの `stubEnv` に関わらず、すべて検出することを確認します。"""
    with given_step("名前を定数で渡して読み、interface-env のコメントを添えたファイルがある"):
        rels = _write_files(
            tmp_path,
            {
                "plugins/p/cli/src/a.test.ts": (
                    "vi.stubEnv('A', '1')\n// interface-env: A B\nconst v = process.env[NAMES.a]\n"
                ),
                "plugins/p/cli/core.py": (
                    "import os\n# interface-env: C, D\nv = os.environ.get(name)\n"
                ),
            },
        )

    with when_step("ファイルを走査して、環境変数の読み取りを集める"):
        reads = set(scan_env_reads(tmp_path, rels))

    with then_step("interface-env のコメントの名前で数える"):
        assert reads == {"A", "B", "C", "D"}


@allure.title("interface-env の none と、文字列の中の目印は数えない")
def test_scan_skips_interface_env_none_and_markers_inside_strings(tmp_path: Path) -> None:
    """`interface-env: none` と、行頭ではない文字列の中の `interface-env:` がある場合のテストです。行頭のコメントの `KEPT` だけを検出することを確認します。"""
    with given_step("interface-env: none と、文字列の中の目印を含むファイルがある"):
        rels = _write_files(
            tmp_path,
            {
                "plugins/p/cli/src/a.test.ts": (
                    "// interface-env: none\n"
                    "  // interface-env: KEPT\n"
                    "const s = '// interface-env: E\\n'\n"
                    "const t = `x\\n// interface-env: F`\n"
                ),
                "plugins/p/cli/core.py": "# interface-env: none\ns = '# interface-env: G'\n",
            },
        )

    with when_step("ファイルを走査して、環境変数の読み取りを集める"):
        reads = set(scan_env_reads(tmp_path, rels))

    with then_step("文字列の中の目印と none を数えない"):
        assert reads == {"KEPT"}


@allure.title("interface-env のコメントからは、変数名の形をした語だけを取り出す")
def test_scan_keeps_only_valid_names_in_interface_env(tmp_path: Path) -> None:
    """`interface-env:` のコメントに、ワイルドカードを含む名前と、説明の文字列を書く場合のテストです。`PECOT_GITHUB_*_TOKEN` と `PLAIN_NAME` だけを検出し、説明の語は検出しないことを確認します。"""
    with given_step("変数名の形ではない語を含む interface-env のコメントがある"):
        rels = _write_files(
            tmp_path,
            {
                "plugins/p/cli/src/a.ts": (
                    "/* interface-env: PECOT_GITHUB_*_TOKEN (see foo.bar) PLAIN_NAME */\n"
                ),
            },
        )

    with when_step("ファイルを走査して、環境変数の読み取りを集める"):
        reads = set(scan_env_reads(tmp_path, rels))

    with then_step("変数名の形をした語だけが残る"):
        assert reads == {"PECOT_GITHUB_*_TOKEN", "PLAIN_NAME"}
