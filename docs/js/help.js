// Help menu content.
import { APP_VERSION } from './settings.js';

export const HELP = {
  manual: { title: 'User Manual', html: `
<h3>The screen</h3>
<p>Your photo fills the middle. On a computer the tools sit in a panel on the right. On a phone they sit in one bar at the bottom, like the iPhone Photos app. The tools are identical on both.</p>
<p><b>Phone bottom bar:</b> tap a group (for example <b>Light</b>) and it pins to the left while its tools fill the bar. Each tool is a round dial showing its value. Tap a dial (for example <b>Exposure</b>) and it pins next to Light; drag the ruler on the right to change it. The dial fills in yellow and the value appears over the photo. Double-tap the ruler, or tap ↺, to reset. Tap a pinned icon to go back one step. Bigger tools (Curves, Levels, Mixer, mask parts…) open in a small panel that floats over the photo, so the photo keeps its size. Use ⌄ to fold the panel away and see the whole image.</p>
<p> At the top: <b>Undo</b>, <b>Redo</b>, <b>Compare</b> (press and hold to see the original), and <b>Export</b>.</p>
<p><b>Zoom</b>: pinch or use the mouse wheel. <b>Double-tap</b> (double-click) switches between fit and 100%. Drag to move around when zoomed in.</p>
<p><b>Sliders</b>: drag to adjust. <b>Double-tap a slider's name</b> to reset it. Tap the ☆ next to a slider to add it to <b>Favorites</b>. The ±100 sliders respond gently near zero for fine control and grow stronger toward the ends: ±100 is about twice as strong as a plain linear slider (Exposure stays in real photographic stops).</p>
<p><b>Reset</b> works like a tree: <b>group › panel › part › slider</b>. Every Reset sets exactly its own level and everything inside it back to default, and never touches anything above it or beside it.</p>
<ul>
<li><b>Group</b> (e.g. Astro): ↺ Reset next to the group's title on a computer; the <b>Reset</b> button at the end of the group's tools on a phone. Resets every panel and slider in that group, e.g. Astro resets Source data, Clean up, Gradient, Neutralize, Stretch, Levels (all channels) and Color &amp; stars.</li>
<li><b>Panel</b> (e.g. Astro › Stretch): the ↺ Reset in that panel's header (on a phone, in the panel's title bar). Resets only that panel.</li>
<li><b>Part</b>: <i>Reset channel</i> in Curves and Levels, <i>Reset Yellow only</i> in the Color Mixer, <i>Reset Midtones only</i> in Color Grading, and the Reset of one mask or one layer (shown at the end of its tools on a phone).</li>
<li><b>Slider</b>: double-tap its name or value.</li>
</ul>
<p>Levels is one set of settings shown in both Astro and Curves, so resetting either of those groups resets Levels. A mask's Reset clears its parts, brush, options and adjustments but keeps the mask itself; a layer's Reset keeps its position and size. Every Reset can be undone with ↶ in one step. Display-only settings (channel view, grid) have nothing to undo.</p>
<p><b>Histogram</b>: View › Histogram shows or hides it. To place it somewhere else or make it bigger, choose <b>View › Move &amp; resize histogram</b>, drag it, drag the round corner handle to resize, then tap <b>Done</b>. It stays there (moving or zooming the photo never moves it). <b>View › Reset histogram position</b> puts it back in the corner.</p>
<p>Nothing you do changes your original file. Edits are saved automatically on this device and restored the next time you open the same photo. Use <b>File › Save edit file</b> to move an edit to another device.</p>

<h3>★ Favorites</h3>
<p>Your most-used sliders and actions in one place. Add with the ☆ on any slider; reorder or remove with <b>Edit list</b>.</p>

<h3>✦ Auto &amp; Filters</h3>
<p><b>Auto</b> analyses the photo and sets Exposure, Brilliance, Highlights, Shadows, Contrast, Black Point, Vibrance, Warmth and Tint as a starting point, like the iPhone Photos app. Use <b>Strength</b> to tone it down. You can still move every slider yourself on top of Auto.</p>
<p><b>Filters</b>: Vivid, Vivid Warm, Vivid Cool, Dramatic, Dramatic Warm, Dramatic Cool, Mono, Silvertone and Noir, each with a strength slider. <b>Presets</b> apply saved combinations (built-in ones for landscapes, kids, portraits, Milky Way, deep sky, scientific and black &amp; white, plus your own).</p>

<h3>☀ Light</h3>
<p>Exposure (in stops), Brilliance (brightens shadows and recovers highlights in one go), Highlights, Shadows, Contrast, Brightness (midtones), Whites, Blacks and Black Point.</p>

<h3>◑ Color</h3>
<p>Warmth (temperature), Tint, Vibrance (boosts muted colors and protects skin) and Saturation. <b>Color Mixer</b>: pick a color band and change its hue, saturation and luminance (for example, make a sky deeper blue or calm down a red shirt). <b>Color Grading</b>: tint shadows, midtones and highlights separately; Blending and Balance control how they overlap.</p>

<h3>◇ Effects</h3>
<p>Clarity (mid-size local contrast), Definition (fine local contrast, as on iPhone), Texture (fine detail; negative values smooth skin), Dehaze, Vignette with size, and Grain with size.</p>

<h3>〰 Curves &amp; Levels</h3>
<p><b>Curves</b>: tap to add a point, drag to shape, drag a point off the box or double-tap it to remove. Edit RGB together or Red, Green and Blue separately. <b>Levels</b> works like GIMP: black point, midtone (gamma) and white point for RGB and each channel, plus output levels. The histogram shows the image going into Levels; switch on <b>Log</b> to see faint astro data.</p>

<h3>✷ Astro</h3>
<p>For stacked deep-sky and Milky Way images. Work from top to bottom:</p>
<ol>
<li><b>Source data</b>: <i>Linear</i> for stacked data straight from the stacking app (dark image), <i>sRGB</i> for a normal photo. Photo Studio guesses; change it if the image looks wrong.</li>
<li><b>Hot pixel removal</b>: removes single bright or colored pixels.</li>
<li><b>Gradient removal</b>: models the background (light pollution, moon glow, vignetting) and subtracts it. Choose Linear, Quadratic or Cubic. Use Linear or Quadratic when the target fills much of the frame. Hold <b>Show model</b> to see what is being removed.</li>
<li><b>Background neutralization</b>: makes the sky background neutral gray.</li>
<li><b>Stretch</b>: reveals faint objects. <b>Auto-stretch</b> gives a good start; then fine-tune. <i>Levels</i> = GIMP-style black/midtone/white per channel. <i>Arcsinh</i> = strong stretch that keeps star colors. <i>Hyperbolic</i> (generalized hyperbolic stretch) = D sets the amount, b how focused the stretch is, SP the brightness where contrast is added. Turn off <b>Linked</b> to stretch R, G and B separately (removes color casts).</li>
<li><b>Levels</b>: the same GIMP-style tool as in the Curves tab, for R, G, B and combined.</li>
<li><b>Green noise removal (SCNR)</b>: removes the green cast that appears after stretching.</li>
<li><b>Star reduction</b>: shrinks stars so nebulae stand out.</li>
</ol>
<p>Then finish in Light, Color, Effects and Detail like any photo (the Lightroom part). To work only on stars, or only on the background, use a <b>Stars only</b> or <b>Background only</b> mask.</p>

<h3>◎ Masks</h3>
<p>Masks apply adjustments to part of the photo. Tap <b>+ New mask</b> and choose:</p>
<ul>
<li><b>Subject</b>: the on-device AI finds the main subject (person, animal, object). Refine with the brush.</li>
<li><b>Brush</b>: paint where you want the effect. One finger paints; two fingers move and zoom.</li>
<li><b>Linear gradient</b>: drag across the photo; full effect at the start, none at the end (great for skies).</li>
<li><b>Radial gradient</b>: drag out an ellipse; use Feather and Invert.</li>
<li><b>Color range</b> / <b>Luminance range</b>: select by color (tap to pick) or by brightness.</li>
<li><b>Stars only</b> / <b>Background only</b>: for astro images.</li>
</ul>
<p>Combine parts with <b>Add</b>, <b>Subtract</b> and <b>Intersect</b>, for example a linear gradient intersected with a luminance range. Every mask can also be painted (Paint) or erased (Erase) with the brush. Turn on <b>Show overlay</b> to see the mask in red. Up to 8 masks.</p>

<h3>✚ Heal (Clean Up)</h3>
<p>Tap a dust spot, blemish, satellite or small distraction. Photo Studio finds a matching area nearby and blends it in. Drag the solid circle to move the spot, the dashed circle to choose a different source. <b>Heal</b> matches color and brightness; <b>Clone</b> copies exactly.</p>

<h3>⌗ Crop</h3>
<p>Drag the corners or edges, or drag inside to move. Choose an aspect ratio, rotate 90°, flip, straighten (the image zooms automatically so there are no empty corners), and correct vertical or horizontal perspective (converging buildings).</p>

<h3>▲ Detail</h3>
<p>Sharpness, Noise Reduction and Color Noise Reduction. Zoom to 100% to judge them.</p>

<h3>◔ Lens</h3>
<p>Fix colored fringes along the frame edges (red/cyan, blue/yellow), defringe purple/green edges, correct barrel or pincushion distortion, and brighten dark lens corners.</p>

<h3>✎ Markup</h3>
<p>Draw on the photo like in iPhone Photos: <b>Pen</b>, <b>Marker</b> (highlighter), <b>Line</b>, <b>Arrow</b>, <b>Box</b>, <b>Oval</b>, <b>Speech bubble</b> and <b>Text</b>. Choose color, thickness, opacity, filled shapes, and for text the font, size, bold and a background box in <b>Style</b>. Use <b>Select</b> to move an item, drag its blue dot to resize, and tap selected text to edit it.</p>
<p><b>Signatures:</b> <b>Draw</b> one with your finger, <b>Type</b> your name in a script style, or <b>Upload</b> a photo or scan (the white paper is removed automatically). Signatures are kept on this device for every photo. Tap one to add it, then move, resize and set its ink color (black, white, blue…) to suit the photo.</p>
<p>Markup is saved with the edit, can be changed later and is drawn into the exported image at full resolution. Add markup after cropping: it is placed relative to the final frame.</p>

<h3>◈ Layers (image overlay)</h3>
<p>Put another image on top of your photo: a portrait inset, a logo, a second exposure, a moon. Tap <b>Add image</b> (any format Photo Studio opens; PNGs keep their transparency). Drag the image to move it, drag the blue corner dot to resize, and drag the yellow top dot to rotate (it snaps to straight angles).</p>
<ul>
<li><b>Shape:</b> Full, Rectangle, Rounded, Oval, Circle, Heart, Star, or <b>Hand-drawn</b>: draw around the part you want to keep in one stroke. The crop sliders trim each side, and you can add a border.</li>
<li><b>Arrange:</b> opacity, rotation, flip, center, forward/backward, duplicate, delete.</li>
<li><b>Adjust this layer:</b> its own Exposure, Contrast, Highlights, Shadows, Saturation, Warmth and Tint, separate from the main photo.</li>
</ul>
<p>Layers are saved with the edit and exported at full quality (up to 4096 px on the long side per layer).</p>

<h3>⚗ Science</h3>
<p>Tools for scientific images: <b>Pixel inspector</b> (tap to read the original and displayed values), <b>Channel view</b>, <b>False color</b> maps (viridis, inferno, magma, plasma, turbo, cividis, hot, grayscale), <b>Scale bar</b> and <b>Measure</b> (calibrate once against a known length), a grid, an <b>Integrity summary</b> listing every edit that changes content, and an <b>Edit report</b> you can save with your figure.</p>

<h3>⁘ Particles (TEM / STEM / SEM analysis)</h3>
<p>Finds particles, measures them like ImageJ's <i>Analyze Particles</i>, filters them by shape, and gives the average particle size. Work through the numbered steps; the result updates automatically after each change. The image is shown un-cropped and un-rotated in this tab, and all measurements use the original pixel values (your photo edits never change the numbers).</p>
<ol>
<li><b>Scale</b>. <b>Set scale (ImageJ)</b> asks for the same values as ImageJ's Analyze › Set Scale: distance in pixels, known distance and unit. Downsampling later is accounted for automatically. The scale is also read automatically from the file when possible (ImageJ calibration, FEI/Thermo and Zeiss metadata, “pixel size” text). Otherwise tap <b>Draw on scale bar</b> and drag along the bar (it snaps to the bar's ends), then type its length; or <b>Type pixel size</b>; or <b>Load metadata .txt</b> (for microscopes that save a text file next to the image, e.g. Hitachi, JEOL). <b>Save this scale</b> keeps it for the next image from the same microscope and magnification.</li>
<li><b>Prepare</b>.
<ul>
<li><b>Analysis region</b>: tap <b>Draw region</b> and drag a rectangle to leave out the scale bar, text or a frame around the image (like cropping in ImageJ, but nothing is saved). <b>Whole image</b> removes it.</li>
<li><b>Particles are</b>: Auto, Dark (bright-field TEM/STEM) or Bright (dark-field, HAADF-STEM).</li>
<li><b>Steps</b>: add preparation steps in the order you would run them in ImageJ. Each works on the result of the one before, so no intermediate files are needed: <i>Gaussian blur</i> (Process › Filters › Gaussian Blur), <i>Median</i>, <i>Downsample</i> (Image › Scale, averaging; sizes stay correct in nm), <i>Auto contrast</i> (Brightness &amp; Contrast › Auto pressed 1–10 times, then Apply), <i>FFT bandpass</i> (Process › FFT › Bandpass Filter: large and small structure sizes, autoscale, saturate), <i>Subtract background</i> (rolling ball), <i>CLAHE</i> and <i>Invert</i>. Turn a step off with its tick box, change the order with ↑ ↓, remove it with ✕.</li>
<li>Tap the <b>eye</b> on a step to see the image right after that step, like opening an intermediate file in ImageJ. Tap it again to see the final result.</li>
</ul>
Example (a typical ImageJ STEM recipe): Gaussian blur σ 1.5 → Downsample ×0.5 → Auto contrast × 3 → FFT bandpass 100 / 3 px, then watershed in step 4. Save it as a <b>Preset</b> to use the same recipe on every image.</li>
<li><b>Threshold</b>. Global methods with ImageJ's names (Default, Otsu, Huang, Intermodes, IsoData, Li, MaxEntropy, Mean, Minimum, Triangle, Yen) or a manual level. Moving the level slider switches to Manual. <b>Local (adaptive)</b> thresholds (Phansalkar, Sauvola, Niblack, Bernsen, Mean) handle uneven backgrounds. The selected pixels flash in red while you adjust.</li>
<li><b>Clean up &amp; separate</b>. Fill holes, Close/Open/Erode/Dilate (3×3), and <b>watershed</b> to split touching particles (tolerance 0.5 px as in ImageJ; raise it if round particles get cut). Specks below a pixel area are ignored; particles touching the image edge are excluded (they are cut off, so their size is wrong).</li>
<li><b>Shape &amp; size</b>. Choose the particle shape. Each shape sets which outlines count and how the real size is calculated from the 2-D outline:
<ul>
<li><b>Sphere</b>: round (circularity ≥ 0.80, aspect ratio ≤ 1.25, solidity ≥ 0.90). Size = diameter = 2√(Area/π).</li>
<li><b>Cube</b>: square outline (circularity 0.65–0.88). Edge = √Area.</li>
<li><b>Tetrahedron</b>: triangular outline (circularity 0.45–0.70). Edge = √(4·Area/√3).</li>
<li><b>Octahedron</b>: square outline (edge = √Area) or hexagon (edge = √(2·Area/√3)), chosen by circularity.</li>
<li><b>Rod / wire</b>: aspect ratio ≥ 2. Length = Feret; width = MinFeret.</li>
<li><b>Hex plate</b>: hexagon lying flat. Width (corner to corner) = 2√(2·Area/(3√3)).</li>
<li><b>Any shape</b> (no filter) and <b>Custom</b> (your own limits and size measure).</li>
</ul>
Change the limits with the sliders, and add size limits (diameter) or <b>area limits</b> (like the “Size” field of ImageJ's Analyze Particles, in nm²) to drop noise or aggregates. Excluded particles are outlined in red; tap one to see why.</li>
<li><b>Correct by hand</b>. <b>Include / exclude</b>: tap a particle. <b>Split</b>: draw a line across two touching particles. <b>Add outline</b>: draw around a particle that was missed. Corrections are kept with the edit and can be undone.</li>
<li><b>Results</b>. A summary (N, mean ± SD, SEM, median, min, max, dispersity), a histogram with <b>Gaussian</b> and <b>log-normal</b> fits, and the full per-particle table with ImageJ's columns: Area, Perimeter, ECD, Feret, MinFeret, FeretAngle, Major, Minor, Angle, Circularity, AR, Round, Solidity, centroid, bounding box, gray values, plus nearest-neighbour distance and edge-to-edge gap. The <b>Summary</b> has the same columns as ImageJ's “Summarize” (Count, Total Area, Average Size, %Area, Mean, Perim., Major, Minor, Angle, Circ., Solidity, Feret, MinFeret, AR, Round) plus the shape-based size. Save the results as <b>CSV</b> (Excel, MATLAB), the summary as CSV, the outlines as an <b>ImageJ ROI set (.zip)</b> that opens in ImageJ's ROI Manager, the <b>image with numbered outlines</b>, or a <b>report</b> listing every setting so the analysis can be repeated.</li>
</ol>
<p><b>Presets</b>: once an analysis works well for a sample, tap <b>Save current settings…</b> and give it a name (for example “CdSe tetrahedra – Hitachi HT7700 – 100kx”). A preset keeps particle polarity, preparation, threshold, clean-up and watershed, speck size, edge exclusion, shape and its limits, size limits and units. Tick <b>Include the scale</b> only when the instrument and magnification are always the same. Hand corrections are never saved in a preset, because they belong to one image. For the next image, choose the preset under <b>Apply a saved preset</b> and the analysis reruns (Undo goes back). <b>Manage…</b> lets you apply, delete, <b>Export</b> a preset as a small file and <b>Import</b> it on another computer or phone, or share it with lab mates so everyone analyzes the same way.</p>
<p><b>Dataset</b>: reliable statistics need a few hundred particles, usually from several images (same magnification, different areas). Tap <b>Add to dataset</b> after each image (each keeps its own scale), then open <b>Dataset…</b> for the combined N, mean ± SD and histogram, a <b>summary table with one row per image</b> plus an “All images” row (<i>Save summaries CSV</i>, opens in Excel), and one CSV with every particle.</p>
<p><b>HRTEM tools</b>: <b>FFT</b>, drag a square over lattice fringes, then tap a spot in the FFT to read its d-spacing in nm and Å (the strongest spots are listed automatically, refined to sub-pixel accuracy). <b>Line profile</b>: draw a line across fringes; the main period is found automatically, or tap the plot twice and enter how many fringes lie between the cursors.</p>
<p>Definitions follow ImageJ: Circularity = 4π·Area/Perimeter² (1 = perfect circle), AR = Major/Minor, Round = 4·Area/(π·Major²), Solidity = Area/Convex area, ECD = 2√(Area/π).</p>

<h3>Export</h3>
<p>JPEG (choose quality), 16-bit TIFF (best for printing or further editing) or PNG. Full size or smaller. Choose whether to keep camera details, and whether to keep the location (off by default). Optional watermark, scale bar and edit report.</p>
<p><b>On iPhone</b>: tap <b>Save to Photos</b> at the top of the Export panel. When the image is ready, tap <b>Save to Photos</b> again, then <b>Save Image</b> in the share sheet. The photo goes into the Photos app as a new picture; your original stays untouched. Photos files it by the date it was taken, so an older photo appears at that date (also listed under <i>Recently Saved</i>). 16-bit TIFF is better kept with <b>Save to Files</b>. On Android, choose your gallery or Google Photos in the share sheet.</p>

<h3>Batch, copy &amp; paste, snapshots, presets</h3>
<p><b>Edit › Copy edits</b> and <b>Paste edits</b> move chosen groups of settings between photos. <b>File › Batch export</b> applies the current edits to many photos and exports them all. <b>Edit › Snapshots</b> stores versions of an edit (e.g. "subtle" and "punchy") to compare and restore. <b>Edit › Presets</b> manages presets, including import and export.</p>
` },
  quick: { title: 'Quick Start', html: `
<ol class="big">
<li><b>Open</b> a photo: tap <b>Open photo</b> (or drag a file into the window). JPEG, Sony RAW (.ARW) and most other RAW files, TIFF (8, 16 or 32-bit), PNG, FITS and iPhone HEIC photos all work, on every device.</li>
<li>Tap <b>✦ Auto</b> for a quick starting point, or go straight to <b>☀ Light</b>.</li>
<li>Adjust light, then color. Press and hold <b>Compare</b> to see the original.</li>
<li>Use <b>◎ Masks</b> for the sky, the subject or a face; <b>✚ Heal</b> for dust and blemishes.</li>
<li>Tap <b>Export</b> and save. On iPhone, use <b>Save to Photos</b>.</li>
</ol>
<h3>Astrophotography in 6 steps</h3>
<ol class="big">
<li>Open your stacked TIFF or FITS. In <b>✷ Astro</b>, check that Source data is <i>Linear</i>.</li>
<li>Hot pixel removal → 40–60.</li>
<li><b>Remove gradient</b> (Quadratic), then <b>Neutralize</b>.</li>
<li><b>Auto-stretch</b> (try Arcsinh or Hyperbolic), then fine-tune with Levels per channel.</li>
<li>SCNR to remove green, Star reduction to taste.</li>
<li>Finish with Light, Color (Vibrance), Effects (Clarity, Dehaze), Detail (Noise Reduction) and Export.</li>
</ol>
<h3>TEM particle size in 6 steps</h3>
<ol class="big">
<li>Open the TEM/STEM TIFF and tap <b>⁘ Particles</b>. Check the <b>Scale</b> (read from the file, or draw on the scale bar).</li>
<li>Set <b>Particles are</b> Dark (bright-field) or Bright (HAADF). Turn on background subtraction if the illumination is uneven.</li>
<li>Check the <b>Threshold</b> (red overlay). Try Default, Otsu or Li.</li>
<li>Turn on <b>watershed</b> if particles touch.</li>
<li>Pick the <b>Shape</b> (Sphere, Cube, Tetrahedron…). Or apply a saved <b>Preset</b> in one tap. Excluded outlines turn red; fix any mistakes in <b>Correct</b>.</li>
<li>Open <b>Results</b>, then <b>Add to dataset</b>. Repeat for more images and save the dataset as CSV.</li>
</ol>
<h3>Install on your phone</h3>
<p><b>iPhone</b>: open the web address in <b>Safari</b> › Share button › <b>Add to Home Screen</b>. <b>Android</b>: open in <b>Chrome</b> › ⋮ menu › <b>Install app</b> / <b>Add to Home screen</b>. After the first visit it also works offline.</p>
` },
  built: { title: 'How It Was Built', html: `
<p>Photo Studio is a web app written in plain JavaScript. The same files run on the desktop (opened by a small Python launcher) and on phones (as an installable web app). That is why both versions are identical.</p>
<ul>
<li><b>Editing engine</b>: WebGL2 shaders on your graphics chip. Every adjustment is recalculated live from the untouched original in 16-bit floating point. That keeps sliders smooth and avoids banding when stretching astro data.</li>
<li><b>RAW decoding</b>: LibRaw (the library behind many RAW converters), compiled to WebAssembly, with your camera's own white balance and color matrix.</li>
<li><b>HEIC</b>: libheif compiled to WebAssembly, used when the browser cannot decode HEIC itself (Chrome, Edge, Firefox).</li>
<li><b>TIFF and FITS</b>: Photo Studio's own decoders (8/16/32-bit integer and floating point; uncompressed, LZW, ZIP and PackBits).</li>
<li><b>Subject masks</b>: the U²-Net (small) model, run on your device with ONNX Runtime Web. Mask edges are refined with a guided filter.</li>
<li><b>Astro tools</b>: robust statistics (median and MAD) for auto-stretch; polynomial background fitting with outlier rejection for gradient removal; arcsinh and generalized hyperbolic stretch functions.</li>
<li><b>Particle analysis</b>: Photo Studio's own implementation of ImageJ's methods, run in a background thread. It includes the AutoThresholder methods, a rolling-ball (paraboloid) background, CLAHE, local thresholds, binary morphology, an exact Euclidean distance map with a marker-based watershed, traced-outline perimeter, convex-hull Feret diameters and the area-preserving ellipse. It was checked against images with known particle sizes and against scikit-image (areas, centroids and gray values identical).</li>
<li><b>Export</b>: rendered in tiles so full-size images work even on a phone; JPEG encoded with jpeg-js, 16-bit TIFF written with ZIP compression; EXIF written by Photo Studio.</li>
<li><b>Desktop launcher</b>: Python's standard library only (no packages to install). It serves the app locally and opens it in its own window using Chrome or Edge.</li>
</ul>
<p>Designed by Md Moinul Islam; programmed with the help of Claude (Anthropic).</p>
` },
  shortcuts: { title: 'Keyboard Shortcuts', html: `
<table class="kbd">
<tr><td>Ctrl/⌘ + O</td><td>Open photo</td></tr>
<tr><td>Ctrl/⌘ + E</td><td>Export</td></tr>
<tr><td>Ctrl/⌘ + Z</td><td>Undo</td></tr>
<tr><td>Ctrl/⌘ + Shift + Z, Ctrl + Y</td><td>Redo</td></tr>
<tr><td>Ctrl/⌘ + Shift + C / V</td><td>Copy / paste edits</td></tr>
<tr><td>\\ (hold)</td><td>Show original (compare)</td></tr>
<tr><td>0 / 1</td><td>Fit / 100% zoom</td></tr>
<tr><td>+ / −</td><td>Zoom in / out</td></tr>
<tr><td>H</td><td>Show or hide histogram</td></tr>
<tr><td>J</td><td>Clipping warnings</td></tr>
<tr><td>N</td><td>Night mode (red screen)</td></tr>
<tr><td>A</td><td>Auto on/off</td></tr>
<tr><td>[ / ]</td><td>Brush or heal size smaller / larger</td></tr>
<tr><td>Delete</td><td>Delete selected heal spot or mask</td></tr>
<tr><td>Esc</td><td>Close dialog / stop current tool</td></tr>
</table>` },
  trouble: { title: 'Troubleshooting', html: `
<h3>The app window does not open (desktop)</h3>
<p>Install Python 3 from python.org (on Windows tick “Add python.exe to PATH”), then double-click the launcher again. Photo Studio opens in Chrome or Edge as its own window; if neither is installed, it opens in your default browser.</p>
<h3>“RAW support is still starting up”</h3>
<p>The phone version needs one reload after the very first visit to switch on RAW decoding. Reload the page (pull down in Safari) and open the file again.</p>
<h3>RAW file will not open</h3>
<p>Make sure it is the original file (from the Files app or a card reader), not a version converted by the Photos app. Very new cameras may not yet be supported by LibRaw; your Sony a6700 is supported.</p>
<h3>My stacked image looks completely black or washed out</h3>
<p>In the Astro tab, switch <b>Source data</b> between Linear and sRGB, then press <b>Auto-stretch</b>.</p>
<h3>The phone runs out of memory or reloads</h3>
<p>Close other browser tabs and apps. Very large images (over about 60 megapixels) are reduced automatically on phones.</p>
<h3>Sliders feel slow</h3>
<p>Noise Reduction, Sharpness, Texture and star tools do the most work. Leave them for last. The preview is drawn at lower resolution while you drag and sharpened when you let go.</p>
<h3>Export on iPhone does nothing</h3>
<p>After the export finishes, tap <b>Save / Share</b>, then <b>Save Image</b> or <b>Save to Files</b>.</p>
<h3>Particles: “0 of 1 particles” (one huge particle)</h3>
<p>The image probably has a bright frame or box (common in screenshots and exported views). Draw an <b>Analysis region</b> inside the frame. Fill holes no longer fills very large enclosed areas, so this is now rare.</p>
<h3>A large TIFF looks soft</h3>
<p>Fixed in this version: zoomed-out views are now sampled like a high-quality downscale. Zoom to 100 % to see every pixel; for grayscale images and in the Particles tab, pixels show as sharp squares when zoomed in (View › Sharp pixels when zoomed in).</p>
<h3>Particles: everything (or nothing) is detected</h3>
<p>Check <b>Particles are</b> (Dark for bright-field, Bright for HAADF/dark-field). Try another threshold method (Otsu or Li are good starting points), or turn on background subtraction for uneven illumination. A burned-in scale bar or text can be picked up as a particle; the shape filter usually excludes it, or exclude it by hand.</p>
<h3>Particles: round particles are cut in two</h3>
<p>Raise the watershed tolerance (e.g. 1–2 px) or turn watershed off and split only the touching pairs with the <b>Split</b> tool.</p>
<h3>Particles: no scale was found in my TIFF</h3>
<p>Many microscopes keep the pixel size in a separate text file; use <b>Load metadata .txt</b>. Otherwise draw along the scale bar. Save the scale per microscope and magnification so you only do it once.</p>
<h3>Subject detection picked the wrong thing</h3>
<p>Use the brush (Paint / Erase) to fix it, or add a Radial gradient with Intersect to limit the area.</p>
<h3>My edits disappeared</h3>
<p>Edits are stored in this browser on this device. Clearing browser data removes them. Use <b>File › Save edit file</b> for a permanent copy.</p>
` },
  limits: { title: 'Limitations', html: `
<ul>
<li>Subject detection uses a small model so it runs on a phone. Fine hair and fur edges are softer than in Lightroom; refine with the brush. There is no Select Sky yet; use a Linear gradient plus Color or Luminance range.</li>
<li>Heal works on circular spots. Long satellite trails need several spots. There is no AI object removal for large objects.</li>
<li>Noise reduction is classic (edge-preserving), not AI denoise.</li>
<li>Lens corrections are manual; there are no automatic lens profiles.</li>
<li>Photo Studio does not stack images; use your stacking app first. FITS files compressed with fpack (.fz) and BigTIFF are not supported.</li>
<li>The generalized hyperbolic stretch is a simplified version (D, b, SP and black point; no highlight protection).</li>
<li>Color is processed in sRGB; there is no wide-gamut export or ICC profile handling. JPEG/TIFF exports are sRGB.</li>
<li>PNG export is limited to about 16 megapixels on iPhone; use JPEG or TIFF for larger images.</li>
<li>Very large files are reduced to fit the device's graphics memory (desktop: up to 16,384 px per side; phone: about 60 megapixels).</li>
<li>Edits are saved per device. Use edit files to move them.</li>
<li>Layer images are limited to 4096 px on the long side. Their adjustments are simpler than the main photo's (no masks or local tools on a layer).</li>
<li>Markup and layers are placed relative to the final (cropped) frame; crop first, then add them.</li>
<li>Particle analysis works on gray values (color images are averaged to gray). Gatan DM3/DM4 files cannot be opened; export them as TIFF. Very large images (above about 60 MP on phones) are reduced, and the scale is corrected for that automatically.</li>
<li>Particle sizes come from 2-D projections. The shape presets assume the particle lies in a typical orientation (a cube on a face, a plate flat); tilted particles are best excluded with the shape limits or by hand.</li>
<li>Results tables show up to 3000 rows on screen; the CSV always contains every particle.</li>
<li>Typed signatures use the script fonts installed on your device, so the same name can look different on Windows and on a Mac or iPhone. Once saved, a signature is an image and looks the same everywhere.</li>
</ul>` },
  privacy: { title: 'Privacy & Safety', html: `
<ul>
<li><b>Your photos never leave your device.</b> All decoding, editing, AI subject detection and exporting happen locally in the browser (or in the desktop window). Nothing is uploaded; there are no accounts, analytics or ads.</li>
<li>The desktop launcher runs a tiny web server that only listens on your own computer (127.0.0.1), not on the network. It stops when you close the window.</li>
<li>Edits, favorites and presets are stored in this browser's local storage on your device.</li>
<li><b>Location</b>: exports remove GPS location unless you choose to keep it. That protects home addresses and dark-sky sites when sharing.</li>
<li>Your original files are never modified. Exports are new files.</li>
<li><b>Particle analysis</b> never changes pixel values; the prepared image is only used to find the particles, and the report records every setting.</li>
<li><b>Scientific images</b>: the Integrity summary and Edit report list every operation. Many journals do not allow local edits (masks, heal, AI) on data figures. Check your journal's image policy.</li>
<li>Night mode dims the screen and turns it red to protect your night vision in the field. Don't use the phone while driving to a site.</li>
</ul>` },
  about: { title: 'About Photo Studio', html: `
<div class="about">
<img src="icons/icon-192.png" width="96" height="96" alt="">
<h2>Photo Studio</h2>
<p>Version ${APP_VERSION}</p>
<p>A focused photo editor for DSLR/mirrorless post-processing, astrophotography, landscapes, kids and family photos, and scientific images, on desktop and phone.</p>
<p><b>Created by Md Moinul Islam</b><br>Built with the help of Claude (Anthropic).</p>
<p class="small">Uses LibRaw (LGPL 2.1 / CDDL 1.0) via libraw-wasm (ISC), ONNX Runtime Web (MIT), U²-Net by Xuebin Qin et al. (Apache 2.0), jpeg-js (BSD-3-Clause), libheif via libheif-js (LGPL 3.0) and matplotlib color maps (PSF/BSD; viridis family CC0). License texts are in the LICENSES (licenses) folder.</p>
</div>` },
};
