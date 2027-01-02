# syntax=docker/dockerfile:1
# シナリオが公式の GitHub MCP サーバを stdio で起動するため、実行ファイルを写す。版は packages/pecot-actions/workflows/pecot-review.yml と同じ。
FROM ghcr.io/github/github-mcp-server:v2.4.2@sha256:ee8e77d5aef64020a222d95900fc91064259dfd683b71db315c79a618d8eec97 AS github-mcp-server

FROM mcr.microsoft.com/devcontainers/base:ubuntu26.04@sha256:e15941f70f26542ef9b0ef4bb64f88b8ecdfe8c3372e730ab6e405792805e742

LABEL org.opencontainers.image.source=https://github.com/pecotcraft/pecot

# libreoffice・poppler-utils は PPTX→PDF 変換と PDF の抽出のため (#165)。
# parallel（GNU parallel）は、bats の --jobs で @test を並べて動かすため (#844)。
# build-essential・cmake・autoconf・automake・libtool・zlib1g-dev は、tools/ja-writing が KNP と Juman++ を組み立てるため (#1040)。
# --no-install-recommends を付けない。日本語の抽出に要る poppler-data は recommends でしか入らない。
RUN apt-get update \
  && DEBIAN_FRONTEND=noninteractive apt-get install -y shellcheck tmux fontconfig fonts-noto-cjk fonts-inter fonts-crosextra-carlito libreoffice-impress libreoffice-calc poppler-utils parallel build-essential cmake autoconf automake libtool zlib1g-dev bubblewrap socat \
  && rm -rf /var/lib/apt/lists/*

# PPTX のフォント名を deb の実体へ寄せる。無いと PDF 変換でフォントが崩れる (#728)。
# weak alias だと LibreOffice が Noto Sans CJK SC (簡体字) を選ぶため strong にする。
RUN <<'EOF'
set -e
cat >/etc/fonts/local.conf <<'XML'
<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
  <alias binding="strong">
    <family>Noto Sans JP</family>
    <prefer><family>Noto Sans CJK JP</family></prefer>
  </alias>
  <alias binding="strong">
    <family>Calibri Light</family>
    <prefer><family>Carlito</family></prefer>
  </alias>
</fontconfig>
XML
fc-cache -f
EOF

COPY --from=github-mcp-server /server/github-mcp-server /usr/local/bin/github-mcp-server
RUN github-mcp-server --version

# Claude Code はネイティブ版を vscode の持ち物で入れる。
# root の持ち物だと、セッション中の自動更新が権限で止まる (#134)。
USER vscode
RUN bash -o pipefail -c 'curl -fsSL https://claude.ai/install.sh | bash' \
  && /home/vscode/.local/bin/claude --version
USER root
ENV PATH="/home/vscode/.local/bin:${PATH}"
