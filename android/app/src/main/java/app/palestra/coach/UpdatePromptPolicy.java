package app.palestra.coach;

import java.util.concurrent.TimeUnit;

/** Pure decision policy. Notification and native prompt share the same suppression. */
final class UpdatePromptPolicy {
    private static final long FRESH_MS=TimeUnit.HOURS.toMillis(6);
    private static final long SNOOZE_MS=TimeUnit.HOURS.toMillis(24);
    private UpdatePromptPolicy(){}
    static boolean fresh(long success,long now){
        return success>0&&now>=success&&now-success<FRESH_MS;
    }
    static boolean suppressed(String version,String skipped,String snoozed,long snoozedAt,long now){
        return version.equals(skipped)||(version.equals(snoozed)&&snoozedAt>0
                &&now>=snoozedAt&&now-snoozedAt<SNOOZE_MS);
    }
    static boolean offer(boolean enabled,boolean manual,String version,String skipped,String snoozed,
                         long snoozedAt,long success,long now,boolean foregroundSafe,boolean alreadyShown){
        return UpdateCatalog.validVersion(version)&&fresh(success,now)&&foregroundSafe
                &&(manual||enabled&&!alreadyShown&&!suppressed(version,skipped,snoozed,snoozedAt,now));
    }
    /** The unchanged PWA has no authoritative idle/empty-queue signal. Automatic
     * discovery therefore remains notification-only, never an unsolicited modal.
     * Only a tap on a known native entry or a previously accepted restored modal is valid. */
    static boolean explicitEntry(boolean manual,boolean notificationTap,boolean restoredExplicit){
        return manual||notificationTap||restoredExplicit;
    }
}
