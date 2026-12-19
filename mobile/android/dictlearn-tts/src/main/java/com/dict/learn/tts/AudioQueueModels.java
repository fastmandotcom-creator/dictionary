package com.dict.learn.tts;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;

/**
 * Pure domain models and cognitive cadence builder for passive audio learning.
 * Has zero Android framework dependencies so unit tests execute fast on JVM.
 */
public final class AudioQueueModels {

    public static final String PRESET_DEEP = "deep";
    public static final String PRESET_QUICK = "quick";
    public static final String PRESET_TARGET_ONLY = "target_only";

    public static final String ORDER_BASE_FIRST = "base_first";
    public static final String ORDER_TARGET_FIRST = "target_first";
    public static final int DEFAULT_TARGET_REPEAT = 2;
    public static final int DEFAULT_PRIMARY_REPEAT = 1;
    public static final int MAX_TARGET_REPEAT = 5;
    public static final int MAX_PRIMARY_REPEAT = 2;

    public static final String REPEAT_NONE = "none";
    public static final String REPEAT_ONE = "one";
    public static final String REPEAT_ALL = "all";

    public static final int MAX_DRILLS_PER_TRACK = 2;

    /**
     * Repeat passes of the target-language word/example are spoken slower than
     * the first pass so the learner can absorb pronunciation. 0.75x keeps it
     * natural: 1st read at the configured speed, 2nd+ reads at 75% of it.
     */
    public static final float SLOW_REPEAT_FACTOR = 0.75f;
    public static final float SLOWER_REPEAT_FACTOR = 0.55f;
    public static float slowRepeatSpeed(float speed) {
        return clampSpeed(speed * SLOW_REPEAT_FACTOR);
    }
    public static float slowerRepeatSpeed(float speed) {
        return clampSpeed(speed * SLOWER_REPEAT_FACTOR);
    }
    /** 1st read normal, middle reads slow, last read slower (two reads: normal then slow). */
    public static float readSpeed(int index, int count, float speed) {
        if (index <= 0) return 0f; // 0 = inherit the track-level speed
        if (index == count - 1) return count == 2 ? slowRepeatSpeed(speed) : slowerRepeatSpeed(speed);
        return slowRepeatSpeed(speed);
    }

    /**
     * Voice per read. The first and the last read use the canonical locale,
     * so the learner always starts and ends on the standard pronunciation;
     * the middle reads keep the item's world accent. With a single read it is
     * both first and last, so it uses the canonical voice too.
     */
    public static String passLang(int pass, int count, String targetLang, String standardLang) {
        String std = safeTrim(standardLang);
        if (std.isEmpty()) return targetLang;
        return (pass == 0 || pass == count - 1) ? std : targetLang;
    }

    private AudioQueueModels() {}

    public static final class AudioDrill {
        public final String target;
        public final String base;

        public AudioDrill(String target, String base) {
            this.target = safeTrim(target);
            this.base = safeTrim(base);
        }
    }

    public static final class AudioTrackItem {
        public final String conceptId;
        public final String word;
        public final String meaning;
        public final String romaji;
        public final String ipa;
        public final String exTarget;
        public final String exBase;
        public final String targetLang;
        public final String baseLang;
        /** Canonical locale for the first and last shadow read; empty = use targetLang. */
        public final String standardLang;
        public final List<AudioDrill> drills;

        public AudioTrackItem(
            String conceptId,
            String word,
            String meaning,
            String romaji,
            String ipa,
            String exTarget,
            String exBase,
            String targetLang,
            String baseLang,
            List<AudioDrill> drills
        ) {
            this(conceptId, word, meaning, romaji, ipa, exTarget, exBase, targetLang, baseLang, "", drills);
        }

