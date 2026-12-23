<p align="center"><img src="docs/logo.png" width="72" alt=""></p>

<h1 align="center">LUTrep</h1>

<p align="center">Copy the colour grade of any film still or frame onto your own footage or photos.<br>
Free and open source. Panels for <b>DaVinci Resolve Studio</b> and <b>Premiere Pro</b>, plus a <b>web version</b> that makes LUTs for any editor and grades photos at full resolution.</p>

<p align="center">
  <a href="https://luhcurry.github.io/LUTrep/"><b>Try the web version →</b></a> ·
  <a href="https://luhcurry.github.io/LUTrep/#photo">Photo mode</a> ·
  <a href="../../releases/latest">Download</a>
</p>

---

## What it does

Give LUTrep a screenshot of a look you like (or pick a ready-made look) and a frame of your footage. It builds a grade that matches, shows you a before/after preview, and lets you adjust it with a few sliders. It then applies the grade to your clip, or exports it as a `.cube` LUT.

- Works with normal footage (phones, Rec.709), **camera RAW photos**, and **15 camera log profiles**: Sony S-Log3, Panasonic V-Log, Canon C-Log2/3, ARRI LogC3/4, Fujifilm F-Log/F-Log2, Nikon N-Log, Apple Log, DJI D-Log, Blackmagic Film Gen 5, RED Log3G10 and DaVinci Intermediate.
- **Single or Multi reference.** Use one still, or combine 2–6 stills from the same film or photographer for a more reliable match.
- **Looks instead of a reference.** Pick one of 16 colour templates (teal and orange, warm film fade, golden hour, moody green, neon night, bleach bypass, black and white and more), each previewed on your own frame. Edit its colour palette, pull a palette from any image, and save your own looks.
- **One LUT for a whole video.** Add frames from several shots and LUTrep builds one LUT that fits them all; click a frame to preview that shot. In the panels you can grab the frame at the playhead or let LUTrep pick frames across your timeline, skipping fades and titles. In the web version, add stills exported from your editor.
- **Even out shots** (Resolve and Premiere). When your frames come from different clips, LUTrep evens out their exposure and white balance before the shared LUT, so one LUT fits shots that drifted. In Resolve each clip gets its own correction on node 1 (as an editable CDL) with the LUT on top; in Premiere each clip gets its own LUT with its correction built in.
- **Automatic camera profile** (Resolve and Premiere). LUTrep reads the clip's metadata and picks the matching log profile, and tells you when a frame looks like log footage but no profile is set.
- Shows a **quality report** with every grade: how much closer your colours got to the reference, plus warnings about banding risk, hue jumps or clipping.
- Exports 33-point or 65-point `.cube` LUTs.
- Ignores letterbox bars in film screenshots.
- Protects skin tones so faces don't pick up strange colours. In the web version and Resolve, **Detect people** finds the actual skin (with Google's MediaPipe model, on your device), so an orange wall isn't mistaken for skin, and *Focus on people* makes the match care more about the people than the background.
- Runs locally. Your images never leave your computer.

## Which version do I need?

