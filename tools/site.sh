#!/bin/sh
# The website, put together from this repository: sh tools/site.sh <new folder>. The page in site/ is its front, the game lies in play/ (what it loads and nothing else: no tests, tools or papers).
# .github/workflows/pages.yml does this at every push to main; to look at it here: python3 -m http.server 8765 -d <new folder>
set -eu
cd "$(dirname "$0")/.."; to=$1; mkdir -p "$to/play"
cp -R site/. title.webp title_p.webp "$to/"
git ls-files -z | grep -zvE '^(site|tests|tools|docs|\.github|\.claude)/|^(package.*\.json|CLAUDE\.md|AGENTS\.md|CONTRIBUTING\.md|README\.md|\.git.*)$' | tar cf - --null -T - | tar xf - -C "$to/play"
touch "$to/.nojekyll"; du -sh "$to"