        public AudioTrackItem(
            String conceptId,
            String word,
            String meaning,
            String romaji,
            String ipa,
            String exTarget,
            String exBase,
            String targetLang,
            String baseLang,
            String standardLang,
            List<AudioDrill> drills
        ) {
            this.conceptId = safeTrim(conceptId);
            this.word = safeTrim(word);
            this.meaning = safeTrim(meaning);
            this.romaji = safeTrim(romaji);
            this.ipa = safeTrim(ipa);
            this.exTarget = safeTrim(exTarget);
            this.exBase = safeTrim(exBase);
            String tl = safeTrim(targetLang);
            String bl = safeTrim(baseLang);
            this.targetLang = tl.isEmpty() ? "en" : tl;
            this.baseLang = bl.isEmpty() ? "vi" : bl;
            this.standardLang = safeTrim(standardLang);
            this.drills = drills == null ? Collections.emptyList() : Collections.unmodifiableList(new ArrayList<>(drills));
        }
    }

    public static final class UtteranceStep {
        public final String role;
        public final String text;
        public final String lang;
        public final long pauseAfterMs;
        public final String pairTarget;
        public final String pairBase;
        /** Per-step playback speed multiplier; 0 means use the track-level config speed. */
        public final float speed;

        public UtteranceStep(String role, String text, String lang, long pauseAfterMs) {
            this(role, text, lang, pauseAfterMs, "", "", 0f);
        }

        public UtteranceStep(
            String role,
            String text,
            String lang,
            long pauseAfterMs,
            String pairTarget,
            String pairBase
        ) {
            this(role, text, lang, pauseAfterMs, pairTarget, pairBase, 0f);
        }

        public UtteranceStep(
            String role,
            String text,
            String lang,
            long pauseAfterMs,
            String pairTarget,
            String pairBase,
            float speed
        ) {
            this.role = role;
            this.text = text;
            this.lang = lang;
            this.pauseAfterMs = Math.max(0L, Math.min(10_000L, pauseAfterMs));
            this.pairTarget = safeTrim(pairTarget);
            this.pairBase = safeTrim(pairBase);
            this.speed = speed;
        }
    }

    public static final class AudioConfig {
        public final String preset;
        public final String order;
        public final int targetRepeat;
        public final float speed;
        public final String repeatMode;
        public final boolean includeDrills;
        public final boolean preferOffline;
        /** How many times the primary meaning is read per pair (0-2). */
        public final int primaryRepeat;
        /** Ordered reads; empty = derive from order/targetRepeat/primaryRepeat. */
        public final String readingPlan;

        public AudioConfig(
            String preset,
            float speed,
            String repeatMode,
            boolean includeDrills,
            boolean preferOffline
        ) {
            this(preset, ORDER_BASE_FIRST, DEFAULT_TARGET_REPEAT, speed, repeatMode, includeDrills, preferOffline);
        }

        public AudioConfig(
            String preset,
            String order,
            int targetRepeat,
            float speed,
            String repeatMode,
            boolean includeDrills,
            boolean preferOffline
        ) {
            this(preset, order, targetRepeat, speed, repeatMode, includeDrills, preferOffline, DEFAULT_PRIMARY_REPEAT);
        }

        public AudioConfig(
            String preset,
            String order,
            int targetRepeat,
            float speed,
            String repeatMode,
            boolean includeDrills,
            boolean preferOffline,
            int primaryRepeat
        ) {
            this(preset, order, targetRepeat, speed, repeatMode, includeDrills, preferOffline, primaryRepeat, "");
        }

        public AudioConfig(
            String preset,
            String order,
            int targetRepeat,
            float speed,
            String repeatMode,
            boolean includeDrills,
            boolean preferOffline,
            int primaryRepeat,
            String readingPlan
        ) {
            this.preset = normalizePreset(preset);
            this.order = normalizeOrder(order);
            this.targetRepeat = clampTargetRepeat(targetRepeat);
            this.speed = clampSpeed(speed);
            this.repeatMode = normalizeRepeatMode(repeatMode);
            this.includeDrills = includeDrills;
            this.preferOffline = preferOffline;
            this.primaryRepeat = clampPrimaryRepeat(primaryRepeat);
            this.readingPlan = readingPlan == null ? "" : readingPlan.trim();
        }

        public static AudioConfig defaults() {
            return new AudioConfig(
                PRESET_DEEP, ORDER_BASE_FIRST, DEFAULT_TARGET_REPEAT, 1.0f, REPEAT_NONE, false, false
            );
        }
    }

