#!/usr/bin/env bash
# End-to-end check of the /api/data routes against a production build (`npm run build` first).
#   Keyless:   scripts/data-http-check.sh local
#   Postgres:  POSTGRES_DB_URL=<neon url> scripts/data-http-check.sh postgres
# Postgres mode uses a throwaway synthetic namespace and restarts the server mid-test to prove persistence.
set -euo pipefail
MODE=${1:-local}
PORT=${PORT:-3099}
BASE="http://localhost:$PORT"
JAR=$(mktemp); JAR2=$(mktemp)
H=(-H "content-type: application/json" -H "origin: $BASE")
pass() { echo "  ok  $*"; }
fail() { echo "FAIL  $*"; exit 1; }
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
# expect <status> <label> <curl args...>: fails the run on mismatch.
expect() { local want=$1 label=$2; shift 2; local got; got=$(code "$@"); [ "$got" = "$want" ] || fail "$label (want $want, got $got)"; pass "$label"; }

start() {
  if [ "$MODE" = postgres ]; then
    PARCHI_DATA_MODE=postgres PARCHI_DATA_ENV=${PARCHI_DATA_ENV:-demo-http-check} \
    PARCHI_DEMO_ACCESS_CODE=${PARCHI_DEMO_ACCESS_CODE:-synthetic-demo-code} \
    PARCHI_SESSION_SECRET=${PARCHI_SESSION_SECRET:-local-http-check-session-secret-0123456789} \
    PARCHI_WORKER_TOKEN=${PARCHI_WORKER_TOKEN:-local-http-check-worker-token-0123456789abcdef} \
    PORT=$PORT npx next start -p "$PORT" >/tmp/parchi-http-check.log 2>&1 &
  else
    # Keyless demo: no data mode and no doctor passcode (an empty value overrides any .env.local).
    PARCHI_DATA_MODE= PARCHI_DOCTOR_PASSCODE= PORT=$PORT npx next start -p "$PORT" >/tmp/parchi-http-check.log 2>&1 &
  fi
  SERVER=$!
  for _ in $(seq 1 60); do curl -sf "$BASE/api/data/status" >/dev/null 2>&1 && return; sleep 0.5; done
  fail "server did not start"
}
stop() { kill "$SERVER" 2>/dev/null || true; wait "$SERVER" 2>/dev/null || true; }
trap stop EXIT

start
STATUS=$(curl -s "$BASE/api/data/status"); echo "status: $STATUS"

if [ "$MODE" = local ]; then
  echo "$STATUS" | grep -q '"mode":"local"' || fail "expected local mode"
  echo "$STATUS" | grep -q '"persistent":false' || fail "local mode must not claim persistence"
  expect 404 "no data API in keyless mode" "$BASE/api/data/snapshot"
  expect 404 "no session in keyless mode" -X POST "${H[@]}" -d '{"accessCode":"x"}' "$BASE/api/data/session"
  for p in dashboard new patients followups rx/rx-seed-1; do [ "$(code "$BASE/$p")" = 200 ] || fail "/$p"; done; pass "app pages render keyless"
  echo "KEYLESS HTTP CHECK PASSED"; exit 0
fi

echo "$STATUS" | grep -q '"mode":"postgres"' || fail "expected postgres mode"
# --- access control
expect 401 "snapshot without session -> 401" "$BASE/api/data/snapshot"
expect 401 "write without session -> 401" -X PUT "${H[@]}" -d '{}' "$BASE/api/data/patients/p-hacker1"
expect 401 "wrong access code -> 401" -X POST "${H[@]}" -d '{"accessCode":"wrong-code"}' "$BASE/api/data/session"
expect 403 "cross-site -> 403" -X POST -H 'content-type: application/json' -H 'origin: https://evil.example' -d '{"accessCode":"x"}' "$BASE/api/data/session"
expect 200 "session issued" -c "$JAR" -X POST "${H[@]}" -d "{\"accessCode\":\"${PARCHI_DEMO_ACCESS_CODE:-synthetic-demo-code}\"}" "$BASE/api/data/session"
( grep -q HttpOnly "$JAR" || grep -q '#HttpOnly_' "$JAR" ) || fail "cookie is HttpOnly"; pass "cookie is HttpOnly"
expect 401 "forged cookie -> 401" -b "parchi_data_session=demo-http-check.9999999999.forged" "$BASE/api/data/snapshot"

