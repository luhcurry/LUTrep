# LUTrep for photos

LUTrep can copy the colour grade of any reference image onto your photos. You can download the graded photo at full resolution, or download a LUT to use in your photo editor.

**Open the photo version:** https://luhcurry.github.io/LUTrep/#photo

## 1. Choose your photo

**Camera RAW files open directly**: CR2, CR3, NEF, ARW, DNG, RAF, ORF, RW2, PEF and most other formats. LUTrep decodes them in your browser with [LibRaw](https://www.libraw.org/), using the camera's white balance, and sets a starting exposure automatically. You can change it under **Advanced → Exposure (RAW)**.

You can also use a photo exported from your editor. LUTrep works best on one that hasn't been styled yet: fix the exposure and white balance, but skip creative colour edits.

- **Lightroom / Camera Raw:** export as **JPEG, quality 100, colour space sRGB**.
- **Capture One:** use an export recipe set to **JPEG, sRGB**.
- **darktable / other editors:** export as **JPEG or PNG in sRGB**.

For exported photos, use JPEG or PNG. Chrome and Firefox can't open TIFF files, and only Safari opens HEIC.

## 2. Match the look

1. Open the link above, or open LUTrep and switch the mode to **Photo**.
2. **Reference:** drop, click or paste the image whose look you want.
3. **Your photo:** click **Load photo…** and pick a RAW, JPEG or PNG file. A RAW file takes a second or two to open.
4. Adjust the sliders while you watch the before/after preview.
5. Download your result:
   - **Download graded photo:** the full-resolution photo with the look applied, as JPEG or PNG. RAW files can also be saved as **16-bit TIFF**, which keeps the most detail for further editing.
   - **Download LUT:** a `.cube` file (its name ends in `_sRGB`) for the editors below. It's built for ordinary sRGB photos, even when you matched a RAW file.
   - **Lightroom profile:** an `.xmp` creative profile for Lightroom and Camera Raw (see below).

Everything runs in your browser. Your photos are never uploaded anywhere.

## 3. Use the LUT in your editor

LUTs from Photo mode expect **sRGB** images. That's what the steps below set up.

### Photoshop

1. **Layer → New Adjustment Layer → Color Lookup**.
2. In the Properties panel, open the **3DLUT File** menu and choose **Load 3D LUT…**, then pick the `.cube` file.
3. Lower the layer's **Opacity** to soften the look.

If your document isn't in sRGB (for example Adobe RGB or ProPhoto RGB), first use **Edit → Convert to Profile → sRGB**. Otherwise the colours will be slightly off.

### Affinity Photo

1. Open the **Adjustments** panel (Window → Adjustment) and click **LUT**.
2. Click **Load LUT…** and pick the `.cube` file.
3. Lower the adjustment's **Opacity** to soften the look.

### darktable

1. In **Preferences → Processing**, set the **3D LUT root folder** to the folder that holds your LUTs, and put the `.cube` file there.
2. In the darkroom, turn on the **lut 3D** module and choose the file.
3. Set **application color space** to **sRGB**. The darktable manual notes that .cube files are often built for Rec.709, but LUTrep's Photo mode LUTs are built for sRGB.

darktable places this module after filmic and expects a neutral image, which suits LUTrep's LUTs.

### Lightroom and Camera Raw

Recent Adobe versions open `.cube` files directly. Older versions, and the cloud-based Lightroom app, use LUTrep's **Lightroom profile** (`.xmp`) instead. Either way, the look appears as a profile with an **Amount** slider.

**Option A: the `.cube` file (current versions)**

- **Lightroom Classic:** in Develop, click the **Profile** thumbnail in the Basic panel and choose **Browse**. Click **+**, choose **Import Profiles**, and pick the `.cube` file. ([Adobe Community](https://community.adobe.com/questions-675/import-cube-files-not-possible-1658867))
- **Camera Raw:** open **Color Grading**, expand **Apply LUT**, open the **Select** menu, choose **Choose a file** and pick the `.cube` file. Camera Raw accepts LUTs up to 64 points. ([Adobe Help](https://helpx.adobe.com/camera-raw/desktop/edit-and-enhance-images/tone-and-color/apply-luts-to-photos-in-camera-raw.html))

**Option B: the Lightroom profile (`.xmp`, any recent version)**

1. In LUTrep, click **Lightroom profile**.
2. Import it:
   - **Lightroom Classic:** Develop → **Profile Browser** → **+** → **Import Profiles**, then pick the `.xmp`.
   - **Lightroom (cloud):** **File → Import Profiles & Presets**.
   - **Camera Raw:** copy the file into the Camera Raw `Settings` folder and restart Photoshop:
     - macOS: `~/Library/Application Support/Adobe/CameraRaw/Settings/`
     - Windows: `%APPDATA%\Adobe\CameraRaw\Settings\`
3. The profile appears in the Profile Browser in a group called **LUTrep**. It works on RAW files and JPEGs.

The profile stores the look as an Adobe RGB table: 32 points, sRGB, with an Amount range of 0 to 200%. That's the same kind of table Adobe's own creative profiles use. LUTrep builds it following independent open-source implementations of the format, and the tests check it byte by byte. It hasn't been tested inside every version of Lightroom, though, so please [open an issue](https://github.com/luhcurry/LUTrep/issues) if a profile doesn't load.

### Capture One

Capture One doesn't support LUTs. Use one of these instead:

- **Easiest:** open the RAW file in LUTrep, grade it, then use **Download graded photo** as a **16-bit TIFF** and import that into Capture One.
- **Photoshop round trip:** in Capture One, **Edit With → Photoshop**, add the LUT as in the Photoshop steps above, then save.

## Limitations

- **8-bit output for JPEG and PNG.** For RAW files, choose **TIFF (16-bit)** to avoid this.
- **RAW rendering.** LUTrep's own RAW rendering uses the camera's white balance and a simple film-style tone curve. It doesn't do lens corrections, noise reduction or highlight recovery. For those, export from your RAW editor first.
- **RAW memory use.** A full-resolution RAW needs a lot of memory while saving (about 1 GB for a 45-megapixel file as TIFF). Phones and older computers may not manage it.
- **Very large photos.** Photos up to about 120 megapixels are exported at full size. On browsers with lower limits (such as Safari on iPhone), the photo is reduced to about 16.7 megapixels, and LUTrep tells you when that happens.
- **Single-reference matching.** A single reference can't fully separate a grade from what's in the picture. See the main [README](../README.md#limitations) for how to use the **Match type** slider.