    public static String normalizePreset(String raw) {
        String p = safeTrim(raw).toLowerCase(Locale.US);
        if (PRESET_QUICK.equals(p)) return PRESET_QUICK;
        if (PRESET_TARGET_ONLY.equals(p)) return PRESET_TARGET_ONLY;
        return PRESET_DEEP;
    }

    public static String normalizeOrder(String raw) {
        String o = safeTrim(raw).toLowerCase(Locale.US);
        if (ORDER_TARGET_FIRST.equals(o)) return ORDER_TARGET_FIRST;
        return ORDER_BASE_FIRST;
    }

    public static int clampTargetRepeat(int raw) {
        if (raw < 1) return 1;
        if (raw > MAX_TARGET_REPEAT) return MAX_TARGET_REPEAT;
        return raw;
    }

    public static int clampPrimaryRepeat(int raw) {
        if (raw < 0) return 0;
        if (raw > MAX_PRIMARY_REPEAT) return MAX_PRIMARY_REPEAT;
        return raw;
    }

    public static final int MAX_PLAN_STEPS = 8;

    /** One read in a reading plan: the learned word or its meaning, at a speed factor. */
    public static final class ReadingStep {
        public final boolean target;
        public final float speed;

        public ReadingStep(boolean target, float speed) {
            this.target = target;
            this.speed = clampSpeed(speed);
        }
    }

    /** An ordered reading plan plus the pauses between reads and between items. */
    public static final class ReadingPlan {
        public final List<ReadingStep> steps;
        public final long readGapMs;
        public final long itemGapMs;

        public ReadingPlan(List<ReadingStep> steps, long readGapMs, long itemGapMs) {
            this.steps = steps == null ? new ArrayList<ReadingStep>() : steps;
            this.readGapMs = Math.max(0L, Math.min(5000L, readGapMs));
            this.itemGapMs = Math.max(0L, Math.min(8000L, itemGapMs));
        }

        public boolean isEmpty() { return steps.isEmpty(); }
    }

    /**
     * Parse "T:1,T:0.75,B:1;800;1400": ordered reads (T = learned word,
     * B = meaning), the pause between reads and the pause between items.
     * Invalid steps are skipped and values clamped, so a bad string can never
     * break playback.
     */
    public static ReadingPlan parseReadingPlan(String raw) {
        List<ReadingStep> steps = new ArrayList<>();
        long readGap = 800L, itemGap = 1400L;
        String s = safeTrim(raw);
        if (s.isEmpty()) return new ReadingPlan(steps, readGap, itemGap);
        String[] parts = s.split(";", -1);
        String[] toks = parts[0].split(",", -1);
        for (String tok : toks) {
            if (steps.size() >= MAX_PLAN_STEPS) break;
            String[] kv = tok.split(":", -1);
            if (kv.length != 2) continue;
            String side = safeTrim(kv[0]).toUpperCase(Locale.US);
            if (!"T".equals(side) && !"B".equals(side)) continue;
            float sp;
            try {
                sp = Float.parseFloat(safeTrim(kv[1]));
            } catch (Throwable e) {
                continue;
            }
            if (Float.isNaN(sp) || Float.isInfinite(sp)) continue;
            steps.add(new ReadingStep("T".equals(side), sp));
        }
        if (parts.length > 1) readGap = parseLongOr(parts[1], readGap);
        if (parts.length > 2) itemGap = parseLongOr(parts[2], itemGap);
        return new ReadingPlan(steps, readGap, itemGap);
    }

    private static long parseLongOr(String raw, long dflt) {
        try {
            return Long.parseLong(safeTrim(raw));
        } catch (Throwable e) {
            return dflt;
        }
    }

    public static String normalizeRepeatMode(String raw) {
        String r = safeTrim(raw).toLowerCase(Locale.US);
        if (REPEAT_ONE.equals(r)) return REPEAT_ONE;
        if (REPEAT_ALL.equals(r)) return REPEAT_ALL;
        return REPEAT_NONE;
    }

