# Changelog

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
