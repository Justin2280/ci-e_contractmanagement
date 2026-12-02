#!/usr/bin/env bash
# Eindcontrole van begin tot eind in de draaiende app, op een verse testdatabase.
#   docs/qa/harness/eindcontrole/run.sh <werkmap> [poort]
# Stappen: testdatabase + server → stap 1 (uitnodiging tot en met "verstuurd") → server uit, antwoord van de klant en
# de flow-mail nabootsen (simuleer-tevredenheid.ts) → server aan → stap 2 (de rest van de app) → stap 3 (uitgerekende
# statussen en Inzetten per medewerker).
set -euo pipefail
W="${1:?werkmap}"; PORT="${2:-3210}"
HIER="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$W/shots"
export BASE="http://localhost:$PORT" SHOTS="$W/shots" NAAM="${NAAM:-Boris Prins}"
pkill -f "next dev -p $PORT" 2>/dev/null || true
"$HIER/../setup.sh" "$W/db" "$PORT" | tail -1
node "$HIER/stap1.cjs"
pkill -f "next dev -p $PORT"; sleep 3
echo "--- binnenkomende mails nabootsen (server staat uit)"
DATABASE_URL="pglite://$W/db" pnpm exec tsx "$HIER/../simuleer-tevredenheid.ts" "$NAAM"
NODE_USE_ENV_PROXY=1 DATABASE_URL="pglite://$W/db" AUTH_DEV_BYPASS_EMAIL=j.deweert@ci-engineers.com AUTH_SECRET=qa-lokaal \
  nohup pnpm exec next dev -p "$PORT" > "$W/db.server.log" 2>&1 &
for i in $(seq 1 90); do
  if curl -s -o /dev/null -w "%{http_code}" "$BASE/" | grep -q "200"; then break; fi
  sleep 2
done
node "$HIER/maak-excel.cjs" "$W/forms-export.xlsx"
XLSX="$W/forms-export.xlsx" node "$HIER/stap2.cjs"
node "$HIER/stap3.cjs"
pkill -f "next dev -p $PORT" || true
echo "--- eindcontrole klaar; screenshots in $W/shots"