    public static float clampSpeed(float raw) {
        if (Float.isNaN(raw) || Float.isInfinite(raw) || raw <= 0f) return 1.0f;
        return Math.max(0.50f, Math.min(1.50f, raw));
    }

    /** Sleep timer deadline: 0 means "no timer", otherwise now + minutes. */
    public static long sleepDeadlineMs(int minutes, long nowMs) {
        return minutes > 0 ? nowMs + minutes * 60_000L : 0L;
    }

    /** A deadline in the past (or exactly reached) ends playback. */
    public static boolean sleepExpired(long deadlineMs, long nowMs) {
        return deadlineMs > 0L && nowMs >= deadlineMs;
    }

    /** An empty or null track list means there is nothing to play. */
    public static boolean nothingToPlay(java.util.List<AudioTrackItem> tracks) {
        return tracks == null || tracks.isEmpty();
    }

    public static long scalePause(long baseMs, float speed) {
        float divisor = Math.max(0.85f, Math.min(1.25f, clampSpeed(speed)));
        long scaled = Math.round(baseMs / divisor);
        return Math.max(300L, Math.min(2500L, scaled));
    }

    /**
     * Build ordered playback steps for one vocabulary item according to preset,
     * language order (`base_first` default vs `target_first`), target repeat
     * count and primary-meaning repeat count. Each pair reads one group fully,
     * then the other, so the same settings mean the same thing on every
     * platform and the UI can preview the exact sequence.
     */
    public static List<UtteranceStep> buildSteps(AudioTrackItem item, AudioConfig config) {
        List<UtteranceStep> out = new ArrayList<>();
        if (item == null || item.word.isEmpty()) return out;

        AudioConfig cfg = config == null ? AudioConfig.defaults() : config;
        String preset = cfg.preset;
        String order = PRESET_TARGET_ONLY.equals(preset) ? ORDER_TARGET_FIRST : cfg.order;
        int repeatCount = cfg.targetRepeat;
        int primaryCount = cfg.primaryRepeat;
        float speed = cfg.speed;
        boolean includePrimary = !PRESET_TARGET_ONLY.equals(preset);
        ReadingPlan plan = parseReadingPlan(cfg.readingPlan);
        boolean planHasTarget = false;
        for (ReadingStep st : plan.steps) if (st.target) planHasTarget = true;

        // 1) Core word <-> primary meaning
        appendPairSteps(
            out,
            includePrimary ? item.meaning : "",
            "meaning",
            item.baseLang,
            item.word,
            "word",
            "repeat",
            item.targetLang,
            order,
            repeatCount,
            primaryCount,
            plan,
            item.exTarget.isEmpty() ? plan.itemGapMs : 0L,
            speed,
            true,
            item.exTarget,
            item.exBase,
            item.standardLang
        );

        if (PRESET_QUICK.equals(preset)) {
            return out;
        }

        // 2) Aligned bilingual example: one pass each, so it stays an example
        // and does not double the length of every track. A meaning-only plan
        // skips it: the example is target-language practice, not a meaning.
        if (!item.exTarget.isEmpty() && (plan.isEmpty() || planHasTarget)) {
            appendPairSteps(
                out,
                includePrimary ? item.exBase : "",
                "ex_base",
                item.baseLang,
                item.exTarget,
                "ex_target",
                "ex_target",
                item.targetLang,
                order,
                1,
                1,
                plan,
                plan.itemGapMs,
                speed,
                false,
                item.exTarget,
                item.exBase,
                item.standardLang
            );
        }

        // 3) Optional situational drills
        if (cfg.includeDrills) {
            int added = 0;
            for (AudioDrill d : item.drills) {
                if (added >= MAX_DRILLS_PER_TRACK) break;
                if (!d.target.isEmpty() && !d.target.equalsIgnoreCase(item.exTarget)) {
                    appendPairSteps(
                        out,
                        includePrimary ? d.base : "",
                        "drill_base",
                        item.baseLang,
                        d.target,
                        "drill_target",
                        "drill_target",
                        item.targetLang,
                        order,
                        repeatCount,
                        primaryCount,
                        plan,
                        0L,
                        speed,
                        false,
                        "💼 " + d.target,
                        d.base,
                        item.standardLang
                    );
                    added++;
                }
            }
        }
        return out;
    }

