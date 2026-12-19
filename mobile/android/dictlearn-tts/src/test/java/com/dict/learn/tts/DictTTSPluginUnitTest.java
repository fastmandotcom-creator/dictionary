package com.dict.learn.tts;

import com.dict.learn.tts.AudioQueueModels.AudioConfig;
import com.dict.learn.tts.AudioQueueModels.AudioDrill;
import com.dict.learn.tts.AudioQueueModels.AudioTrackItem;
import com.dict.learn.tts.AudioQueueModels.UtteranceStep;

import org.junit.Test;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertTrue;

public class DictTTSPluginUnitTest {

    private static void writeLe32(ByteArrayOutputStream out, int v) {
        out.write(v & 0xFF);
        out.write((v >> 8) & 0xFF);
        out.write((v >> 16) & 0xFF);
        out.write((v >> 24) & 0xFF);
    }

    private static void writeLe16(ByteArrayOutputStream out, int v) {
        out.write(v & 0xFF);
        out.write((v >> 8) & 0xFF);
    }

    @Test
    public void focusPolicy_transientLossKeepsProgress() {
        // A call or notification: pause but remember to resume.
        assertEquals(FocusPolicy.PAUSE_RESUMABLE,
            FocusPolicy.focusAction(android.media.AudioManager.AUDIOFOCUS_LOSS_TRANSIENT, true, false));
        assertEquals(FocusPolicy.PAUSE_RESUMABLE,
            FocusPolicy.focusAction(android.media.AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK, true, false));
        // Gain after a transient loss resumes exactly once.
        assertEquals(FocusPolicy.RESUME,
            FocusPolicy.focusAction(android.media.AudioManager.AUDIOFOCUS_GAIN, false, true));
        assertEquals(FocusPolicy.IGNORE,
            FocusPolicy.focusAction(android.media.AudioManager.AUDIOFOCUS_GAIN, true, true));
        assertEquals(FocusPolicy.IGNORE,
            FocusPolicy.focusAction(android.media.AudioManager.AUDIOFOCUS_GAIN, false, false));
        // Permanent loss drops the resume intent; a transient loss while paused
        // does not invent one.
        assertEquals(FocusPolicy.PAUSE,
            FocusPolicy.focusAction(android.media.AudioManager.AUDIOFOCUS_LOSS, true, true));
        assertEquals(FocusPolicy.PAUSE,
            FocusPolicy.focusAction(android.media.AudioManager.AUDIOFOCUS_LOSS_TRANSIENT, false, false));
    }

    @Test
    public void focusPolicy_noisyDisconnectDropsResume() {
        // A call (transient loss) keeps the intent: playback resumes on gain.
        assertTrue(FocusPolicy.afterPause(true, true));
        // Unplugging headphones (noisy) is not transient: never auto-resume,
        // otherwise the lesson would blast out of the speaker.
        assertFalse(FocusPolicy.afterPause(false, true));
        assertEquals(FocusPolicy.IGNORE,
            FocusPolicy.focusAction(android.media.AudioManager.AUDIOFOCUS_GAIN,
                false, FocusPolicy.afterPause(false, true)));
        assertEquals(FocusPolicy.RESUME,
            FocusPolicy.focusAction(android.media.AudioManager.AUDIOFOCUS_GAIN,
                false, FocusPolicy.afterPause(true, true)));
    }

    @Test
    public void emptyQueue_isNothingToPlay() {
        assertTrue(AudioQueueModels.nothingToPlay(null));
        assertTrue(AudioQueueModels.nothingToPlay(java.util.Collections.emptyList()));
        AudioTrackItem one = new AudioTrackItem(
            "ID", "hi", "chào", "", "", "Hi.", "Chào.", "en", "vi", java.util.Collections.emptyList());
        assertFalse(AudioQueueModels.nothingToPlay(java.util.Collections.singletonList(one)));
    }

    @Test
    public void sleepTimer_deadlineAndExpiry() {
        long now = 1_000_000L;
        assertEquals(0L, AudioQueueModels.sleepDeadlineMs(0, now));
        assertEquals(0L, AudioQueueModels.sleepDeadlineMs(-5, now));
        assertEquals(now + 10 * 60_000L, AudioQueueModels.sleepDeadlineMs(10, now));
        assertFalse(AudioQueueModels.sleepExpired(0L, now));
        assertFalse(AudioQueueModels.sleepExpired(now + 1, now));
        assertTrue(AudioQueueModels.sleepExpired(now, now));
        assertTrue(AudioQueueModels.sleepExpired(now - 1, now));
    }

