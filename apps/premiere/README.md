# LUTrep for Premiere Pro

A Premiere Pro panel that copies the colour grade of any reference image onto your clip.

**Needs Premiere Pro 25.6 or later** (the first version with UXP plugins).

## Install

**Easiest: use the LUTrep installer.** Get it from the [download page](https://luhcurry.github.io/LUTrep/download.html) and tick **Premiere Pro**. It installs the panel through Creative Cloud for you. See the [install guide](../../docs/install.md) for the one-time security prompt.

**Option A: double-click the `.ccx` file.** Download `LUTrep-Premiere-<version>.ccx` from the [latest release](../../releases/latest) and double-click it. Creative Cloud asks you to confirm the install, because the plugin isn't from the Adobe Marketplace. Then restart Premiere.

**Option B: Adobe UXP Developer Tool** (use this if Option A doesn't work):
1. In Premiere, turn on **Settings → Plugins → Enable developer mode**, then restart Premiere.
2. Install the free **UXP Developer Tool** from the Creative Cloud app.
   **Several shots:** click **+ Add** under the preview for *This frame* (move the playhead first) or *Pick frames for me*, which picks up to 6 different frames from the selected clips (or the whole sequence) and skips fades and titles. LUTrep builds one LUT that fits every frame; click a frame to preview that shot.
3. Unzip `LUTrep-Premiere-<version>.zip`. In UXP Developer Tool, click **Add Plugin**, pick the `manifest.json` inside the unzipped folder, then click **Load**.

Open the panel from **Window → UXP Plugins → LUTrep** (in some versions it's under **Window → Extensions**).

## Use it

1. **Reference:** choose a screenshot of the look you want (PNG or JPEG). Switch to **Multi** to combine 2–6 stills that share the look.
2. **Footage:** move the playhead over your clip and click **Grab frame at playhead**. Pick your camera's log profile, or *Rec.709 / phone* for normal footage, or if Premiere already converts your log footage.
3. Adjust the sliders, then click **Apply** to update the After / Before preview (**Undo** goes back one step). Hold **Hold to compare** to see the footage without the grade.
4. Select the clip(s) in the timeline and click **Apply look**.

### What "Apply look" does

LUTrep always saves the LUT into Premiere's creative LUT folder and copies its path to your clipboard:

- macOS: `~/Library/Application Support/Adobe/Common/LUTs/Creative`
- Windows: `%APPDATA%\Adobe\Common\LUTs\Creative`

With **Add to selected clips with Lumetri (experimental)** ticked, it also tries to add a Lumetri Color effect with that LUT as its Look. Adobe hasn't documented setting a Lumetri LUT from a plugin, so this may not work in every version of Premiere. If it doesn't, LUTrep removes the effect it added and tells you. Then add it yourself: **Lumetri Color → Creative → Look → Browse…** and paste the path. After you restart Premiere, saved looks also appear in the Look list.

## Tips

- The grabbed frame includes any effects already on the clip, including Lumetri. Grab it before you colour the clip.
- If Premiere auto-detects your log footage and converts it, choose *Rec.709*. Choose your camera's log profile only when the footage still looks flat and grey.
- **Save .cube…** saves the LUT anywhere, for other apps.
