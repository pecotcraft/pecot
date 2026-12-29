# シェルのコマンドを単純コマンドに分け、止める対象の gh の呼び出しを pr・issue・stack の名前で 1 行ずつ出力する。
# 単一引用符の中とヒアドキュメントの本文は文字列とする。二重引用符の中の $() とバッククォートは、コマンドとして判定する。

function special(c) {
  return index(" \t\n;&|()<>`$\"\\", c) > 0 || c == sq
}

# 語に文字を足す。判定に使う語は短いので、長い語は途中までで止める。plain は、引用符の外で始まる語
function piece(d, c, quoted) {
  if (!open[d]) { open[d] = 1; count[d]++; word[d, count[d]] = ""; size[d] = 0; plain[d, count[d]] = !quoted }
  if (size[d]++ < 1000) word[d, count[d]] = word[d, count[d]] c
}

function end_command(d) {
  if (count[d] > 0) judge(d)
  count[d] = 0
  open[d] = 0
}

# リポジトリの指定（-R・--repo）を読み飛ばし、次の語の位置を返す
function skip_repo(d, k) {
  while (k <= count[d]) {
    if (word[d, k] == "-R" || word[d, k] == "--repo") k += 2
    else if (word[d, k] ~ /^(-R.|--repo=)/) k++
    else break
  }
  return k
}

function judge(d,   k, group, action) {
  k = 1
  while (k <= count[d] && plain[d, k] && (word[d, k] ~ /^[A-Za-z_][A-Za-z0-9_]*=/ || word[d, k] ~ /^(if|then|elif|else|while|until|do|time|!|[{])$/)) k++
  if (k > count[d] || word[d, k] !~ /^(.*\/)?gh$/) return
  k = skip_repo(d, k + 1)
  if (k > count[d]) return
  group = word[d, k]
  if (group != "pr" && group != "issue" && group != "stack") return
  k = skip_repo(d, k + 1)
  action = k <= count[d] ? word[d, k] : ""
  if (group == "stack" ? action == "view" : (action != "create" && action != "new")) return
  for (; k <= count[d]; k++) if (plain[d, k] && (word[d, k] == "--help" || word[d, k] == "-h")) return
  print group
}

function read_heredoc(   dash, delimiter, quote, c) {
  i += 2
  if (ch[i] == "-") { dash = 1; i++ }
  while (ch[i] == " " || ch[i] == "\t") i++
  for (; i <= n; i++) {
    c = ch[i]
    if (quote != "" ? c == quote : c == sq || c == "\"") quote = quote == "" ? c : ""
    else if (quote == "" && special(c) && c != "\\") break
    else if (c != "\\") delimiter = delimiter c
  }
  if (delimiter != "") { heredocs++; heredoc[heredocs] = delimiter; heredoc_dash[heredocs] = dash }
}

function skip_heredoc_bodies(   k, line, length_read) {
  for (k = 1; k <= heredocs; k++) {
    while (i <= n) {
      line = ""
      length_read = 0
      for (; i <= n && ch[i] != "\n"; i++) if (length_read++ < 1000) line = line ch[i]
      i++
      if (heredoc_dash[k]) sub(/^\t+/, "", line)
      if (line == heredoc[k]) break
    }
  }
  heredocs = 0
}

# $( か ` で始まるコマンドの置換を読む。置換でなければ 0 を返す
function substitution(d, c) {
  if (c == "`" && closing[d] != "`") { i++; parse(d + 1, "`"); return 1 }
  if (c == "$" && ch[i + 1] == "(") { i += 2; parse(d + 1, ")"); return 1 }
  return 0
}

function read_double_quoted(d,   c) {
  piece(d, "", 1)
  i++
  while (i <= n) {
    c = ch[i]
    if (c == "\"") { i++; return }
    if (c == "\\") { piece(d, ch[i + 1], 1); i += 2 }
    else if (!substitution(d, c)) { piece(d, c, 1); i++ }
  }
}

# terminator まで（空なら最後まで）のコマンドを読む
function parse(d, terminator,   c) {
  closing[d] = terminator; count[d] = 0; open[d] = 0
  while (i <= n) {
    c = ch[i]
    if (terminator != "" && c == terminator) { i++; break }
    if (c == " " || c == "\t") { open[d] = 0; i++ }
    else if (c == "\n") { end_command(d); i++; if (heredocs) skip_heredoc_bodies() }
    else if (c == ";" || c == "&" || c == "|" || c == ")") { end_command(d); i++ }
    else if (c == "(") { end_command(d); i++; parse(d + 1, ")") }
    else if (c == "#" && !open[d]) { while (i <= n && ch[i] != "\n") i++ }
    else if (c == "<" && ch[i + 1] == "<" && ch[i + 2] != "<") { open[d] = 0; read_heredoc() }
    else if (c == "<" || c == ">") { open[d] = 0; i++; while (i <= n && index("<>&|", ch[i])) i++ }
    else if (c == sq) {
      piece(d, "", 1)
      for (i++; i <= n && ch[i] != sq; i++) piece(d, ch[i], 1)
      i++
    }
    else if (c == "\"") read_double_quoted(d)
    else if (c == "\\") { if (ch[i + 1] != "\n") piece(d, ch[i + 1], 0); i += 2 }
    else if (substitution(d, c)) piece(d, "", 0)
    else { piece(d, c, 0); i++ }
  }
  end_command(d)
}

{
  if (NR > 1) ch[++n] = "\n"
  length_line = split($0, line_characters, "")
  for (k = 1; k <= length_line; k++) ch[++n] = line_characters[k]
}
END { sq = sprintf("%c", 39); i = 1; parse(1, "") }
