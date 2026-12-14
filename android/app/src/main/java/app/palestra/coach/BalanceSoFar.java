package app.palestra.coach;

/**
 * Quota del bilancio «fino a quest'ora». Stesse regole di balanceSoFar in assets/calorie-balance.js:
 * i pasti con orario e kcal contano se l'ora è già passata; altrimenti il piano è proporzionale
 * ai minuti del giorno. Lo sgarro o il pasto saltato si somma per intero. Il riposo è la quota
 * del metabolismo sulle 24 ore; gli allenamenti e il watch già registrati (activity) si sommano interi.
 * L'orario è quello di Europe/Rome, calcolato da chi chiama.
 */
public final class BalanceSoFar {
    private BalanceSoFar() {}

    public static final class Result {
        public final boolean hasBalance;
        public final int intake;
        public final int burned;
        public final int balance;
        public final String tone;
        public final String label;

        Result(boolean hasBalance, int intake, int burned, int balance, String tone, String label) {
            this.hasBalance = hasBalance;
            this.intake = intake;
            this.burned = burned;
            this.balance = balance;
            this.tone = tone;
            this.label = label;
        }
    }

    public static Result compute(boolean hasPlan, int plan, int delta, int resting, int activity,
                                 int[] mealMin, int[] mealKcal, int minuteOfDay, String goalMode, int goalTarget) {
        int minute = clamp(minuteOfDay, 0, 1439);
        boolean scheduled = mealMin != null && mealKcal != null && mealMin.length > 0 && mealMin.length == mealKcal.length;
        if (!hasPlan && !scheduled) {
            return new Result(false, 0, burned(resting, activity, minute), 0, "none", "");
        }
        int base;
        if (scheduled) {
            base = 0;
            for (int i = 0; i < mealMin.length; i++) {
                if (mealMin[i] <= minute) base += mealKcal[i];
            }
        } else {
            base = (int) Math.round(plan * (minute / 1440.0));
        }
        int intake = Math.max(0, base + delta);
        int burn = burned(resting, activity, minute);
        int balance = intake - burn;
        String tone = tone(balance, goalMode, goalTarget);
        return new Result(true, intake, burn, balance, tone, label(balance, minute));
    }

    static int burned(int resting, int activity, int minute) {
        int rest = (int) Math.round(Math.max(0, resting) * (minute / 1440.0));
        int act = Math.max(0, activity);
        return rest + act;
    }

    /** Come goalTone in calorie-balance.js. */
    public static String tone(int balance, String goalMode, int goalTarget) {
        String mode = "cut";
        if ("bulk".equals(goalMode) || "keep".equals(goalMode)) mode = goalMode;
        int target = goalTarget;
        if ("bulk".equals(mode) && goalMode == null) target = 300;
        if ("bulk".equals(mode)) return balance > 0 ? "good" : (balance < 0 ? "bad" : "none");
        if ("keep".equals(mode)) return Math.abs(balance - target) <= 150 ? "good" : "bad";
        return balance < 0 ? "good" : (balance > 0 ? "bad" : "none");
    }

    public static String label(int balance, int minuteOfDay) {
        int minute = clamp(minuteOfDay, 0, 1439);
        int h = minute / 60;
        int m = minute % 60;
        String num = itInt(Math.abs(balance));
        String signed = balance > 0 ? "+" + num : (balance < 0 ? "-" + num : num);
        return "Bilancio oggi " + signed + " kcal · " + pad(h) + ":" + pad(m);
    }

    private static int clamp(int n, int lo, int hi) {
        if (n < lo) return lo;
        if (n > hi) return hi;
        return n;
    }

    private static String pad(int n) {
        return n < 10 ? "0" + n : Integer.toString(n);
    }

    static String itInt(int n) {
        String s = Integer.toString(Math.abs(n));
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            if (i > 0 && (s.length() - i) % 3 == 0) b.append('.');
            b.append(s.charAt(i));
        }
        return (n < 0 ? "-" : "") + b;
    }
}
