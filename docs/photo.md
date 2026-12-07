# LUTrep for photos

LUTrep can copy the colour grade of any reference image onto your photos. You can download the graded photo at full resolution, or download a LUT to use in your photo editor.

**Open the photo version:** https://luhcurry.github.io/LUTrep/#photo

## 1. Get a neutral photo out of your editor

LUTrep works best on a photo that hasn't been styled yet. Fix the exposure and white balance, but skip creative colour edits.

- **Lightroom / Camera Raw:** export as **JPEG, quality 100, colour space sRGB**.
- **Capture One:** use an export recipe set to **JPEG, sRGB**.
- **darktable / other editors:** export as **JPEG or PNG in sRGB**.

Use JPEG or PNG. Chrome and Firefox can't open TIFF files, and only Safari opens HEIC. LUTrep can't read RAW files directly yet.

## 2. Match the look

1. Open the link above, or open LUTrep and switch the mode to **Photo**.
2. **Reference:** drop, click or paste the image whose look you want.
3. **Your photo:** click **Load photo…**.
4. Adjust the sliders while you watch the before/after preview.
5. Download your result:
   - **Download graded photo:** the full-resolution photo with the look applied, as JPEG or PNG.
   - **Download LUT:** a `.cube` file (its name ends in `_sRGB`) for the editors below.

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

### Lightroom and Capture One

Neither app loads `.cube` files directly. Until LUTrep can export Lightroom profiles and Capture One ICC profiles, use one of these:

- **Easiest:** export a neutral JPEG (step 1), grade it in LUTrep, then use **Download graded photo**.
- **Lightroom → Photoshop round trip:** in Lightroom, **Photo → Edit In → Adobe Photoshop**, add the LUT as in the Photoshop steps above, then save. The graded copy appears in Lightroom next to the original.

## Limitations

- **8-bit output.** Browsers process images in 8 bits per channel. For heavy grades on 16-bit files, apply the LUT inside your editor instead.
- **Very large photos.** Photos up to about 120 megapixels are exported at full size. On browsers with lower limits (such as Safari on iPhone), the photo is reduced to about 16.7 megapixels, and LUTrep tells you when that happens.
- **Single-reference matching.** A single reference can't fully separate a grade from what's in the picture. See the main [README](../README.md#limitations) for how to use the **Match type** slider.
