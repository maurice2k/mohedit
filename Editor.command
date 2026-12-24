#!/bin/zsh
# Starts the editor from a checkout and opens it in the browser.
cd "${0:A:h}" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
[ -d node_modules ] || npm ci || exit 1
exec node --disable-warning=ExperimentalWarning bin/mohedit.ts
