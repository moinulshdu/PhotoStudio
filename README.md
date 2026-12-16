# Photo Studio

A focused photo editor for post-processing camera photos: **astrophotography**, landscapes, kids and family photos, and scientific images. The desktop and phone versions are the same app with identical tools.

**▶ Use it in your browser or on your phone:** https://moinulshdu.github.io/PhotoStudio/
**⬇ Desktop download:** [latest release](https://github.com/moinulshdu/PhotoStudio/releases/latest) (under *Assets*, download `PhotoStudio.zip`)

![Astro workflow](docs/screenshots/astro.jpg)

## Features

- **Opens**: JPEG, Sony ARW and other camera RAW files, TIFF 8/16/32-bit (integer and float), PNG, FITS, and iPhone HEIC photos, on every device.
- **iPhone Photos tools**: Auto (with strength), Exposure, Brilliance, Highlights, Shadows, Contrast, Brightness, Black Point, Saturation, Vibrance, Warmth, Tint, Sharpness, Definition, Noise Reduction, Vignette; filters (Vivid, Dramatic, Mono, Silvertone, Noir…); crop, straighten, perspective, rotate, flip; Clean Up (Heal).
- **Lightroom-style tools**: Whites/Blacks, Clarity, Texture, Dehaze, Grain, tone curves (RGB and R/G/B), color mixer (HSL), color grading, lens fixes, presets, copy/paste edits, batch export, snapshots.
- **Masks**: AI Subject, Brush (paint/erase), Linear, Radial, Color range, Luminance range, Stars only, Background only; combine with Add / Subtract / Intersect.
- **Astro**: GIMP-style Levels per channel, auto-stretch, arcsinh and generalized hyperbolic stretch, gradient removal, background neutralization, SCNR green removal, star reduction, hot pixel removal.
- **Science**: pixel inspector, channel view, false-color maps, scale bar and measuring, grid, integrity summary, edit report.
- **Particles (TEM/STEM/SEM)**: ImageJ-style particle analysis in one pass (no intermediate files): Set Scale, analysis region, an ordered list of preparation steps (Gaussian blur, downsample, auto contrast, FFT bandpass, background subtraction, CLAHE), ImageJ auto-threshold and local threshold methods, watershed, shape-based size (sphere, cube, tetrahedron, octahedron, rod, hexagonal plate), hand corrections, saveable/shareable analysis presets, results table and Summary with ImageJ's columns, ImageJ ROI set export, size histogram with Gaussian/log-normal fits, multi-image dataset, CSV export, FFT d-spacing and line profiles for HRTEM.
- **Markup**: pen, marker, lines, arrows, shapes, speech bubbles, text, and signatures (draw, type or upload).
- **Layers**: put another image on top; move, resize, rotate, set opacity, crop it to a shape or a hand-drawn outline, and edit it separately.
- **Phone layout like iPhone Photos**: one bottom bar with pinned tools, round value dials and a ruler slider.
- **Favorites** tab, red **Night mode**, movable histogram, clipping warnings, and a Reset button for every tool group.
- **Export**: JPEG, 16-bit TIFF, PNG; resize; keep or remove camera data and GPS; watermark; burned-in scale bar; one-tap **Save to Photos** on iPhone.
- **Private**: everything runs on your device. Photos are never uploaded.

| Curves & Levels | Auto & Filters | Phone |
|---|---|---|
| ![](docs/screenshots/curves-levels.jpg) | ![](docs/screenshots/auto-filters.jpg) | ![](docs/screenshots/phone.jpg) |

![Particle analysis of a TEM image](docs/screenshots/particles.jpg)

## Install on a computer (Windows, macOS, Linux)

1. Install **Python 3** from [python.org](https://www.python.org/downloads/) if you don't have it (Windows: tick **Add python.exe to PATH**). No other packages are needed.
2. Download `PhotoStudio.zip` from the [latest release](https://github.com/moinulshdu/PhotoStudio/releases/latest), unzip it and move the folder somewhere permanent (for example *Documents*).
3. Double-click:
   - Windows: `Photo Studio (Windows).bat`
   - macOS: `Photo Studio (macOS).command` (the first time: right-click › **Open** › **Open**)
   - Linux: `Photo Studio (Linux).sh`
4. Photo Studio opens in its own window (using Chrome or Edge; otherwise your default browser).
5. Optional: **Tools › Create Desktop Shortcut**.

## Install on a phone (iPhone / Android)

Open **https://moinulshdu.github.io/PhotoStudio/**
- **iPhone**: in **Safari**, tap Share › **Add to Home Screen**.
- **Android**: in **Chrome**, tap ⋮ › **Install app**.

The first visit reloads once by itself (this switches on RAW support). After that it also works offline.

## Folder layout

```
Photo Studio (Windows).bat      launchers
Photo Studio (macOS).command
Photo Studio (Linux).sh
photo_studio.py                 desktop launcher (Python standard library only)
docs/                           the app itself (also served as the phone/web version by GitHub Pages)
LICENSES/                       third-party licenses
```

## Credits and license

Idea, design and testing by **Md Moinul Islam** ([moinulshdu.github.io](https://moinulshdu.github.io)). Code and documentation were written with the help of Claude (Anthropic).

Photo Studio's own code is under the MIT License (see `LICENSE`). It bundles: LibRaw (LGPL 2.1 / CDDL 1.0) via libraw-wasm (ISC); libheif via libheif-js (LGPL 3.0); ONNX Runtime Web (MIT); the U²-Net small model by Xuebin Qin et al. (Apache 2.0); jpeg-js (BSD-3-Clause); color maps from matplotlib. Their license texts are in `LICENSES/`.
