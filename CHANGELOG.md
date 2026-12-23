# Changelog

## 1.6.0

### New
- **Looks.** Next to *Image*, the Reference step now has *Look*: pick one of 16 colour templates instead of finding a reference still. They include teal and orange, warm film fade, golden hour, autumn, earthy olive, moody green, cold morning, deep teal night, neon night, dusty rose, pastel, clean commercial, muted documentary, bleach bypass, red accent and black and white.
  - Each tile shows the look on **your own frame**, with its colour palette underneath.
  - **Edit the palette:** click a colour to change its hex code, make it *dominant* or an *accent*, remove it, or add one. An edited look is marked *(edited)*.
  - **Extract from image…** takes the main colours of any picture as a palette.
  - **Save as my look** keeps your palettes under *My looks* (up to 24), with × to delete.
  - Works in the web version, Resolve and Premiere.
- **Even out shots** (Resolve and Premiere). When your frames come from two or more clips, LUTrep evens out their exposure and white balance before the shared LUT, so one LUT fits shots that drifted. Each frame shows its correction (for example "+0.4 st, cooler"), and the preview shows each shot evened out.
  - **Resolve:** *Create grade* goes to every clip you took frames from: each gets its own correction on node 1 as a CDL (which you can still adjust in the Primaries) with the shared LUT on top, and the playhead goes back where it was.
  - **Premiere:** select the clips, then *Apply look*: each gets a Lumetri Color with its own LUT, its correction built in. Selected clips without a frame get the look without balancing.
  - On LUTrep's test set, four shots of one scene with drifting exposure and white balance end up 15% closer to the graded original (error 5.25 vs 6.21). It's on by default and can be switched off under the frames.
- **Automatic camera profile** (Resolve and Premiere). When you grab or pick frames, LUTrep reads the clip's metadata (camera, gamma and colour-space notes, file name) and sets the matching log profile, such as S-Log3 / S-Gamut3.Cine, V-Log, C-Log3, LogC3/4, F-Log, N-Log, Apple Log, D-Log, RED and Blackmagic. It says when it set one, asks you to check when it's less sure, and never overrides a profile you picked yourself. If a frame looks like log footage but no profile is set, it tells you.

### Changed
- In Premiere, frames picked from several selected clips are now labelled with the clip's name instead of a time.

### For developers
- `fit()` accepts `palette` (and `paletteSpread`) in place of reference stills. New `listTemplates()`, `extractPalette()`, `paletteSamples()`, `hexToOklab()` / `oklabToHex()`, `TEMPLATE_BASE`, `ROLE_SHARE`.
- New `balanceShots()`, `applyCdl()`, `applyCdlToImage()`, `composeCdlLut()` and `cdlStrings()` for per-shot balance; `guessProfile()` and `looksLog()` for the camera profile.
- Resolve: new `resolve:applyShots` handler (CDL and LUT per clip); grabbed frames carry the clip's id, timecode and metadata. Premiere: new `applyShots()`; picked frames carry a clip key and metadata.
- The test set adds drifting shots (`drift` / `driftBal`); `npm test` checks that balancing helps.

## 1.5.0

### New
- **One LUT for a whole video.** Add frames from several shots and LUTrep builds one LUT that fits them all. The frames sit in a strip under the preview: click one to preview that shot with the same LUT ("Previewing shot 2 of 4 · one LUT for all"), remove one with ×, or use *Clear frames* to go back to one. On LUTrep's test set, a LUT made from four shots fits those shots **5% better** than a LUT made from one frame (error 4.81 vs 5.06).
  - **Resolve and Premiere:** **+ Add** offers *This frame* (the frame at your playhead) or *Pick frames for me*, which looks across your timeline (in Premiere: the selected clips, or the whole sequence) and keeps up to 6 frames that differ from each other. It skips fades, black frames, title cards and repeats, and says what it skipped. Picked frames are marked *auto*. *Grab current frame* still starts again with a single frame.
  - **Web version:** **Add frame image** adds stills exported from your editor. Browsers can't open most camera video, so the **?** next to it explains that grabbing frames needs the panel.
