. /workspace/android-toolchain/env.sh
A="timeout 90 adb shell"; P=app.palestra.coach
bc() { $A am broadcast -n $P/.DebugReceiver "$@" | tail -1; }
mine() { $A "dumpsys notification --noredact" | grep -E "pkg=$P .*id=710[12]" | sed -E 's/.*(id=710[12]).*(importance=[0-9]).*channel=([a-z_0-9]+).*/\1 \2 \3/'; }
echo "== U1 kill process then alarm must still fire"
$A am force-stop $P; bc -a START --ei sec 25 --es label "Squat · serie 1"; sleep 3
$A am kill $P; sleep 2; echo "pid after kill: [$($A pidof $P | tr -d '\r')]"
echo "alarm queued:"; $A "dumpsys alarm" | grep -c "tag=\*walarm\*:app.palestra.coach.REST_ALARM"
echo "notif before end:"; mine
sleep 14
for i in 1 2 3 4 5 6 7 8; do $A "dumpsys audio" | grep -A8 "Audio Focus stack" | grep -E "pack|app.palestra|gain|flags|usage" | head -4 | sed 's/^/  FOCUS /' | cut -c1-200; echo "  -- poll $i pid=[$($A pidof $P | tr -d '\r')]"; done
echo "notif after end:"; mine
echo "focus after:"; $A "dumpsys audio" | grep -A6 "Audio Focus stack" | head -4 | cut -c1-120
echo "== U2 STOP clears"
bc -a START --ei sec 60 --es label "X"; sleep 3; echo "before:"; mine; bc -a STOP; sleep 3; echo "after (expect empty):"; mine; echo "alarm count:"; $A "dumpsys alarm" | grep -c "REST_ALARM"
echo DONE
