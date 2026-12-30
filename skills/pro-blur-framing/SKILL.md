---
name: pro-blur-framing
description: Professional 9:16 vertical blurred-background framing recipe for GTA 6 Shorts (creamy Gaussian blur, luminance separation, vignette, lanczos crisp foreground, subtle floating seam, Shorts UI safe zone).
---

# Pro Vertical Blur Framing (9:16 Gaming Shorts)

Always keep the full 16:9 gameplay & HUD visible inside a sharp center window over a cinematic darkened blurred vertical backdrop — never blindly center-crop away the minimap, facecam, or action.

## Pro FFmpeg Layer Stack (Memory-Safe)
1. **Blurred Backdrop (`[bg]`)**:
   - Downscale to 1/4 resolution (`270×480` for `1080×1920`) for ~16× lower RAM & CPU.
   - Apply creamy Gaussian blur (`gblur=sigma=12`) so background objects melt into smooth cinematic bokeh with zero distracting shapes.
   - Upscale smoothly (`scale=1080:1920:flags=bilinear`).
2. **Luminance Separation (`eq`)**:
   - Darken and slightly desaturate the backdrop (`eq=brightness=-0.18:contrast=1.06:saturation=0.90`) so bright skies and headlights never compete with the main gameplay.
3. **Edge Vignette**:
   - Apply subtle edge darkening (`vignette=PI/5`) on the backdrop to draw the viewer's eye straight to the center frame.
4. **Crisp Foreground (`[fg]`)**:
   - Scale with high-sharpness `flags=lanczos` (`scale=1080:-2:flags=lanczos`) to preserve GTA 6 HUD text, minimap, and fast car details.
   - Add subtle top/bottom seam separation (soft dark drop-shadow bar + thin translucent border) so the gameplay window floats cleanly above the blurred background.
5. **Shorts UI Safe Zone**:
   - Keep branding watermark (`GTA 6 VIBES`) clean and legible away from YouTube Shorts buttons/progress bar.
   - Avoid putting critical captions inside the bottom 15% or top 10% UI zones.

## Target Clip Duration (1–2 Minutes)
- Default studio target: **60–120 seconds (1–2 minutes)** (`clipMinDuration = 60`, `clipMaxDuration = 120`).
- Source rule: use **full VODs or clips ≥ 60–120s** when aiming for 1–2 minute Shorts; a 30s source clip can never yield a 2-minute Short without looping or filler.