- **Detect people** (web version and Resolve), under *Colour*. Google's MediaPipe model finds skin and people on your device; no picture leaves it.
  - **Skin protection uses the skin it finds** instead of a range of colours, so an orange wall or a wooden table isn't treated as skin. If there are no people in the picture, nothing is held back. When the reference shows people too, skin is gently moved towards the reference's skin tone (by a capped amount).
  - **Focus on people** makes the match care up to 4× more about the people than the background. It only works when both your footage and the reference contain people; otherwise it has no effect.
  - On the web it downloads about 31 MB the first time you turn it on; the Resolve panel includes it (on by default).

### Changed
- The Resolve panel now loads from its own internal address instead of a file path, which lets people detection run. Panel settings (theme, open groups, engine) are reset once.
- **Release notes** come from the changelog even when GitHub pre-fills the release description with the commit message.

### Tried and left out
- **Separating the light from the grade.** The idea: a reference shot at sunset copies its warm light as if it were part of the look. LUTrep estimated each still's light colour and removed it before matching. On a test with references shot under tungsten, shade and golden light, it made no difference (3 references: 5.26 vs 5.26; and the engine already handles lit references almost as well as normal ones: 6.54 vs 6.58). With several stills under normal light it made matches worse (5.42 vs 5.22). So it wasn't included.
- **Clicking on the preview to mark the subject.** Focus needs the subject marked in the reference too, which made it fiddly; people detection covers the common case.

### Not yet
- **People detection in Premiere** needs a native add-on (a UXP Hybrid plugin, Premiere 26.2+). It can ship inside the same Premiere plugin, so you'd still install one thing. It needs Adobe's Hybrid Plugin SDK, which is only available after signing in to the Adobe Developer Console.

### For developers
- `fit()` accepts an array of footage frames (`frameWeights`), skin and subject masks (`frameMasks`, `refMasks`) and `focus`. New `pickFrames()` chooses frames for a video.
- The test set adds a four-shot video test (`shots1` / `shotsAll`); `npm test` checks that a LUT from every shot beats one from a single frame.
- `tools/fetch-mediapipe.mjs` downloads the MediaPipe runtime (hash-pinned) and model at build time; release, Pages and installer builds fail without them (`LUTREP_REQUIRE_PEOPLE=1`).

## 1.4.1

### Changed
- **New look across the web version and both panels.** Neutral greys, so your footage is the most colourful thing on screen, with colour where you interact:
  - Buttons fill with amber and glow when you hover, and press in when you click. Choices (Single/Multi, Video/Photo, the preview tabs) fill with teal.
  - Sliders turn teal-to-orange and glow while you hover, select or drag them.
  - A slow, dark gradient drifts behind frosted panels in the web version and Resolve. It never sits behind the preview, which stays on neutral grey so it can't affect how you judge colour. It stops for anyone whose computer is set to reduce motion, and pauses while you drag.
  - Light and dark mode both get the new look.
- **The preview now waits for Apply.** Moving sliders no longer redraws the preview each time: the bar under the sliders shows how many changes are waiting, and **Apply** (or Ctrl/⌘+Enter in the web version and Resolve) updates the preview and the LUT. **Undo** goes back to the settings from before your last Apply. Reset also waits for Apply.

### New
- **Hold to compare.** Hold the button on the preview to see your footage without the grade, and let go to see it again. In the web version and Resolve you can also hold the **B** key. (Premiere uses B for its Ripple Edit tool, so the Premiere panel has the button only.)
- **Buttons show what's happening:** a spinner (or "Applying…" in Premiere) while an action runs, then a quick green flash when it worked.
- **Pop-up messages** in the web version and Resolve for things like "LUT downloaded" or "Grade applied", which fade after a few seconds. Errors stay in view.
- Folding groups (Match, Tone, Colour, Output) open and close smoothly in browsers that support it.

### Note
- Premiere's panel system draws a simpler version of the look: colour fills on hover and press, but no glows, animations or moving background.