    @Test
    public void buildSteps_threeTargetPasses_keepOrderAndSlowDown() {
        AudioTrackItem track = new AudioTrackItem(
            "HELLO", "hello", "xin chào", "", "", "Hello there.", "Xin chào.",
            "en", "vi", java.util.Collections.emptyList()
        );
        AudioConfig cfg = new AudioConfig("deep", "base_first", 3, 1.0f, "none", false, false);
        List<UtteranceStep> steps = AudioQueueModels.buildSteps(track, cfg);
        List<String> roles = new java.util.ArrayList<>();
        for (UtteranceStep step : steps) roles.add(step.role);
        assertEquals(
            java.util.Arrays.asList("meaning", "word", "repeat", "repeat", "ex_base", "ex_target"),
            roles
        );
        assertEquals(AudioQueueModels.readSpeed(1, 3, 1.0f), steps.get(2).speed, 0f);
        assertEquals(AudioQueueModels.readSpeed(2, 3, 1.0f), steps.get(3).speed, 0f);
        assertTrue("third pass is slower", steps.get(3).speed < steps.get(2).speed);
    }

    @Test
    public void buildSteps_standardVoice_firstAndLastRead() {
        AudioTrackItem track = new AudioTrackItem(
            "HELLO", "hello", "xin chào", "", "", "Hello there.", "Xin chào.",
            "en-GB", "vi", "en-US", java.util.Collections.emptyList()
        );
        AudioConfig three = new AudioConfig("deep", "base_first", 3, 1.0f, "none", false, false);
        List<String> threeLangs = new java.util.ArrayList<>();
        for (UtteranceStep s : AudioQueueModels.buildSteps(track, three)) {
            if ("word".equals(s.role) || "repeat".equals(s.role)) threeLangs.add(s.lang);
        }
        assertEquals(java.util.Arrays.asList("en-US", "en-GB", "en-US"), threeLangs);

        // Two reads: first and last coincide, so both use the canonical voice.
        AudioConfig two = new AudioConfig("deep", "base_first", 2, 1.0f, "none", false, false);
        List<String> twoLangs = new java.util.ArrayList<>();
        for (UtteranceStep s : AudioQueueModels.buildSteps(track, two)) {
            if ("word".equals(s.role) || "repeat".equals(s.role)) twoLangs.add(s.lang);
        }
        assertEquals(java.util.Arrays.asList("en-US", "en-US"), twoLangs);

        // One read: it is both first and last.
        AudioConfig one = new AudioConfig("deep", "base_first", 1, 1.0f, "none", false, false);
        List<String> oneLangs = new java.util.ArrayList<>();
        for (UtteranceStep s : AudioQueueModels.buildSteps(track, one)) {
            if ("word".equals(s.role) || "repeat".equals(s.role)) oneLangs.add(s.lang);
        }
        assertEquals(java.util.Arrays.asList("en-US"), oneLangs);
    }

    @Test
    public void buildSteps_primaryRepeat_readsMeaningInOrder() {
        AudioTrackItem track = new AudioTrackItem(
            "HELLO", "hello", "xin chào", "", "", "Hello there.", "Xin chào.",
            "en", "vi", java.util.Collections.emptyList()
        );
        // 0 reads: the meaning never plays.
        AudioConfig none = new AudioConfig("deep", "base_first", 2, 1.0f, "none", false, false, 0);
        for (UtteranceStep s : AudioQueueModels.buildSteps(track, none)) {
            assertNotEquals("meaning", s.role);
        }

        // 2 reads, primary first: both meaning reads lead, then the target group.
        AudioConfig twoFirst = new AudioConfig("deep", "base_first", 2, 1.0f, "none", false, false, 2);
        List<String> firstRoles = new java.util.ArrayList<>();
        for (UtteranceStep s : AudioQueueModels.buildSteps(track, twoFirst)) firstRoles.add(s.role);
        assertEquals(
            java.util.Arrays.asList("meaning", "meaning", "word", "repeat", "ex_base", "ex_target"),
            firstRoles
        );

        // 2 reads, target first: the meaning group closes the pair; there is no
        // extra target read after it.
        AudioConfig twoTarget = new AudioConfig("deep", "target_first", 2, 1.0f, "none", false, false, 2);
        List<String> targetRoles = new java.util.ArrayList<>();
        for (UtteranceStep s : AudioQueueModels.buildSteps(track, twoTarget)) targetRoles.add(s.role);
        assertEquals(
            java.util.Arrays.asList("word", "repeat", "meaning", "meaning", "ex_target", "ex_base"),
            targetRoles
        );
    }

