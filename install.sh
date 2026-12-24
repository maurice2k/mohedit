#!/bin/sh
# Installs the MOHAA editor on a Mac for the current user.
#   curl -fsSL https://raw.githubusercontent.com/maurice2k/mohedit/main/install.sh | sh
set -eu
main() {
  repo='maurice2k/mohedit'; base="${MOHEDIT_DOWNLOAD:-https://github.com/$repo/releases/latest/download}"
  [ "$(uname -s)" = Darwin ] || { echo 'This installer is for the Mac. On Windows use install.ps1, elsewhere run it from the source (see README).' >&2; exit 1; }
  if [ "$(sysctl -n hw.optional.arm64 2>/dev/null || echo 0)" = 1 ]; then file=mohedit-mac-arm64.tar.gz; else file=mohedit-mac-x64.tar.gz; fi
  root="$HOME/Library/Application Support/mohedit-app"; mkdir -p "$root/versions" "$HOME/.local/bin"; tmp="$(mktemp -d "$root/new-XXXXXX")"; trap 'rm -rf "$tmp"' EXIT
  echo 'Downloading the MOHAA editor ...'
  curl -fsSL "$base/SHA256SUMS" -o "$tmp/SHA256SUMS" || { echo "The download did not work. Is there a release? See https://github.com/$repo/releases" >&2; exit 1; }
  curl -fL --progress-bar "$base/$file" -o "$tmp/$file"
  want="$(awk -v f="$file" '$2 == f { print $1 }' "$tmp/SHA256SUMS")"; got="$(shasum -a 256 "$tmp/$file" | cut -d' ' -f1)"
  [ -n "$want" ] && [ "$want" = "$got" ] || { echo 'The download is damaged. Nothing was installed.' >&2; exit 1; }
  mkdir "$tmp/x"; tar -xf "$tmp/$file" -C "$tmp/x"; version="$(sed -n 's/.*"version":"\([^"]*\)".*/\1/p' "$tmp/x/mohedit/app.json")"
  case "$version" in ''|*[!0-9A-Za-z.-]*) echo 'Odd version number.' >&2; exit 1;; esac
  dir="$root/versions/$version"; [ -f "$dir/app.json" ] || mv "$tmp/x/mohedit" "$dir"
  "$dir/node" --disable-warning=ExperimentalWarning "$dir/bin/mohedit.ts" activate
  printf '#!/bin/sh\nexec "$HOME/Library/Application Support/mohedit-app/bin/mohedit" "$@"\n' > "$HOME/.local/bin/mohedit"; chmod +x "$HOME/.local/bin/mohedit"
  echo "Version $version is installed. Start it with: mohedit"
  case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) echo "Your shell does not look in ~/.local/bin yet. Add this line to ~/.zshrc:"; echo '  export PATH="$HOME/.local/bin:$PATH"';; esac
}
main