## 1.4.0

### New
- **New matching engine, now the default.** Rebuilt around three ideas, measured on LUTrep's test set (5 looks × 4 photos; lower error is better):

  | Test | Classic (1.3) | New (1.4) | Change |
  | --- | --- | --- | --- |
  | Same scene | 0.99 | 0.95 | 4% better |
  | 1 reference, different scene | 7.51 | 6.58 | 12% better |
  | 3 references, different scene | 6.63 | 5.22 | 21% better |

  - **Smarter tone copying.** Across different scenes, LUTrep now copies how far the reference's tones sit from *typical* footage instead of from your frame, so a night-time reference no longer darkens a daytime clip. This was the biggest source of error in 1.3.
  - **Optimal-transport colour.** *Copy palette* now adds sliced optimal transport on top of the 1.3 transfer. It can bend some colours and not others (greens to teal, skin left alone), which a linear transfer can't. Big moves that are more likely content than grade are damped, and colours your footage doesn't contain are left alone.
  - **Consensus across stills.** In Multi mode each still is measured separately and LUTrep keeps what they agree on (a weighted median), so one odd still can't pull the look. A still whose look clearly differs from the rest is now flagged in the quality report.
- **Engine choice** under *Output*: **New** (recommended) or **Classic** for the exact 1.3 behaviour. Your choice is remembered and isn't changed by Reset.
- **Test set:** added a fifth look, a selective "greens to teal, warm skin" grade, so the tests cover the kind of look the new engine is built for.

### Changed
- *Match type* now starts at 10% (was 20%). Both engines matched references from different scenes better there.
- **The match score usually reads lower than in 1.3.** It measures how close your colours get to the reference's, *including its content*, and the new engine deliberately copies less content. The test-set errors above are the better guide.
- **Credits** in the README now list the libraries and tools LUTrep uses.

### Tried and left out
- **Automatic Match type from how well your stills agree.** On the test set, stills sharing one grade but showing different content disagree about as much as ungraded photos, and raising Match type made results worse. So LUTrep only flags a clearly odd still instead.
- **Hue-sector curves** (separate hue and saturation shifts for 12 slices of the colour wheel). They made no measurable difference once optimal transport was in, so they were removed.
- With **one** reference from a different scene, the new engine still doesn't beat "no grade" on average on this demanding test set (6.58 vs 6.04). Multi mode does (5.22).

### Credits for this release
- Test image: SpaceX (public domain). Libraries and tools are listed in the README's Credits.

## 1.3.0

### New
- **Multi reference.** Switch the Reference step from **Single** to **Multi** and add 2–6 stills that share a look, such as frames from the same film. What the stills have in common is treated as the grade; what only one of them shows is treated as content. On LUTrep's test set, three references copy a look **12% more accurately** than one. Click a still's weight (1×, 2×, 0.5×, off) to make it count more or less. Works in the web version and both panels.
- **Quality report** under the sliders: how much closer your colours got to the reference, plus plain-language warnings about banding risk, hue jumps and clipping. It only checks the colours your footage actually contains.
- **65-point LUTs.** Choose 33-point (standard) or 65-point (high precision) under **Output**.

### Changed
- **Settings are grouped** into Match, Tone, Colour and Output. Each group folds away and remembers whether it was open. Exposure now only appears when it applies (log footage and RAW photos).
- **Smoother LUTs.** Tone reversals, where a brighter input gave a darker output, are now repaired automatically before export. They are the main cause of banding.
- **Softer highlights and saturated colours.** Bright areas roll off smoothly instead of clipping, and very saturated colours ease into the edge of the colour range instead of hitting it with a visible kink.

### For developers
- **Test set and benchmark** (`npm run bench`): four known looks on four photos. `npm test` now fails if a change makes the match worse.
- Honest finding from the test set: with **one** reference from a *different* scene, the default settings land slightly further from the true look than no grade at all on these four very different photos. The tone match is the main cause; lowering *Contrast & tone* to about 25% helps. Improving this is a goal for 1.4.

## 1.2.2

