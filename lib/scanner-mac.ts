/**
 * Stetho's macOS scanner (bash 3.2+, no sudo). Read-only.
 * Reads battery health and cycles, CPU, memory, disk, login items and the
 * cause of every shutdown in the last 14 days from the unified log, opens
 * Stetho with the scan in the URL hash, then keeps a Live link on 127.0.0.1
 * (random token) using nc, so the page can stream readings and re-scan.
 */
export const SCAN_SH = String.raw`#!/bin/bash
# ---------------------------------------------------------------
#  Stetho scanner for macOS - read-only, no sudo
#  https://github.com/Shanks-btc/Stetho
# ---------------------------------------------------------------
main() {
ORIGIN='__STETHO_ORIGIN__'
C=$(printf '\033[36m'); G=$(printf '\033[32m'); Y=$(printf '\033[33m'); R=$(printf '\033[31m'); D=$(printf '\033[2m'); W=$(printf '\033[1m'); N=$(printf '\033[0m')
TMP=$(mktemp -d /tmp/stetho.XXXXXX)

say() { printf "  %s%-28s%s%s%s%s\n" "$D" "$1" "$N" "$3" "$2" "$N"; }
clean() { printf '%s' "$1" | tr -d '"\\' | tr '\n\r\t' '   ' | sed 's/^ *//; s/ *$//'; }
num() { case "$1" in ''|*[!0-9.-]*) printf 'null';; *) printf '%s' "$1";; esac; }
tone() { if [ -z "$1" ]; then printf '%s' "$D"; elif [ "$1" -ge "$3" ] 2>/dev/null; then printf '%s' "$R"; elif [ "$1" -ge "$2" ] 2>/dev/null; then printf '%s' "$Y"; else printf '%s' "$G"; fi; }

cpu_load() { top -l 2 -n 0 -s 1 2>/dev/null | awk '/CPU usage/ { idle=$7 } END { gsub("%","",idle); if (idle=="") print ""; else printf "%d", 100-idle }'; }
mem_used() { memory_pressure 2>/dev/null | awk -F': ' '/System-wide memory free percentage/ { gsub("%","",$2); printf "%d", 100-$2 }'; }
disk_line() { { df -k /System/Volumes/Data 2>/dev/null || df -k /; } | tail -1; }
batt_pct() { pmset -g batt 2>/dev/null | grep -Eo '[0-9]+%' | head -1 | tr -d '%'; }
on_ac() { pmset -g batt 2>/dev/null | head -1 | grep -q "AC Power" && printf true || printf false; }
low_power() { if [ "$(pmset -g 2>/dev/null | awk '/lowpowermode/ { print $2; exit }')" = "1" ]; then printf 'Low Power Mode'; else printf 'Normal'; fi; }
login_items() { ls ~/Library/LaunchAgents /Library/LaunchAgents 2>/dev/null | grep '\.plist$' | sed 's/\.plist$//' | head -40; }
top_procs() {
  ps -axo rss=,comm= 2>/dev/null | awk '{ rss=$1; $1=""; sub(/^ /,""); n=$0; sub(/.*\//,"",n); sub(/ Helper.*/,"",n); sub(/ \(.*\)$/,"",n); a[n]+=rss } END { for (k in a) printf "%d\t%s\n", a[k]/1024, k }' | sort -rn | head -"$1"
}
procs_json() {
  top_procs "$1" | awk -F'\t' 'BEGIN { printf "[" } { gsub(/["\\]/,"",$2); printf "%s{\"name\":\"%s\",\"memMB\":%d}", (NR>1?",":""), $2, $1 } END { printf "]" }'
}

vitals_json() {
  local dl free size
  dl=$(disk_line); size=$(echo "$dl" | awk '{ print $2 }'); free=$(echo "$dl" | awk '{ print $4 }')
  printf '{"tempC":null,"cpuPct":%s,"memPct":%s,"diskFreePct":%s,"batteryPct":%s,"charging":%s,"powerPlan":"%s","startupCount":%s,"topProcs":%s}' \
    "$(num "$(cpu_load)")" "$(num "$(mem_used)")" "$(num "$( [ -n "$size" ] && echo $(( free * 100 / size )) )")" \
    "$(num "$(batt_pct)")" "$(on_ac)" "$(low_power)" "$(login_items | wc -l | tr -d ' ')" "$(procs_json 3)"
}

printf "\n  %s%s STETHO %s  %slistening to your Mac...%s\n\n" "$W" "$C" "$N" "$C" "$N"

# --- device -------------------------------------------------------------------
HW=$(system_profiler SPHardwareDataType 2>/dev/null)
MODEL=$(clean "$(echo "$HW" | awk -F': ' '/Model Name/ { print $2; exit }')")
MODEL_ID=$(clean "$(sysctl -n hw.model 2>/dev/null)")
CHIP=$(clean "$(echo "$HW" | awk -F': ' '/Chip:|Processor Name/ { print $2; exit }')")
RAM_GB=$(( $(sysctl -n hw.memsize 2>/dev/null || echo 0) / 1073741824 ))
CORES=$(sysctl -n hw.ncpu 2>/dev/null)
OSV=$(sw_vers -productVersion 2>/dev/null)
BOOT=$(sysctl -n kern.boottime 2>/dev/null | sed -E 's/^[^0-9]*sec = ([0-9]+).*/\1/')
UPH=$(awk -v n="$(date +%s)" -v b="$BOOT" 'BEGIN { if (b>0) printf "%.1f", (n-b)/3600 }')
say "Device" "$MODEL ($MODEL_ID)" "$W"

CPU=$(cpu_load); MEM=$(mem_used)
say "CPU load" "$CPU%" "$(tone "$CPU" 60 80)"
say "Memory in use" "$MEM%" "$(tone "$MEM" 80 90)"
say "Temperature" "hidden by macOS (needs sudo)" "$D"

# --- battery ------------------------------------------------------------------
BAT_JSON='{"present":false}'
IO=$(ioreg -rn AppleSmartBattery 2>/dev/null)
if [ -n "$IO" ]; then
  CYC=$(echo "$IO" | awk -F'= ' '/"CycleCount" =/ { print $2; exit }')
  DES=$(echo "$IO" | awk -F'= ' '/"DesignCapacity" =/ { print $2; exit }')
  RAW=$(echo "$IO" | awk -F'= ' '/"AppleRawMaxCapacity" =/ { print $2; exit }')
  [ -z "$RAW" ] && RAW=$(echo "$IO" | awk -F'= ' '/"MaxCapacity" =/ { if ($2 > 100) print $2; exit }')
  HEALTH=$(system_profiler SPPowerDataType 2>/dev/null | awk -F': ' '/Maximum Capacity/ { gsub("%","",$2); print $2; exit }')
  [ -z "$HEALTH" ] && [ -n "$RAW" ] && [ -n "$DES" ] && [ "$DES" -gt 0 ] && HEALTH=$(( RAW * 100 / DES ))
  PCT=$(batt_pct); AC=$(on_ac)
  BAT_JSON=$(printf '{"present":true,"percent":%s,"charging":%s,"designMWh":%s,"fullMWh":%s,"healthPct":%s,"cycles":%s}' \
    "$(num "$PCT")" "$AC" "$(num "$DES")" "$(num "$RAW")" "$(num "$HEALTH")" "$(num "$CYC")")
  [ -n "$HEALTH" ] && say "Battery health" "$HEALTH%  ($CYC cycles)" "$( [ "$HEALTH" -lt 65 ] && printf '%s' "$R" || { [ "$HEALTH" -lt 80 ] && printf '%s' "$Y" || printf '%s' "$G"; })"
fi

# --- disk -------------------------------------------------------------------
DL=$(disk_line); DSIZE=$(echo "$DL" | awk '{ print $2 }'); DFREE=$(echo "$DL" | awk '{ print $4 }')
DSIZE_GB=$(( ${"$"}{DSIZE:-0} / 1048576 )); DFREE_GB=$(( ${"$"}{DFREE:-0} / 1048576 )); DPCT=0
[ "${"$"}{DSIZE:-0}" -gt 0 ] && DPCT=$(( DFREE * 100 / DSIZE ))
say "Free space" "$DFREE_GB GB ($DPCT%)" "$( [ "$DPCT" -lt 8 ] && printf '%s' "$R" || { [ "$DPCT" -lt 15 ] && printf '%s' "$Y" || printf '%s' "$G"; })"

# --- login items / processes --------------------------------------------------
STARTUP_JSON=$(login_items | awk 'BEGIN { printf "[" } { gsub(/["\\]/,""); printf "%s{\"name\":\"%s\"}", (NR>1?",":""), $0 } END { printf "]" }')
STARTUP_N=$(login_items | wc -l | tr -d ' ')
say "Login & background items" "$STARTUP_N" "$( [ "$STARTUP_N" -ge 12 ] && printf '%s' "$Y" || printf '%s' "$G")"
PROCS_JSON=$(procs_json 8)

# --- shutdown history (unified log) -------------------------------------------
printf "  %sreading 14 days of shutdown causes (this takes a few seconds)...%s\n" "$D" "$N"
log show --style compact --last 14d --predicate 'eventMessage CONTAINS "Previous shutdown cause"' 2>/dev/null \
  | awk '/Previous shutdown cause/ { ts=$1 "T" substr($2,1,8); code=$NF; print ts " " code }' > "$TMP/causes.txt"
PANICS=$(find /Library/Logs/DiagnosticReports ~/Library/Logs/DiagnosticReports -name '*.panic' -mtime -14 2>/dev/null | wc -l | tr -d ' ')
EV=$(awk -v panics="$PANICS" '
  BEGIN { n=0; un=0; heat=0; crash=0 }
  function why(c) {
    if (c==-3||c==-14||c==-71||c==-74||c==-86||c==-95||c==-100) return "heat"
    if (c==0||c==-60||c==-75||c==-78||c==-79||c==-102||c==-103||c==-104) return "battery"
    if (c==3) return "forced"
    if (c==5||c==7) return "normal"
    return "crash"
  }
  function text(c, w) {
    if (w=="heat") return "Shut down because a temperature limit was exceeded (cause " c ")"
    if (w=="battery") return "Shut down because of a battery or power fault (cause " c ")"
    if (w=="forced") return "Forced shutdown with the power button, often after a freeze (cause 3)"
    return "Unexpected shutdown or crash (cause " c ")"
  }
  { w=why($2); if (w=="normal") next; un++; if (w=="heat") heat++; if (w=="crash") crash++
    if (n<6) { rec[n]=sprintf("{\"time\":\"%s\",\"id\":%d,\"source\":\"macOS shutdown log\",\"message\":\"%s\"}", $1, $2, text($2,w)); n++ } }
  END { printf "{\"unexpectedShutdowns14d\":%d,\"kernelPower41_14d\":%d,\"bugchecks14d\":%d,\"throttling14d\":%d,\"recent\":[", un, un, crash+panics, heat
        for (i=0;i<n;i++) printf "%s%s", (i?",":""), rec[i]; printf "]}" }' "$TMP/causes.txt")
UNEXP=$(echo "$EV" | sed -E 's/.*"unexpectedShutdowns14d":([0-9]+).*/\1/')
say "Unexpected shutdowns (14d)" "$UNEXP" "$(tone "$UNEXP" 1 3)"

# --- live link ------------------------------------------------------------------
PORT=""; TOKEN=$(LC_ALL=C tr -dc 'a-f0-9' < /dev/urandom | head -c 24)
if [ -z "$STETHO_NO_LIVE" ] && command -v nc >/dev/null 2>&1; then
  for p in 47823 47824 47825 47826; do nc -z 127.0.0.1 $p >/dev/null 2>&1 || { PORT=$p; break; }; done
fi
LIVE_JSON=""; [ -n "$PORT" ] && LIVE_JSON=$(printf ',"live":{"port":%s,"token":"%s"}' "$PORT" "$TOKEN")

build_scan() {
  printf '{"v":1,"ts":"%s","device":{"platform":"mac","manufacturer":"Apple","model":"%s","cpu":"%s","cores":%s,"ramGB":%s,"os":"macOS %s","uptimeHours":%s},"cpu":{"loadPct":%s},"memory":{"totalGB":%s,"usedPct":%s},"thermal":{"maxC":null,"zonesC":[],"source":"macOS hides temperature without sudo"},"battery":%s,"disks":[{"drive":"Macintosh HD","sizeGB":%s,"freeGB":%s,"freePct":%s}],"topProcs":%s,"startup":%s,"events":%s,"power":{"plan":"%s"}%s}' \
    "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$MODEL" "$CHIP" "$(num "$CORES")" "$RAM_GB" "$OSV" "$(num "$UPH")" \
    "$(num "$1")" "$RAM_GB" "$(num "$2")" "$BAT_JSON" "$DSIZE_GB" "$DFREE_GB" "$DPCT" "$3" "$STARTUP_JSON" "$EV" "$(low_power)" "$LIVE_JSON"
}

SCAN=$(build_scan "$CPU" "$MEM" "$PROCS_JSON")
PAYLOAD=$(printf '%s' "$SCAN" | gzip -c | base64 | tr -d '\n=' | tr '+/' '-_')
printf "\n  %sScan done. Opening Stetho in your browser...%s\n" "$G" "$N"
open "$ORIGIN/#scan=$PAYLOAD"

[ -z "$PORT" ] && { rm -rf "$TMP"; return; }

printf "\n  %s LIVE %s  %sstreaming readings to Stetho (127.0.0.1:%s). Keep this window open while you fix.%s\n" "$W$G" "$N" "$G" "$PORT" "$N"
printf "  %sIf your browser asks to access devices on your local network, choose Allow. Ctrl+C to stop.%s\n\n" "$D" "$N"

vitals_json > "$TMP/vitals.json"
( while true; do vitals_json > "$TMP/v.tmp" && mv "$TMP/v.tmp" "$TMP/vitals.json"; sleep 2; done ) &
SAMPLER=$!
trap 'kill $SAMPLER 2>/dev/null; rm -rf "$TMP"; printf "\n  Live link closed.\n"; exit 0' INT TERM EXIT

respond() {
  local len; len=$(printf '%s' "$2" | wc -c | tr -d ' ')
  printf 'HTTP/1.1 %s\r\nContent-Type: application/json\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Private-Network: true\r\nAccess-Control-Allow-Methods: GET, OPTIONS\r\nAccess-Control-Allow-Headers: *\r\nCache-Control: no-store\r\nContent-Length: %s\r\nConnection: close\r\n\r\n%s' "$1" "$len" "$2"
}
serve_one() {
  local line method target h
  IFS= read -r line || return
  line=$(printf '%s' "$line" | tr -d '\r'); method=${"$"}{line%% *}; target=${"$"}{line#* }; target=${"$"}{target%% *}
  while IFS= read -r h; do h=$(printf '%s' "$h" | tr -d '\r'); [ -z "$h" ] && break; done
  if [ "$method" = "OPTIONS" ]; then respond "204 No Content" ""
  elif ! printf '%s' "$target" | grep -Eq "[?&]t=$TOKEN(&|$)"; then respond "403 Forbidden" '{"error":"bad token"}'
  else
    case "$target" in
      /vitals*) respond "200 OK" "$(cat "$TMP/vitals.json")" ;;
      /scan*) printf "  %sRe-scan requested by Stetho...%s\n" "$C" "$N" >&2
              respond "200 OK" "$(build_scan "$(cpu_load)" "$(mem_used)" "$(procs_json 8)")" ;;
      *) respond "404 Not Found" "{}" ;;
    esac
  fi
}

mkfifo "$TMP/fifo"
END=$(( $(date +%s) + 2700 ))
while [ "$(date +%s)" -lt "$END" ]; do
  nc -l 127.0.0.1 "$PORT" < "$TMP/fifo" | serve_one > "$TMP/fifo"
done
}
main "$@"
`;
