package com.dict.learn.update;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class DictUpdatePluginUnitTest {
    @Test
    public void checksumMatches_acceptsOnlyThePublishedDigest() {
        // No published checksum: keep the old behaviour (accepted).
        assertTrue(DictUpdatePlugin.checksumMatches("", "abc"));
        assertTrue(DictUpdatePlugin.checksumMatches(null, "abc"));
        // Published digest: hex case must not matter.
        assertTrue(DictUpdatePlugin.checksumMatches("ABCDEF", "abcdef"));
        // A different or missing digest is refused (the APK is deleted).
        assertFalse(DictUpdatePlugin.checksumMatches("abc", "abd"));
        assertFalse(DictUpdatePlugin.checksumMatches("abc", null));
        assertFalse(DictUpdatePlugin.checksumMatches("abc", ""));
    }
}