| You edit in… | Use | What you get |
|---|---|---|
| **DaVinci Resolve Studio** | [Resolve panel](apps/resolve/README.md) | Grabs the frame and applies the grade to node 1 in one click |
| **Premiere Pro 25.6+** | [Premiere panel](apps/premiere/README.md) | Grabs the frame at the playhead, saves the look into Lumetri (auto-apply is experimental) |
| **Anything else**: Final Cut Pro, CapCut, After Effects, free Resolve, Vegas… | [Web version](https://luhcurry.github.io/LUTrep/) | Load a still, download a `.cube` LUT |
| **Photos**: Lightroom, Camera Raw, Photoshop, Affinity Photo, darktable, Capture One | [Web version, Photo mode](https://luhcurry.github.io/LUTrep/#photo) | Opens camera RAW, JPEG and PNG. Gives a graded full-resolution photo (JPEG, PNG or 16-bit TIFF), an sRGB `.cube` LUT, or a Lightroom/Camera Raw profile (`.xmp`). See the [photo guide](docs/photo.md) |

**[Download the panels →](https://luhcurry.github.io/LUTrep/download.html)** One installer for Mac (Apple silicon and Intel) and one for Windows. Each lets you choose Resolve, Premiere or both. They aren't signed yet, so the first time you open one you'll see a security prompt; the [install guide](docs/install.md) shows the one-time steps. Manual packages are on the [Releases page](../../releases/latest).

### Loading the LUT from the web version

- **Premiere Pro:** Lumetri Color → Creative → Look → Browse…
- **Final Cut Pro:** Effects → Custom LUT → choose the file
- **CapCut (desktop):** Adjust → LUT → Import
- **After Effects:** Effect → Utility → Apply Color LUT
- **DaVinci Resolve (free):** Color page → right-click a node → LUT, after copying the file into Resolve's LUT folder

If your footage is log, pick its profile in LUTrep and turn off your editor's own log conversion for that clip, so the conversion isn't applied twice.

For photo editors, use **Photo mode**: its LUTs are built for sRGB images. It can also save the look as a **Lightroom / Camera Raw profile** (`.xmp`). Step-by-step guides for Lightroom, Camera Raw, Photoshop, Affinity Photo, darktable and Capture One are in [docs/photo.md](docs/photo.md).

## How it works

LUTrep has two engines. **New** (the default since 1.4) is described here; **Classic** (1.3 and earlier) is still available under *Output → Engine*.

1. **Camera conversion.** Log footage is decoded with the manufacturer's published curve and gamut, then mapped to Rec.709 with a filmic tone curve.
2. **Footage frames.** With frames from several shots, LUTrep samples each one equally and fits a single grade to all of them, so the LUT suits the whole edit rather than one moment. With *Even out shots*, it first measures each clip's brightness and colour cast in scene-linear light, sets a common target (the median of the clips), and gives each clip a gain (a CDL slope for Rec.709 footage, an offset for log footage) that brings it there. The LUT is then fitted to the evened-out frames. On LUTrep's test set, four drifting shots of one scene end up 15% closer to the graded original with balancing (error 5.25 vs 6.21).
3. **References.** A look (template) is a small palette of colours with dominant and accent roles; LUTrep turns it into a cloud of colours to match, the same way it uses a reference still. In Multi mode, each still is measured on its own and LUTrep keeps what they agree on: for every statistic (tone points, neutral tints, saturation) it takes the weighted median across the stills, so one odd still can't pull the look. A still whose look clearly differs from the rest is flagged.
4. **Tone match** in the perceptual [Oklab](https://bottosson.github.io/posts/oklab/) colour space. With *Different scene*, LUTrep copies how far the reference's black point, white point and mid-tones sit from typical footage, not from your frame, so a dark night scene doesn't darken a daytime clip. With *Same scene*, it copies the reference's tones directly.
5. **Colour match.** Shadows, mid-tones and highlights get the reference's tint and saturation. *Copy palette* adds a full colour transfer in two steps: a linear (Monge–Kantorovich) transfer per tonal zone, then **sliced optimal transport** for what a linear transfer can't do, such as moving greens to teal while leaving skin alone. The transport is smoothed into a colour field, large moves (more likely content than grade) are damped, and colours your footage doesn't contain are left alone.
6. **Safety.** Skin protection, a soft highlight shoulder, soft gamut compression and a strength control keep the result usable. With *Detect people* on, skin protection uses the colour range of the skin actually found in your footage (and gently moves it towards the reference's skin tone when the reference shows people), and *Focus on people* counts people up to 4× as much as the rest of the picture, when both your footage and the reference contain people.
7. **Bake and check.** Everything is baked into a 33- or 65-point 3D LUT. Any tone reversals (a brighter input giving a darker output, the main cause of banding) are repaired, and the LUT is checked for banding risk, hue jumps and clipping in the colours your footage actually contains.

All of this lives in [`core/lutrep-core.js`](core/lutrep-core.js), a single dependency-free file shared by every version.

## Limitations

- **A single still can't fully tell the grade apart from what's in the picture.** A reference full of red cars and blue sky looks "red and blue" partly because of its content. Using several stills (Multi mode) helps a lot, because what they share is the grade and what differs is content. The *Match type* slider also helps: leave it near *Different scene* when copying a film look, and move it to *Same scene* only when the reference shows the same place and light. On LUTrep's test set, same-scene matches recover the grade very closely and three references beat no grade by a clear margin. With **one** reference from a different scene, the result is a convincing starting point but on average not closer to the true grade than leaving the clip alone, so expect to adjust it.
- **Graphic or cartoon references** with a few flat colours match less well than photographic ones.
- **People detection isn't in the Premiere panel yet.** It needs a native (C++) add-on, which Premiere supports from version 26.2. Premiere uses colour-based skin protection until then.
- **Even out shots in Resolve assumes the default (not colour-managed) setup**, where node corrections work on the camera's own values. With Resolve Color Management or ACES on, the corrections still even the shots out, but less precisely.
- **The Premiere auto-apply is experimental**, because Adobe hasn't documented setting a Lumetri LUT from a plugin. The LUT is always saved, so you can apply it by hand.
- The panels are new. Please [open an issue](../../issues) if something doesn't work in your version of Resolve or Premiere.

## Project layout

```
core/            matching engine + camera log tables (shared by everything)
apps/web/        web version (also the Resolve panel's UI)
apps/resolve/    DaVinci Resolve Studio Workflow Integration plugin + manual install scripts
apps/premiere/   Premiere Pro UXP plugin
installers/      Mac .pkg/.dmg and Windows Inno Setup installer sources (built in CI)
tests/           unit tests (node --test) and small public-domain/CC0 fixtures
tools/           build scripts, installer build/test scripts and the camera-profile generator
```

## Development

Requires Node 18+. No npm dependencies.

```bash
npm test          # run the tests (including the test set)
npm run bench     # print the test-set scores
npm run build     # build everything into dist/
npm run serve     # build, then serve the web version at http://localhost:8080
```

**Test set:** [`tests/bench`](tests/bench) applies four known looks to four photos and measures how closely LUTrep recovers them (same scene, one reference from a different scene, and three references). `npm test` fails if a change makes any score worse than [`tests/bench/baseline.json`](tests/bench/baseline.json). After an intended improvement, run `npm run bench -- --write` and commit the new baseline.

`core/profiles.js` is generated from [colour-science](https://www.colour-science.org/): `pip install colour-science && python3 tools/gen_profiles.py core/profiles.js`.

**Releasing:** bump `version` in `package.json`, add a `## <version>` section to [CHANGELOG.md](CHANGELOG.md), and push to `main`. Then on GitHub go to Releases → Draft a new release, create the matching tag (for example `v1.2.1`), leave the description empty and publish. GitHub Actions runs the tests, builds the Resolve zip and Premiere `.ccx`, attaches them, and fills in the release notes from the changelog. Every push to `main` redeploys the web version to GitHub Pages.

## Credits

**Libraries bundled with LUTrep**
- [LibRaw](https://www.libraw.org/) via [libraw-wasm](https://github.com/ybouane/libraw-wasm) opens camera RAW files in the web version (LGPL 2.1 / CDDL 1.0).
- [tiny-inflate](https://github.com/foliojs/tiny-inflate) and the [jpeg-js](https://github.com/jpeg-js/jpeg-js) decoder (itself based on Mozilla's [pdf.js](https://github.com/mozilla/pdf.js)) decode images in the Premiere panel. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

**Downloaded when LUTrep is built** (not stored in this repository)
- [MediaPipe](https://github.com/google-ai-edge/mediapipe) Tasks Vision runtime and the selfie multiclass segmentation model by Google, for people detection in the web version and Resolve panel (Apache 2.0).

**Colour**
- [Oklab](https://bottosson.github.io/posts/oklab/) colour space by Björn Ottosson.
- Camera log curves and gamuts derived with [colour-science](https://www.colour-science.org/).

**Tools used to build and ship LUTrep**
- [Node.js](https://nodejs.org/) for the build and tests; [Python](https://www.python.org/) with colour-science to generate the camera profiles.
- [GitHub Actions](https://github.com/features/actions) and [GitHub Pages](https://pages.github.com/) for testing, releases and the web version.
- [Inno Setup](https://jrsoftware.org/isinfo.php) for the Windows installer, installed in CI with [Chocolatey](https://chocolatey.org/); Apple's `pkgbuild`, `productbuild` and `hdiutil` for the Mac installer.
- Adobe's UXP and Unified Plugin Installer Agent for the Premiere panel; Blackmagic Design's Workflow Integration SDK for the Resolve panel.
- [Playwright](https://playwright.dev/) for checking the interface during development.

LUTrep isn't affiliated with Blackmagic Design, Adobe, or any LUT or plugin vendor.

## License

[MIT](LICENSE)