    @Test
    public void configClamps_supportFiveTargetAndTwoPrimaryReads() {
        assertEquals(5, AudioQueueModels.clampTargetRepeat(9));
        assertEquals(5, new AudioConfig("deep", "base_first", 9, 1f, "none", false, false, 0).targetRepeat);
        assertEquals(1, AudioQueueModels.clampTargetRepeat(0));
        assertEquals(2, AudioQueueModels.clampPrimaryRepeat(9));
        assertEquals(0, AudioQueueModels.clampPrimaryRepeat(-1));
    }

    @Test
    public void readingPlan_parsesAndClamps() {
        AudioQueueModels.ReadingPlan p = AudioQueueModels.parseReadingPlan("T:1,T:0.75,B:1;900;1500");
        assertEquals(3, p.steps.size());
        assertTrue(p.steps.get(0).target);
        assertEquals(1f, p.steps.get(0).speed, 0f);
        assertFalse(p.steps.get(2).target);
        assertEquals(900L, p.readGapMs);
        assertEquals(1500L, p.itemGapMs);

        // Bad steps are skipped, values clamped, missing gaps default.
        AudioQueueModels.ReadingPlan bad = AudioQueueModels.parseReadingPlan("X:1,T:9,B;nope");
        assertEquals(1, bad.steps.size());
        assertEquals(1.5f, bad.steps.get(0).speed, 0f);
        assertEquals(800L, bad.readGapMs);
        assertEquals(1400L, bad.itemGapMs);
        assertTrue(AudioQueueModels.parseReadingPlan("").isEmpty());
        assertTrue(AudioQueueModels.parseReadingPlan(null).isEmpty());
    }

    @Test
    public void buildSteps_readingPlan_drivesOrderSpeedAndPauses() {
        AudioTrackItem track = new AudioTrackItem(
            "HELLO", "hello", "xin chào", "", "", "Hello there.", "Xin chào.",
            "en-GB", "vi", "en-US", java.util.Collections.emptyList()
        );
        AudioConfig cfg = new AudioConfig(
            "deep", "base_first", 2, 1.0f, "none", false, false, 1, "B:1,T:1,T:0.5;700;1300"
        );
        List<UtteranceStep> steps = AudioQueueModels.buildSteps(track, cfg);
        List<String> roles = new java.util.ArrayList<>();
        for (UtteranceStep s : steps) roles.add(s.role);
        // The plan is applied to the word pair and to the example pair.
        assertEquals(
            java.util.Arrays.asList("meaning", "word", "repeat", "ex_base", "ex_target", "ex_target"),
            roles
        );
        assertEquals(700L, steps.get(0).pauseAfterMs);
        assertEquals(700L, steps.get(1).pauseAfterMs);
        assertEquals(700L, steps.get(2).pauseAfterMs);
        assertEquals(700L, steps.get(3).pauseAfterMs);
        assertEquals(700L, steps.get(4).pauseAfterMs);
        assertEquals(1300L, steps.get(5).pauseAfterMs);
        assertEquals(0f, steps.get(1).speed, 0f);
        assertEquals(0.5f, steps.get(2).speed, 0f);
        assertEquals(0.5f, steps.get(5).speed, 0f);
        // Two target reads: first and last coincide, both canonical.
        assertEquals("en-US", steps.get(1).lang);
        assertEquals("en-US", steps.get(2).lang);

        // Five target reads keep the canonical voice only at the ends.
        AudioConfig five = new AudioConfig(
            "deep", "target_first", 2, 1.0f, "none", false, false, 0, "T:1,T:0.75,T:0.5,T:0.75,T:1;500;900"
        );
        List<String> fiveLangs = new java.util.ArrayList<>();
        for (UtteranceStep s : AudioQueueModels.buildSteps(track, five)) {
            if ("word".equals(s.role) || "repeat".equals(s.role)) fiveLangs.add(s.lang);
        }
        assertEquals(java.util.Arrays.asList("en-US", "en-GB", "en-GB", "en-GB", "en-US"), fiveLangs);
    }

