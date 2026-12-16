# Changelog

## 1.2.0
- **Particles (TEM / STEM / SEM analysis), ImageJ-style.** Scale (read from file metadata, drawn on the scale bar with snapping, typed, from a metadata .txt, or saved per microscope); background subtraction (rolling ball), Gaussian/median smoothing and CLAHE; global thresholds with ImageJ's methods (Default, Otsu, Huang, Intermodes, IsoData, Li, MaxEntropy, Mean, Minimum, Triangle, Yen, Manual) and local thresholds (Phansalkar, Sauvola, Niblack, Bernsen, Mean); fill holes, open/close/erode/dilate and watershed separation; edge exclusion.
- **Shape-based size**: Sphere (diameter), Cube (edge), Tetrahedron (edge), Octahedron (edge, 4- or 3-fold view), Rod (length and width), Hex plate (width), Any shape and Custom, each with adjustable circularity, aspect-ratio and solidity limits, plus size limits. Excluded particles are shown in red with the reason.
- **Hand corrections**: include/exclude by tapping, split touching particles with a line, add a missed outline.
- **Results**: ImageJ columns (Area, Perimeter, ECD, Feret, MinFeret, FeretAngle, Major, Minor, Angle, Circularity, AR, Round, Solidity, centroid, bounding box, gray values) plus nearest-neighbour distance and edge-to-edge gap; summary with mean ± SD, SEM, median and dispersity; histogram with Gaussian and log-normal fits; CSV, image with numbered outlines, and a report with every setting.
- **Particle presets**: save the analysis settings under a name (optionally with the scale for a fixed instrument and magnification), apply them to new images in one tap, and export/import them as files to move between devices or share with colleagues. Hand corrections stay with their image.
- **Dataset**: combine particles from several images (each with its own scale) into one result and CSV.
- **HRTEM**: FFT of a selected area with d-spacings (nm and Å, sub-pixel), and line profiles with automatic fringe period and cursor measurement.
- **Stronger sliders**: ±100 sliders now respond about twice as strongly at the ends while staying gentle near zero (Light, Color, Effects, masks and layers). Exposure is unchanged.
- **Reset per group**: ↺ Reset next to each group's title (computer) or at the end of each group's tools / long-press the group icon (phone).
- **Movable histogram**: View › Move & resize histogram, and Reset histogram position. It stays put when you move or zoom the photo.
- **Save to Photos** button in Export on iPhone (Save to Gallery on Android).
- Phone menu redesigned: full-width rows, complete names, grouped sections. Escape closes dialogs.

## 1.1.0
- **Phone layout like iPhone Photos:** one bottom bar; tap a group to pin it, tap a tool to pin it and drag an iPhone-style ruler. Round dials show every value, and the value appears over the photo while you drag. Bigger tools open in a compact floating panel that keeps the photo the same size; Curves fits without scrolling. Computers keep the side panel with the same tools.
- **Markup:** pen, marker, line, arrow, box, oval, speech bubble and text with color, thickness, opacity, fonts and backgrounds; select, move, resize and edit.
- **Signatures:** draw, type or upload (white background removed); saved for every photo; ink color can be changed.
- **Layers (image overlay):** add another image on top; move, resize, rotate, flip, opacity, border; crop to rectangle, rounded, oval, circle, heart, star or a hand-drawn shape; its own exposure, contrast, highlights, shadows, saturation, warmth and tint.
- Markup and layers are saved with the edit, in edit files, and drawn into exports at full resolution.

## 1.0.1
- iPhone **HEIC** photos now open on every device (Mac, Windows, Linux, Android), not only in Safari. Camera details and GPS are read from HEIC files.

## 1.0.0
- First release: RAW/JPEG/TIFF/PNG/FITS editing, all iPhone Photos edits with Auto, Lightroom-style tools, masks (AI Subject, Brush, Linear, Radial, Color, Luminance, Stars), astro processing (stretch, Levels per channel, gradient removal, neutralization, SCNR, star reduction), Heal, Crop, Lens, Science tools, Favorites, presets, snapshots, batch export, phone version.
