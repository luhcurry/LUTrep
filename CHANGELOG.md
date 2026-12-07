# Changelog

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
