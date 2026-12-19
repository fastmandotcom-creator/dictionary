#!/bin/bash
# Package the built release APK for public distribution (GitHub Release).
# Produces, under dist/:
#   dict-learn-v<ver>.apk            (the signed, R8-shrunk build)
#   dict-learn-v<ver>.apk.sha256     (integrity check for users)
#   RELEASE_NOTES.md                 (user-facing install instructions)
#
# Usage:  bash scripts/package_release_apk.sh
# Re-run it every time a new APK is built (e.g. after the M1 data chain
# finishes) so the packaged name + checksum always match the shipped binary.
set -euo pipefail
cd "$(dirname "$0")/.."

APK="mobile/android/app/build/outputs/apk/release/app-release.apk"
if [ ! -f "$APK" ]; then
  echo "ERROR: $APK not found — build it first (bash scripts/build_release_apk.sh)" >&2
  exit 1
fi
VERSION=$(grep -o 'versionName "[0-9.]*"' mobile/android/app/build.gradle | head -1 | sed 's/versionName "//;s/"//')
VCODE=$(grep -o 'versionCode [0-9]*' mobile/android/app/build.gradle | head -1 | awk '{print $2}')
DIST="dist"
mkdir -p "$DIST"

OUT="$DIST/dict-learn-v${VERSION}-android.apk"
cp -f "$APK" "$OUT"

# SHA-256 for end users to verify they got an untampered binary.
if command -v shasum >/dev/null 2>&1; then
  SHASUM="$(shasum -a 256 "$OUT" | awk '{print $1}')"
else
  SHASUM="$(shasum -a 256 "$OUT" | awk '{print $1}')"
fi
echo "${SHASUM}  $(basename "$OUT")" > "$OUT.sha256"

# update-info.json: what the in-app updater reads first (no GitHub API rate
# limit). Attach it to the release so /releases/latest/download/ resolves it.
SIZE=$(stat -f%z "$OUT" 2>/dev/null || stat -c%s "$OUT")
cat > "$DIST/update-info.json" <<EOF
{
  "schema": 1,
  "version": "${VERSION}",
  "version_code": ${VCODE:-0},
  "minimum_safe_version_code": 0,
  "apk": "$(basename "$OUT")",
  "sha256": "${SHASUM}",
  "size": ${SIZE}
}
EOF

# Data snapshot embedded in this build (for release notes transparency).
DATA_INFO="$(/opt/homebrew/bin/python3.11 - <<'EOF' 2>/dev/null || echo "unknown"
import sqlite3
c = sqlite3.connect('file:out/warehouse.db?mode=ro', uri=True)
d = c.execute("SELECT COUNT(DISTINCT concept_id) FROM sentence_drills WHERE topic='business'").fetchone()[0]
p = c.execute("SELECT COUNT(DISTINCT concept_id) FROM phonetics_text").fetchone()[0]
t = c.execute("SELECT COUNT(*) FROM concepts").fetchone()[0]
print(f"{t} words · {d} drill words · {p} phonetics readings")
EOF
)"

cat > "$DIST/RELEASE_NOTES.md" <<EOF
# dict-learn v${VERSION} — Android APK

Self-contained offline language learning app (no server, no account). One simple daily habit, Pimsleur active recall with 4s silence.

## What's inside this build
- Word dataset: ${DATA_INFO}
- **Single-mode Pimsleur app**: 12 mục/ngày, mỗi mục **từ → câu**: nghe tiếng Việt → tự nói 3-4s → đáp án ngoại ngữ → nhắc lại chậm → tự chấm
- **Nghe thụ động**: nghe cả bài (chạy nền khi tắt màn hình trên Android), play/pause, câu trước/sau, chuyển cả bài, tốc độ, hẹn giờ tắt
- **Giao diện gọn**: mỗi màn một hành động chính, nút chấm điểm có chữ (Chưa được / Gần đúng / Nói được), cài đặt nâng cao thu gọn
- **Chọn cặp ngôn ngữ** gốc/học trong Cài đặt (35 ngôn ngữ); tiến độ riêng từng cặp
- Chấm 3 mức, **học tiếp giữa bài**, bỏ qua mục đã biết
- **Tự động phát hiện bản mới** + cài đè ngay trong app (update-info.json, kiểm tra SHA-256)
- Thống kê hôm nay + chuỗi ngày; cài đặt nhịp đọc trực quan (preset Pimsleur/Hiểu/Ghi nhớ/Nghe nhanh/Đối chiếu, sửa từng bước đọc, khoảng nghỉ ms), chọn giọng chuẩn, giao diện sáng/tối, mic, đặt lại tiến độ
- Ôn 1/3/7/16… tối đa 180 ngày, trộn câu cũ vào bài mới; mở bài khi đúng ≥80%; không cần bàn phím trong luồng học
- Natural bilingual examples (lang/<base>.json + lang/<target>.json); không tải drills.json 22 MB khi mở
- On-device microphone speech check (Android SpeechRecognizer + Web Speech fallback) — RECORD_AUDIO permission; audio is never uploaded
- Offline data + IndexedDB progress; signed (keystore 'dict-learn', CN=Dict Learn) + R8-minified

## Install
1. Download \`dict-learn-v${VERSION}-android.apk\` (and its \`.sha256\`).
2. Verify: \`shasum -a 256 -c dict-learn-v${VERSION}-android.apk.sha256\`
3. Tap the APK on your phone (Android 7.0+) and allow "Install from
   unknown sources" for your browser/file manager.
4. Grant **Microphone** permission only if you use the pronunciation check.

## Notes
- Works fully offline after first launch; progress persists in IndexedDB.
- Android 14+ may block installing unknown-source APKs via "Play Protect";
  allow the install when prompted (the APK is signed with our keystore).
EOF

echo "=== packaged: $OUT ==="
ls -la "$OUT" "$OUT.sha256" "$DIST/RELEASE_NOTES.md"
echo "SHA-256: ${SHASUM}"