    private static void appendPairSteps(
        List<UtteranceStep> out,
        String primaryText,
        String primaryRole,
        String primaryLang,
        String targetText,
        String targetFirstRole,
        String targetRepeatRole,
        String targetLang,
        String order,
        int repeatCount,
        int primaryCount,
        ReadingPlan plan,
        long endPauseMs,
        float speed,
        boolean isWordBlock,
        String pairTarget,
        String pairBase,
        String standardLang
    ) {
        if (targetText.isEmpty()) return;
        boolean hasPrimary = !primaryText.isEmpty() && !primaryText.equalsIgnoreCase(targetText);
        int repeats = Math.max(1, repeatCount);
        int primaries = hasPrimary ? clampPrimaryRepeat(primaryCount) : 0;

        // An explicit plan wins: it is exactly what the settings preview shows.
        if (plan != null && !plan.isEmpty()) {
            int targets = 0;
            for (ReadingStep st : plan.steps) if (st.target) targets++;
            int seen = 0;
            for (int i = 0; i < plan.steps.size(); i++) {
                ReadingStep st = plan.steps.get(i);
                long pause = i == plan.steps.size() - 1
                    ? (endPauseMs > 0 ? endPauseMs : plan.readGapMs)
                    : plan.readGapMs;
                if (st.target) {
                    String role = seen == 0 ? targetFirstRole : targetRepeatRole;
                    float stepSpeed = st.speed == 1f ? 0f : clampSpeed(speed * st.speed);
                    out.add(new UtteranceStep(role, targetText,
                        passLang(seen, targets, targetLang, standardLang), pause, pairTarget, pairBase, stepSpeed));
                    seen++;
                } else if (hasPrimary) {
                    out.add(new UtteranceStep(primaryRole, primaryText, primaryLang, pause, pairTarget, pairBase));
                }
            }
            return;
        }

        long repeatGap = scalePause(isWordBlock ? 750L : 700L, speed);
        long blockEnd = endPauseMs > 0 ? endPauseMs : scalePause(isWordBlock ? 1250L : 1100L, speed);
        long afterPrimaryCue = scalePause(isWordBlock ? 650L : 550L, speed);
        long recallGap = scalePause(isWordBlock ? 1050L : 600L, speed);
        boolean primaryFirst = ORDER_BASE_FIRST.equals(order);

        // Primary group, when it comes first: each read but the last leads into
        // the target recall.
        if (primaries > 0 && primaryFirst) {
            for (int j = 0; j < primaries; j++) {
                long pause = j == primaries - 1 ? recallGap : afterPrimaryCue;
                out.add(new UtteranceStep(primaryRole, primaryText, primaryLang, pause, pairTarget, pairBase));
            }
        }

        // Target group: first read at the configured speed, later reads slower;
        // first and last read in the canonical voice.
        for (int i = 0; i < repeats; i++) {
            String role = i == 0 ? targetFirstRole : targetRepeatRole;
            long pause;
            if (i < repeats - 1) pause = repeatGap;
            else pause = (primaries > 0 && !primaryFirst) ? recallGap : blockEnd;
            out.add(new UtteranceStep(role, targetText,
                passLang(i, repeats, targetLang, standardLang),
                pause, pairTarget, pairBase, readSpeed(i, repeats, speed)));
        }

        // Primary group, when it comes after the target reads: it closes the pair.
        if (primaries > 0 && !primaryFirst) {
            for (int j = 0; j < primaries; j++) {
                long pause = j == primaries - 1 ? blockEnd : afterPrimaryCue;
                out.add(new UtteranceStep(primaryRole, primaryText, primaryLang, pause, pairTarget, pairBase));
            }
        }
    }

    private static String safeTrim(String s) {
        return s == null ? "" : s.trim();
    }
}