( curl -sf -b "$JAR" -X POST "${H[@]}" "$BASE/api/data/reset" >/dev/null ) || fail "environment reset to seed"; pass "environment reset to seed"
SNAP=$(curl -sf -b "$JAR" "$BASE/api/data/snapshot")
( echo "$SNAP" | node -e 'const s=JSON.parse(require("fs").readFileSync(0));if(s.patients.length!==3||s.revisions.length!==1)process.exit(1)' ) || fail "seeded: 3 patients, 1 approved revision"; pass "seeded: 3 patients, 1 approved revision"

# --- 1-2 create patient; input validation
PID="p-http$(date +%s)"
expect 400 "invalid patient -> 400" -b "$JAR" -X PUT "${H[@]}" -d "{\"id\":\"$PID\",\"name\":\"A\",\"age\":500,\"sex\":\"F\",\"language\":\"hi\",\"phone\":\"\",\"consent\":true}" "$BASE/api/data/patients/$PID"
( curl -sf -b "$JAR" -X PUT "${H[@]}" -d "{\"id\":\"$PID\",\"name\":\"Kavita Rao (Synthetic)\",\"age\":39,\"sex\":\"F\",\"language\":\"hi\",\"phone\":\"+91 90000 00077\",\"consent\":true,\"communicationConsent\":true}" "$BASE/api/data/patients/$PID" >/dev/null ) || fail "patient saved"; pass "patient saved"

# --- 5 draft (deterministic parse of a fully dictated line so it is confirmable)
RXID="rx-http$(date +%s)"
# The doctor's catalogue-match confirmation is part of the draft (Round 3 step 2); confirm it before sending.
DRAFT=$(npx tsx -e "import {parseTranscript} from './lib/parser'; import {confirmCandidate, viewMatch} from './lib/medicines/draftMatch'; const r=parseTranscript('Khansi. Cetirizine 10 mg ek goli raat ko khane ke baad, paanch din. Teen din baad dikhana.'); r.draft.medicines=r.draft.medicines.map((m)=>confirmCandidate(m, viewMatch(m).effective!.key)); console.log(JSON.stringify({id:'$RXID',patientId:'$PID',source:'typed',parser:'deterministic',transcriptRaw:'x',transcriptEdited:'x',draft:r.draft,unplaced:r.unplaced,parserNotes:r.notes}))")
expect 201 "draft created" -b "$JAR" -X POST "${H[@]}" -d "$DRAFT" "$BASE/api/data/prescriptions"
expect 200 "duplicate create is idempotent" -b "$JAR" -X POST "${H[@]}" -d "$DRAFT" "$BASE/api/data/prescriptions"
expect 400 "status is not client-writable" -b "$JAR" -X PATCH "${H[@]}" -d '{"status":"confirmed"}' "$BASE/api/data/prescriptions/$RXID"

FP=$(echo "$DRAFT" | npx tsx -e "import {fingerprint} from './lib/validate'; let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(fingerprint(JSON.parse(s).draft)))")
# --- 11 invalid confirmations
expect 409 "stale fingerprint -> 409" -b "$JAR" -X POST "${H[@]}" -d '{"expectedFingerprint":"00000000","idempotencyKey":"key-stale-1"}' "$BASE/api/data/prescriptions/$RXID/confirm"
expect 400 "malformed confirm -> 400" -b "$JAR" -X POST "${H[@]}" -d '{"expectedFingerprint":"zz"}' "$BASE/api/data/prescriptions/$RXID/confirm"
expect 404 "unknown prescription -> 404" -b "$JAR" -X POST "${H[@]}" -d "{\"expectedFingerprint\":\"$FP\",\"idempotencyKey\":\"key-missing-1\"}" "$BASE/api/data/prescriptions/rx-nothere1/confirm"
# --- 6-7 confirm + duplicate
R1=$(curl -sf -b "$JAR" -X POST "${H[@]}" -d "{\"expectedFingerprint\":\"$FP\",\"idempotencyKey\":\"key-confirm-1\"}" "$BASE/api/data/prescriptions/$RXID/confirm")
( echo "$R1" | grep -q '"revision":1' && echo "$R1" | grep -q '"idempotent":false' ) || fail "confirmed -> revision 1"; pass "confirmed -> revision 1"
R1b=$(curl -sf -b "$JAR" -X POST "${H[@]}" -d "{\"expectedFingerprint\":\"$FP\",\"idempotencyKey\":\"key-confirm-1\"}" "$BASE/api/data/prescriptions/$RXID/confirm")
( echo "$R1b" | grep -q '"idempotent":true' ) || fail "duplicate confirm is idempotent"; pass "duplicate confirm is idempotent"

