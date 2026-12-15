// Help menu content.
import { APP_VERSION } from './settings.js';

export const HELP = {
  manual: { title: 'User Manual', html: `
<h3>The screen</h3>
<p>Your photo fills the middle. On a computer the tools sit in a panel on the right. On a phone they sit in one bar at the bottom, like the iPhone Photos app. The tools are identical on both.</p>
<p><b>Phone bottom bar:</b> tap a group (for example <b>Light</b>) and it pins to the left while its tools fill the bar. Each tool is a round dial showing its value. Tap a dial (for example <b>Exposure</b>) and it pins next to Light; drag the ruler on the right to change it. The dial fills in yellow and the value appears over the photo. Double-tap the ruler, or tap ↺, to reset. Tap a pinned icon to go back one step. Bigger tools (Curves, Levels, Mixer, mask parts…) open in a small panel that floats over the photo, so the photo keeps its size. Use ⌄ to fold the panel away and see the whole image.</p>
<p> At the top: <b>Undo</b>, <b>Redo</b>, <b>Compare</b> (press and hold to see the original), and <b>Export</b>.</p>
<p><b>Zoom</b>: pinch or use the mouse wheel. <b>Double-tap</b> (double-click) switches between fit and 100%. Drag to move around when zoomed in.</p>
<p><b>Sliders</b>: drag to adjust. <b>Double-tap a slider's name</b> to reset it. Tap the ☆ next to a slider to add it to <b>Favorites</b>.</p>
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

<h3>Export</h3>
<p>JPEG (choose quality), 16-bit TIFF (best for printing or further editing) or PNG. Full size or smaller. Choose whether to keep camera details, and whether to keep the location (off by default). Optional watermark, scale bar and edit report. On iPhone, tap <b>Save / Share</b> and choose <b>Save Image</b> (Photos) or <b>Save to Files</b>.</p>

<h3>Batch, copy &amp; paste, snapshots, presets</h3>
<p><b>Edit › Copy edits</b> and <b>Paste edits</b> move chosen groups of settings between photos. <b>File › Batch export</b> applies the current edits to many photos and exports them all. <b>Edit › Snapshots</b> stores versions of an edit (e.g. "subtle" and "punchy") to compare and restore. <b>Edit › Presets</b> manages presets, including import and export.</p>
` },
  quick: { title: 'Quick Start', html: `
<ol class="big">
<li><b>Open</b> a photo: tap <b>Open photo</b> (or drag a file into the window). JPEG, Sony RAW (.ARW) and most other RAW files, TIFF (8, 16 or 32-bit), PNG, FITS and iPhone HEIC photos all work, on every device.</li>
<li>Tap <b>✦ Auto</b> for a quick starting point, or go straight to <b>☀ Light</b>.</li>
<li>Adjust light, then color. Press and hold <b>Compare</b> to see the original.</li>
<li>Use <b>◎ Masks</b> for the sky, the subject or a face; <b>✚ Heal</b> for dust and blemishes.</li>
<li>Tap <b>Export</b> and save.</li>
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
<li>Typed signatures use the script fonts installed on your device, so the same name can look different on Windows and on a Mac or iPhone. Once saved, a signature is an image and looks the same everywhere.</li>
</ul>` },
  privacy: { title: 'Privacy & Safety', html: `
<ul>
<li><b>Your photos never leave your device.</b> All decoding, editing, AI subject detection and exporting happen locally in the browser (or in the desktop window). Nothing is uploaded; there are no accounts, analytics or ads.</li>
<li>The desktop launcher runs a tiny web server that only listens on your own computer (127.0.0.1), not on the network. It stops when you close the window.</li>
<li>Edits, favorites and presets are stored in this browser's local storage on your device.</li>
<li><b>Location</b>: exports remove GPS location unless you choose to keep it. That protects home addresses and dark-sky sites when sharing.</li>
<li>Your original files are never modified. Exports are new files.</li>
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
