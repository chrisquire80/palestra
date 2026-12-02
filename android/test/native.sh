. /workspace/android-toolchain/env.sh
A="timeout 90 adb shell"
P=app.palestra.coach
bc() { $A am broadcast -n $P/.DebugReceiver "$@" | tail -1; }
shownotif() { $A "dumpsys notification --noredact" | awk -v p="pkg=$P" '/NotificationRecord/ {blk=""; keep=0} {blk=blk"\n"$0} /pkg=/ && index($0,p)>0 {keep=1} END{}' ; }
dumpn() { $A "dumpsys notification --noredact" > /tmp/dn.txt; python3 - <<'PY'
import re
t=open('/tmp/dn.txt',errors='ignore').read()
blocks=re.split(r'\n  NotificationRecord',t)
mine=[b for b in blocks if 'pkg=app.palestra.coach' in b]
print('NOTIF_COUNT',len(mine))
for b in mine:
    for l in b.split('\n'):
        if re.search(r'channel=|flags=|vis=|when=|importance=|android\.(title|text|showChronometer|chronometerCountDown|showWhen)|actions=|\[\d\] (Action|"?[−+Ff])|title=|vibrat|sound=|ONGOING|FOREGROUND|NO_CLEAR|usesChronometer|chronometer',l):
            print('  ',l.strip()[:200])
    print('  ----')
PY
}
alarm() { $A "dumpsys alarm" | grep -E "app.palestra.coach" | head -4 | cut -c1-220; }
focus() { $A "dumpsys audio" | awk '/Audio Focus stack/{f=1} f&&/./{print} /Notify on duck/{f=0}' | grep -E "app.palestra|pack:|source|-- (pack|client)|stack" | head -6 | cut -c1-200; }
echo "== install"; timeout 120 adb install -r -g /workspace/palestra-pages/android/app/build/outputs/apk/debug/app-debug.apk | tail -1
$A pm grant $P android.permission.POST_NOTIFICATIONS
$A am force-stop $P
$A cmd notification set_dnd off >/dev/null 2>&1
echo "== T1 start 25s"; bc -a START --ei sec 25 --es label "Panca piana · serie 2"; sleep 6; dumpn; echo "alarm:"; alarm
echo "== T2 focus before end (should be empty of palestra)"; focus
END=$(date +%s)
echo "== T3 wait for alarm + sound"; for i in $(seq 1 30); do sleep 1.5; f=$(focus | grep -c palestra); echo "t+$((i*3/2))s focus_palestra=$f"; done 2>&1 | tail -30
echo "== T4 after end"; dumpn; echo "alarm:"; alarm; echo "focus:"; focus
echo "== T5 STOP"; bc -a STOP; sleep 3; dumpn; alarm
echo "DONE"