    @Test
    public void buildSteps_meaningOnlyPlan_skipsExample() {
        AudioTrackItem track = new AudioTrackItem(
            "HELLO", "hello", "xin chào", "", "", "Hello there.", "Xin chào.",
            "en", "vi", java.util.Collections.emptyList()
        );
        AudioConfig cfg = new AudioConfig(
            "deep", "base_first", 2, 1.0f, "none", false, false, 0, "B:1;600;1000"
        );
        List<UtteranceStep> steps = AudioQueueModels.buildSteps(track, cfg);
        assertEquals(1, steps.size());
        assertEquals("meaning", steps.get(0).role);
        assertEquals("xin chào", steps.get(0).text);
    }

    @Test
    public void nativeLocale_keepsWorldAccentVariants() {
        assertEquals("en-GB", TtsSynthesizer.nativeLocale("en-GB"));
        assertEquals("en-AU", TtsSynthesizer.nativeLocale("en_au"));
        assertEquals("es-MX", TtsSynthesizer.nativeLocale("es-MX"));
        assertEquals("en-US", TtsSynthesizer.nativeLocale("en"));
        assertEquals("vi-VN", TtsSynthesizer.nativeLocale("vi-VN"));
    }

    @Test
    public void normalizeWav_parsesSubchunksAfterRiffHeader_andPreservesSignedSamples() throws Exception {
        // Construct a valid RIFF/WAVE with a JUNK chunk before data, and quiet
        // positive/negative samples whose low bytes have bit 7 set (>= 0x80).
        // Old bug #1: pos started at 0 ("RIFF") and skipped the entire file!
        // Old bug #2: low byte wasn't masked with & 0xFF, corrupting high bytes!
        short[] samples = new short[] { 0x0180, -0x0180, 0x0290, -0x0290, 0x03A0, -0x03A0 }; // max peak = 928
        byte[] junk = new byte[] { 1, 2, 3, 4 };

        ByteArrayOutputStream body = new ByteArrayOutputStream();
        // fmt chunk (16 bytes PCM 16-bit mono 16kHz)
        body.write("fmt ".getBytes("US-ASCII"));
        writeLe32(body, 16);
        writeLe16(body, 1);
        writeLe16(body, 1);
        writeLe32(body, 16000);
        writeLe32(body, 32000);
        writeLe16(body, 2);
        writeLe16(body, 16);
        // JUNK subchunk to ensure chunk walker advances past non-data chunks
        body.write("JUNK".getBytes("US-ASCII"));
        writeLe32(body, junk.length);
        body.write(junk);
        // data chunk
        body.write("data".getBytes("US-ASCII"));
        writeLe32(body, samples.length * 2);
        int dataOffset = 12 + body.size();
        for (short s : samples) writeLe16(body, s);

        ByteArrayOutputStream wav = new ByteArrayOutputStream();
        wav.write("RIFF".getBytes("US-ASCII"));
        writeLe32(wav, 4 + body.size());
        wav.write("WAVE".getBytes("US-ASCII"));
        wav.write(body.toByteArray());

        File f = Files.createTempFile("dicttts-test-", ".wav").toFile();
        try {
            Files.write(f.toPath(), wav.toByteArray());
            DictTTSPlugin.normalizeWav(f);
            byte[] out = Files.readAllBytes(f.toPath());
            int peak = 0;
            for (int i = 0; i < samples.length; i++) {
                int lo = out[dataOffset + 2 * i] & 0xFF;
                int hi = out[dataOffset + 2 * i + 1] & 0xFF;
                short v = (short) (lo | (hi << 8));
                // Sign must match original sample
                assertTrue("sign mismatch at " + i + ": got " + v, (samples[i] >= 0) ? v >= 0 : v < 0);
                peak = Math.max(peak, Math.abs((int) v));
            }
            // Expected peak ~ 0.92 * 32767 = 30145
            assertTrue("expected amplified peak > 25000, got " + peak, peak > 25000);
        } finally {
            f.delete();
        }
    }

