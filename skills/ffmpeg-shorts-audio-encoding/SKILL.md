---
name: ffmpeg-shorts-audio-encoding
description: Reliable FFmpeg 9:16 vertical framing, stream mapping, fast x264 presets, and YouTube loudness normalization standards for GTA 6 Vibes AI Studio.
---

# FFmpeg Shorts Audio & Video Encoding

## Vertical 9:16 Framing Checklist
- Target resolution: `1080x1920`, pixel format `yuv420p`, container MP4 with `-movflags +faststart`.
- **Critical Audio Mapping Rule**: Whenever using `-filter_complex` for blur-framed vertical video, ALWAYS include `-map 0:a?`.
- Audio format: `48000 Hz` stereo AAC (`-c:a aac -b:a 128k -ar 48000`).

## Memory-Safe Sequential Pipeline (4 GB Container)
- Process **strictly 1 clip at a time** (1 download -> 1 FFmpeg render -> 1 YouTube upload -> delete local clip & source video).
- Never run parallel uploads alongside active FFmpeg x264 encodes inside the 4 GB container without swap.

## YouTube Loudness Reference
- Integrated loudness: **`-14 LUFS`** (`I=-14`), true peak ceiling: **`-1.5 dBTP`**, loudness range: **`LRA=11`** (up to `13–14` for dynamic gaming audio).