# --- Step 3: reminder schedule proposed on confirmation, accepted once, idempotent on retry
SCHED=$(curl -sf -b "$JAR" "$BASE/api/data/snapshot" | node -e 'const s=JSON.parse(require("fs").readFileSync(0));const x=s.schedules.filter(x=>x.prescriptionId===process.argv[1]&&x.prescriptionRevision===1);if(x.length!==1||x[0].status!=="pending_acceptance")process.exit(1);console.log(x[0].id)' "$RXID") || fail "pending schedule proposed on confirmation"; pass "pending schedule proposed on confirmation ($SCHED)"
ACC=$(curl -sf -b "$JAR" -X POST "${H[@]}" -d '{}' "$BASE/api/data/schedules/$SCHED/accept")
( echo "$ACC" | node -e 'const r=JSON.parse(require("fs").readFileSync(0));if(r.schedule.status!=="active"||r.events.length!==5||r.events[0].localTime!=="21:00")process.exit(1)' ) || fail "accept defaults -> 5 events at 9:00 PM"; pass "accept defaults -> 5 events at 9:00 PM (HS)"
ACC2=$(curl -sf -b "$JAR" -X POST "${H[@]}" -d '{}' "$BASE/api/data/schedules/$SCHED/accept")
( echo "$ACC2" | node -e 'const r=JSON.parse(require("fs").readFileSync(0));if(r.events.length!==5)process.exit(1)' ) || fail "repeat accept idempotent"; pass "repeat accept is idempotent (still 5 events)"
expect 400 "invalid reminder time rejected" -b "$JAR" -X POST "${H[@]}" -d '{"times":{"night":"25:99"}}' "$BASE/api/data/schedules/$SCHED/accept"
expect 401 "worker endpoint without token -> 401" -X POST "$BASE/api/worker/dispatch-due"
expect 401 "worker endpoint with a browser session -> 401" -b "$JAR" -X POST "$BASE/api/worker/dispatch-due"
WK=$(curl -sf -X POST -H "authorization: Bearer ${PARCHI_WORKER_TOKEN:-local-http-check-worker-token-0123456789abcdef}" "$BASE/api/worker/dispatch-due")
( echo "$WK" | node -e 'const r=JSON.parse(require("fs").readFileSync(0));if(typeof r.prepared!=="number")process.exit(1)' ) || fail "worker processes due events"; pass "worker endpoint runs with token (prepared $(echo "$WK" | node -e 'console.log(JSON.parse(require("fs").readFileSync(0)).prepared)'))"

# --- 12 restart the server: data must survive
stop; start; pass "server restarted"
# --- 13 a second, independent authorised session
curl -sf -c "$JAR2" -X POST "${H[@]}" -d "{\"accessCode\":\"${PARCHI_DEMO_ACCESS_CODE:-synthetic-demo-code}\"}" "$BASE/api/data/session" >/dev/null
SNAP2=$(curl -sf -b "$JAR2" "$BASE/api/data/snapshot")
( echo "$SNAP2" | grep -q "Kavita Rao (Synthetic)" ) || fail "patient visible to second session after restart"; pass "patient visible to second session after restart"
( echo "$SNAP2" | grep -q "\"$RXID\"" ) || fail "prescription visible to second session after restart"; pass "prescription visible to second session after restart"
( echo "$SNAP2" | node -e 'const s=JSON.parse(require("fs").readFileSync(0));const sc=s.schedules.find(x=>x.id===process.argv[1]);const ev=s.doseEvents.filter(e=>e.scheduleId===process.argv[1]);if(sc?.status!=="active"||ev.length!==5)process.exit(1)' "$SCHED" ) || fail "schedule + events survive restart, visible to second session"; pass "active schedule + 5 events survive restart and are visible to a second session"