    @Test
    public void buildSteps_presetsAndDrills_followCognitiveCadence() {
        AudioTrackItem track = new AudioTrackItem(
            "EXCUSE_ME",
            "excuse me",
            "xin lỗi",
            "",
            "",
            "Excuse me, can you show me the way?",
            "Xin lỗi, bạn có thể chỉ đường cho tôi được không?",
            "en",
            "vi",
            Arrays.asList(
                new AudioDrill("I will say excuse me first.", "Tôi sẽ nói xin lỗi trước."),
                new AudioDrill("Please say excuse me.", "Vui lòng nói xin lỗi."),
                new AudioDrill("Extra drill ignored.", "Bị bỏ qua vì giới hạn 2.")
            )
        );

        // Default (deep, base_first, targetRepeat=2): meaning -> word x2 -> ex_base -> ex_target
        List<UtteranceStep> deepDefault = AudioQueueModels.buildSteps(track, AudioConfig.defaults());
        assertEquals(5, deepDefault.size());
        assertEquals("meaning", deepDefault.get(0).role);
        assertEquals("vi", deepDefault.get(0).lang);
        assertEquals("word", deepDefault.get(1).role);
        assertEquals("en", deepDefault.get(1).lang);
        assertEquals("repeat", deepDefault.get(2).role);
        assertEquals("en", deepDefault.get(2).lang);
        assertEquals("ex_base", deepDefault.get(3).role);
        assertEquals("vi", deepDefault.get(3).lang);
        assertEquals("ex_target", deepDefault.get(4).role);
        assertEquals("en", deepDefault.get(4).lang);

        // Repeat passes of the target language are spoken slower (0.75x) so the
        // learner can absorb pronunciation; the first read keeps the config speed.
        assertEquals(0f, deepDefault.get(0).speed, 0f);
        assertEquals("first target read keeps config speed", 0f, deepDefault.get(1).speed, 0f);
        assertEquals(AudioQueueModels.slowRepeatSpeed(1.0f), deepDefault.get(2).speed, 0f);
        assertEquals(0f, deepDefault.get(3).speed, 0f);
        assertEquals("single example read keeps config speed", 0f, deepDefault.get(4).speed, 0f);

        // A third pass is slower still (0.55x): normal -> 0.75x -> 0.55x.
        assertEquals(0.55f, AudioQueueModels.slowerRepeatSpeed(1.0f), 0f);
        assertEquals(0.55f, AudioQueueModels.readSpeed(2, 3, 1.0f), 0f);
        assertEquals(0.75f, AudioQueueModels.readSpeed(2, 5, 1.0f), 0f);
        assertEquals(0.55f, AudioQueueModels.readSpeed(4, 5, 1.0f), 0f);
        assertEquals(0.75f, AudioQueueModels.readSpeed(1, 2, 1.0f), 0f);

        // Deep preset with drills: word 3 + example 2 + 2 drills * 3 = 11 steps.
        List<UtteranceStep> deepDrills = AudioQueueModels.buildSteps(track, new AudioConfig("deep", 1.0f, "none", true, false));
        assertEquals(11, deepDrills.size());
        assertEquals("Excuse me, can you show me the way?", deepDrills.get(0).pairTarget);
        assertEquals("Xin lỗi, bạn có thể chỉ đường cho tôi được không?", deepDrills.get(0).pairBase);
        assertEquals("drill_base", deepDrills.get(5).role);
        assertEquals("💼 I will say excuse me first.", deepDrills.get(5).pairTarget);
        assertEquals("Tôi sẽ nói xin lỗi trước.", deepDrills.get(5).pairBase);
        assertEquals("drill_target", deepDrills.get(6).role);
        assertEquals("drill_target", deepDrills.get(7).role);
        assertEquals("drill_target", deepDrills.get(10).role);

        // Quick preset default (base_first, targetRepeat=2): meaning -> word -> repeat
        List<UtteranceStep> quickDefault = AudioQueueModels.buildSteps(track, new AudioConfig("quick", 1.0f, "none", true, false));
        assertEquals(3, quickDefault.size());
        assertEquals("meaning", quickDefault.get(0).role);
        assertEquals("word", quickDefault.get(1).role);
        assertEquals("repeat", quickDefault.get(2).role);
        assertEquals("Excuse me, can you show me the way?", quickDefault.get(0).pairTarget);
        assertEquals("Xin lỗi, bạn có thể chỉ đường cho tôi được không?", quickDefault.get(2).pairBase);

        // Configurable setting: base_first + targetRepeat=1
        List<UtteranceStep> quickSingle = AudioQueueModels.buildSteps(
            track, new AudioConfig("quick", "base_first", 1, 1.0f, "none", false, false)
        );
        assertEquals(2, quickSingle.size());
        assertEquals("meaning", quickSingle.get(0).role);
        assertEquals("word", quickSingle.get(1).role);

        // Configurable setting: target_first + targetRepeat=2 (word -> repeat -> meaning)
        List<UtteranceStep> targetFirst = AudioQueueModels.buildSteps(
            track, new AudioConfig("quick", "target_first", 2, 1.0f, "none", false, false)
        );
        assertEquals(3, targetFirst.size());
        assertEquals("word", targetFirst.get(0).role);
        assertEquals("repeat", targetFirst.get(1).role);
        assertEquals("meaning", targetFirst.get(2).role);

        // Target-only preset keeps only target-language items repeated 2x by default,
        // while visual pairTarget/pairBase stay bilingual for screen & notification display.
        List<UtteranceStep> targetOnly = AudioQueueModels.buildSteps(track, new AudioConfig("target_only", 1.0f, "none", true, false));
        for (UtteranceStep s : targetOnly) {
            assertEquals("en", s.lang);
        }
        assertEquals(7, targetOnly.size());
        assertEquals("word", targetOnly.get(0).role);
        assertEquals("repeat", targetOnly.get(1).role);
        assertEquals("ex_target", targetOnly.get(2).role);
        assertEquals("drill_target", targetOnly.get(3).role);
        assertEquals("Xin lỗi, bạn có thể chỉ đường cho tôi được không?", targetOnly.get(0).pairBase);
    }

