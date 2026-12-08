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

Give LUTrep a screenshot of a look you like and a frame of your footage. It builds a grade that matches, shows you a before/after preview, and lets you adjust it with a few sliders. It then applies the grade to your clip, or exports it as a `.cube` LUT.

- Works with normal footage (phones, Rec.709), **camera RAW photos**, and **15 camera log profiles**: Sony S-Log3, Panasonic V-Log, Canon C-Log2/3, ARRI LogC3/4, Fujifilm F-Log/F-Log2, Nikon N-Log, Apple Log, DJI D-Log, Blackmagic Film Gen 5, RED Log3G10 and DaVinci Intermediate.
- **Single or Multi reference.** Use one still, or combine 2–6 stills from the same film or photographer for a more reliable match.
- Shows a **quality report** with every grade: how much closer your colours got to the reference, plus warnings about banding risk, hue jumps or clipping.
- Exports 33-point or 65-point `.cube` LUTs.
- Ignores letterbox bars in film screenshots.
- Protects skin tones so faces don't pick up strange colours.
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
2. **References.** In Multi mode, each still is measured on its own and LUTrep keeps what they agree on: for every statistic (tone points, neutral tints, saturation) it takes the weighted median across the stills, so one odd still can't pull the look. A still whose look clearly differs from the rest is flagged.
3. **Tone match** in the perceptual [Oklab](https://bottosson.github.io/posts/oklab/) colour space. With *Different scene*, LUTrep copies how far the reference's black point, white point and mid-tones sit from typical footage, not from your frame, so a dark night scene doesn't darken a daytime clip. With *Same scene*, it copies the reference's tones directly.
4. **Colour match.** Shadows, mid-tones and highlights get the reference's tint and saturation. *Copy palette* adds a full colour transfer in two steps: a linear (Monge–Kantorovich) transfer per tonal zone, then **sliced optimal transport** for what a linear transfer can't do, such as moving greens to teal while leaving skin alone. The transport is smoothed into a colour field, large moves (more likely content than grade) are damped, and colours your footage doesn't contain are left alone.
5. **Safety.** Skin protection, a soft highlight shoulder, soft gamut compression and a strength control keep the result usable.
6. **Bake and check.** Everything is baked into a 33- or 65-point 3D LUT. Any tone reversals (a brighter input giving a darker output, the main cause of banding) are repaired, and the LUT is checked for banding risk, hue jumps and clipping in the colours your footage actually contains.

All of this lives in [`core/lutrep-core.js`](core/lutrep-core.js), a single dependency-free file shared by every version.

## Limitations

- **A single still can't fully tell the grade apart from what's in the picture.** A reference full of red cars and blue sky looks "red and blue" partly because of its content. Using several stills (Multi mode) helps a lot, because what they share is the grade and what differs is content. The *Match type* slider also helps: leave it near *Different scene* when copying a film look, and move it to *Same scene* only when the reference shows the same place and light. On LUTrep's test set, same-scene matches recover the grade very closely and three references beat no grade by a clear margin. With **one** reference from a different scene, the result is a convincing starting point but on average not closer to the true grade than leaving the clip alone, so expect to adjust it.
- **Graphic or cartoon references** with a few flat colours match less well than photographic ones.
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

**Colour science and methods**
- Oklab colour space by Björn Ottosson.
- Camera log curves and gamuts derived with [colour-science](https://www.colour-science.org/), from the manufacturers' published specifications.
- Filmic display curve: Krzysztof Narkowicz's fit of the ACES tone curve.
- Colour transfer: the linear Monge–Kantorovich transfer and iterative distribution transfer (sliced optimal transport) of F. Pitié, A. Kokaram and R. Dahyot. The idea of smoothing transport into a field follows H. Alghamdi and R. Dahyot's work on colour transfer, and the normalised convolution of H. Knutsson and C.-F. Westin.
- LUT smoothness and monotonicity checks follow the regularisers used in learned 3D LUTs (H. Zeng, J. Cai, L. Li, Z. Cao and L. Zhang, *Learning Image-adaptive 3D Lookup Tables*, 2020). Tone reversals are repaired with the pool-adjacent-violators algorithm for isotonic regression.
- Match score: sliced Wasserstein distance (J. Rabin, G. Peyré, J. Delon and M. Bernot).
- Monotone tone curves: F. Fritsch and R. Carlson's monotone cubic interpolation. Error-function approximations from Abramowitz and Stegun, and from M. Giles.
- Lightroom profile format: Adobe's RGBTable, as defined in the DNG SDK.

**Test images** (in `tests/fixtures`, from [scikit-image](https://scikit-image.org/)): astronaut (NASA, public domain), coffee (Rachel Michetti, CC0), chelsea (Stefan van der Walt, CC0), rocket (SpaceX, public domain).

**Tools used to build and ship LUTrep**
- [Node.js](https://nodejs.org/) for the build and tests; [Python](https://www.python.org/) with colour-science to generate the camera profiles.
- [GitHub Actions](https://github.com/features/actions) and [GitHub Pages](https://pages.github.com/) for testing, releases and the web version.
- [Inno Setup](https://jrsoftware.org/isinfo.php) by Jordan Russell and Martijn Laan for the Windows installer, installed in CI with [Chocolatey](https://chocolatey.org/); Apple's `pkgbuild`, `productbuild` and `hdiutil` for the Mac installer.
- Adobe's UXP and Unified Plugin Installer Agent for the Premiere panel; Blackmagic Design's Workflow Integration SDK for the Resolve panel.
- [Playwright](https://playwright.dev/) for checking the interface during development.

LUTrep isn't affiliated with Blackmagic Design, Adobe, or any LUT or plugin vendor.

## License

[MIT](LICENSE)
