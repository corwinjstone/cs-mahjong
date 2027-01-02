#!/usr/bin/env bash
# Puts the website at / and the game at /mahjong/, ready to publish from dist/.
set -euo pipefail
cd "$(dirname "$0")"
domain=$(grep -v '^#' DOMAIN | tr -d '[:space:]' || true)
rm -rf dist && mkdir dist
cp -r mahjong-site/. dist/
cp -r mahjong-game dist/mahjong && rm -f dist/mahjong/README.md
cp mahjong-site/levels.js dist/mahjong/levels.js   # the level figures' entrances, shared with the game
cp -r mahjong-dashboard dist/admin   # the studio dashboard, for the designer and developer
touch dist/.nojekyll
if [ -n "$domain" ]; then site="https://$domain"; echo "$domain" > dist/CNAME; else site="https://corwinjstone.github.io/cs-mahjong"; fi
sed -i "s#__SITE__#$site#g" dist/index.html
v=${GITHUB_SHA:-$(git rev-parse HEAD 2>/dev/null || date +%s)}
echo "{\"v\":\"${v:0:12}\",\"at\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\"}" > dist/mahjong/version.json   # tells open games to update
echo "Built for $site"