    @Test
    public void notificationFormatting_includesWordMeaningAndBilingualExamples() {
        AudioLearningService.AudioSnapshot snap = new AudioLearningService.AudioSnapshot(
            AudioLearningService.STATE_PLAYING,
            0,
            30,
            "EXCUSE_ME",
            "excuse me",
            "xin lỗi",
            "",
            "/ɪkˈskjuːz miː/",
            "Excuse me, sir.",
            "Xin lỗi đã làm phiền.",
            "ex_target",
            "Excuse me, sir.",
            "en",
            "deep",
            "base_first",
            2,
            1,
            "",
            1.0f,
            "none",
            false,
            false,
            0L,
            0,
            0L,
            "",
            ""
        );
        String title = AudioLearningService.formatNotifTitle(snap);
        String body = AudioLearningService.formatNotifBody(snap);
        String sub = AudioLearningService.formatNotifSubText(snap);

        assertTrue("Title should include both word and meaning: " + title,
            title.contains("excuse me") && title.contains("xin lỗi"));
        assertTrue("Body should include both target example and base translation: " + body,
            body.contains("Excuse me, sir.") && body.contains("Xin lỗi đã làm phiền."));
        assertTrue("SubText should include queue progress and current step: " + sub,
            sub.contains("1/30") && sub.contains("Ví dụ"));
    }

    @Test
    public void trimCacheDir_evictsOldestFilesDownToLimit() throws Exception {
        File dir = Files.createTempDirectory("dicttts-lru-").toFile();
        try {
            File f1 = new File(dir, "old.mp3");
            File f2 = new File(dir, "mid.mp3");
            File f3 = new File(dir, "new.mp3");
            Files.write(f1.toPath(), new byte[100]);
            Files.write(f2.toPath(), new byte[100]);
            Files.write(f3.toPath(), new byte[100]);
            f1.setLastModified(1000L);
            f2.setLastModified(2000L);
            f3.setLastModified(3000L);

            int removed = TtsSynthesizer.trimCacheDir(dir, 250L, 200L);
            assertEquals(1, removed);
            assertFalse(f1.exists());
            assertTrue(f2.exists());
            assertTrue(f3.exists());
        } finally {
            File[] files = dir.listFiles();
            if (files != null) for (File f : files) f.delete();
            dir.delete();
        }
    }
}