### New
- **Light and dark mode** for the web version and the download page. Use the switcher in the top-right corner to pick **Match system** (the default: follows your computer and switches when it does), **Light** or **Dark**. Your choice is remembered in that browser.
- The page loads straight into the right theme, with no flash of the wrong one.

### Changed
- On phones, the header now fits on two rows instead of running off the screen.
- The DaVinci Resolve panel stays dark to match Resolve.

## 1.2.1

### New
- **Proper installers.** A Mac installer (`.pkg` inside a `.dmg`, one download for Apple silicon and Intel) and a Windows setup app (`.exe`). Both let you pick **DaVinci Resolve Studio**, **Premiere Pro** or both, and tick the apps they find on your computer for you.
- **Tidy up after installing.** The installer can move itself to the Trash (Mac) or Recycle Bin (Windows) when it's done. This is on by default and you can untick it.
- **Friendlier checks.** The installers warn you if Resolve or Premiere is still open, if Premiere is older than 25.6, and (on Windows) if Resolve looks like the free version, which can't load panels.
- **Uninstall and repair.** Mac: *Uninstall LUTrep.pkg* is on the installer disk. Windows: LUTrep appears in *Settings → Apps*. Running the installer again repairs or adds a panel. Your LUTs are always kept.
- **[Download page](https://luhcurry.github.io/LUTrep/download.html)** that picks the right installer for your computer and shows the one-time security steps.
- **Update alerts** in the Resolve and Premiere panels. When a newer LUTrep is out, a small banner links to the download page. The panels check GitHub once each time they open and send nothing about you or your projects.

### Note
- The installers aren't signed yet, so the first time you open one, macOS asks you to click **Open Anyway** in *System Settings → Privacy & Security*, and Windows shows **More info → Run anyway**. See the [install guide](docs/install.md).
- The manual packages (`LUTrep-Resolve-<version>.zip` and the Premiere `.ccx`) are still on each release.

## 1.2.0

### New
- **Camera RAW support** in Photo mode. Open CR2, CR3, NEF, ARW, DNG, RAF, ORF, RW2, PEF and most other RAW formats directly in the browser, with the camera's white balance and an automatic starting exposure (**Advanced → Exposure (RAW)**).
- **16-bit TIFF export** for RAW photos, alongside JPEG and PNG.
- **Download LUT** from a RAW photo gives a LUT for ordinary sRGB photos, ready for Photoshop, Affinity Photo or darktable.
- **Lightroom profile (.xmp)** in Photo mode: saves the look as a Lightroom / Camera Raw creative profile with an Amount slider (0–200%), for Lightroom Classic, Lightroom (cloud) and Camera Raw, including versions that can't open `.cube` files.
- Photo guide covers Adobe's built-in `.cube` support (Camera Raw's Apply LUT, and importing a `.cube` as a Lightroom Classic profile), plus Capture One workarounds.
- **Desktop layout** for the web version. On screens 1100 px wide or more, the reference, your footage and a large preview sit on the left, and the sliders and download buttons sit in a panel on the right. Phones and tablets keep the single-column layout.
- **Sharper previews on desktop**: frames and photos load at up to 1280 px instead of 640 px.
- **What's new** link in the web version's header, showing the version number and linking to these notes.

### Fixed
- Previews of photos or frames that aren't 16:9 were cropped. They now fit the preview area.
- Photo mode only shows the Exposure slider for RAW files. It now goes up to +5 stops.

### Unchanged
- The Resolve and Premiere panels work the same, apart from the Exposure slider's wider range (up to +5 stops).

## 1.1.0

- **Photo mode** in the web version (`#photo`): matches and builds LUTs in sRGB, the standard colour space for photos.
- **Download graded photo**: applies the look to the full-resolution photo in your browser and saves it as JPEG or PNG.
- New [photo guide](docs/photo.md) for Photoshop, Affinity Photo, darktable, Lightroom and Capture One.
- Faster previews.

## 1.0.0

- First release: Resolve Studio panel, Premiere Pro panel and the web version.