# --- 8-10 edit after confirmation -> new revision; old snapshot preserved
EDIT=$(echo "$SNAP2" | npx tsx -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const rx=JSON.parse(s).prescriptions.find((r:any)=>r.id==='$RXID');rx.draft.medicines[0].duration_days=7;console.log(JSON.stringify({draft:rx.draft}))})")
P=$(curl -sf -b "$JAR2" -X PATCH "${H[@]}" -d "$EDIT" "$BASE/api/data/prescriptions/$RXID")
( echo "$P" | grep -q '"status":"draft"' && echo "$P" | grep -q '"supersededReason":"edited_after_confirmation"' ) || fail "edit after confirmation -> draft, revision 1 superseded"; pass "edit after confirmation -> draft, revision 1 superseded"
FP2=$(echo "$EDIT" | npx tsx -e "import {fingerprint} from './lib/validate'; let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(fingerprint(JSON.parse(s).draft)))")
R2=$(curl -sf -b "$JAR2" -X POST "${H[@]}" -d "{\"expectedFingerprint\":\"$FP2\",\"idempotencyKey\":\"key-confirm-2\"}" "$BASE/api/data/prescriptions/$RXID/confirm")
( echo "$R2" | grep -q '"revision":2' ) || fail "reconfirmed -> revision 2"; pass "reconfirmed -> revision 2"
REVS=$(curl -sf -b "$JAR" "$BASE/api/data/prescriptions/$RXID/revisions")
( curl -sf -b "$JAR2" "$BASE/api/data/snapshot" | node -e 'const s=JSON.parse(require("fs").readFileSync(0));const old=s.schedules.find(x=>x.id===process.argv[1]);const nw=s.schedules.find(x=>x.prescriptionId===process.argv[2]&&x.prescriptionRevision===2);const fut=s.doseEvents.filter(e=>e.scheduleId===process.argv[1]&&e.scheduledAt>new Date().toISOString());if(old?.status!=="superseded"||nw?.status!=="pending_acceptance"||fut.some(e=>e.status!=="superseded"))process.exit(1)' "$SCHED" "$RXID" ) || fail "revision 2: old schedule superseded, future events superseded, new proposal pending"; pass "revision 2: old schedule + future events superseded; new proposal pending"
( echo "$REVS" | node -e 'const r=JSON.parse(require("fs").readFileSync(0)).revisions;if(r.length!==2||r[0].status!=="superseded"||r[0].medicines[0].durationDays!==5||r[1].status!=="confirmed"||r[1].medicines[0].durationDays!==7)process.exit(1)' ) || fail "revision 1 snapshot preserved (5 days), revision 2 active (7 days)"; pass "revision 1 snapshot preserved (5 days), revision 2 active (7 days)"

# --- logout
curl -sf -b "$JAR" -c "$JAR" -X DELETE "${H[@]}" "$BASE/api/data/session" >/dev/null
expect 401 "signed out -> 401" -b "$JAR" "$BASE/api/data/snapshot"
if grep -qiE "Kavita|Cetirizine|Khansi" /tmp/parchi-http-check.log; then fail "patient text found in server log"; fi; pass "no patient text in server log"
stop
# remove the throwaway synthetic namespace
npx tsx --conditions=react-server -e "import {PostgresBackend,parchiPool} from './lib/data/backends/postgres'; new PostgresBackend(parchiPool(),'${PARCHI_DATA_ENV:-demo-http-check}').clear().then(()=>{console.log('  ok  test namespace deleted');process.exit(0)})"
echo "POSTGRES HTTP CHECK PASSED"
