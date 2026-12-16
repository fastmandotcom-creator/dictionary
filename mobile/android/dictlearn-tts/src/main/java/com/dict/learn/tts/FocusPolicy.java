package com.dict.learn.tts;

import android.media.AudioManager;

/**
 * Pure decision for an audio-focus change, kept out of the service so the
 * "resume after a transient loss" behaviour is unit-testable.
 *
 * A transient loss (a call, a notification sound) must NOT lose the learner's
 * place: playback pauses, the position is kept and it resumes on gain. A
 * permanent loss does drop the resume intent.
 */
public final class FocusPolicy {
    public static final int IGNORE = 0;
    public static final int PAUSE = 1;           // permanent loss: no auto-resume
    public static final int PAUSE_RESUMABLE = 2; // transient loss: resume on gain
    public static final int RESUME = 3;

    private FocusPolicy() {}

    /**
     * @param focusChange   AudioManager focus constant
     * @param playing       playback is currently running
     * @param resumePending a transient loss was seen and playback is paused
     */
    /**
     * Resume intent after a pause: a transient focus loss keeps it (gain
     * resumes), anything else - unplugging headphones, a real stop - drops it.
     * Keeping it after a noisy disconnect would blast audio from the speaker.
     */
    public static boolean afterPause(boolean fromTransientFocusLoss, boolean resumePending) {
        return fromTransientFocusLoss ? resumePending : false;
    }

    public static int focusAction(int focusChange, boolean playing, boolean resumePending) {
        if (focusChange == AudioManager.AUDIOFOCUS_LOSS) return PAUSE;
        if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT
            || focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) {
            return playing ? PAUSE_RESUMABLE : PAUSE;
        }
        if (focusChange == AudioManager.AUDIOFOCUS_GAIN) {
            return (resumePending && !playing) ? RESUME : IGNORE;
        }
        return IGNORE;
    }
}
