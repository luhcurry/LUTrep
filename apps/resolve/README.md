# LUTrep for DaVinci Resolve Studio

LUTrep is a panel for DaVinci Resolve Studio. You give it a screenshot of a look you like and it grades your clip to match. The grade goes on as a LUT on node 1, so you can keep grading on the nodes after it.

## Install

You need **DaVinci Resolve Studio** (the paid version). The free version doesn't load Workflow Integration plugins.

**Easiest: use the LUTrep installer.** Get it from the [download page](https://luhcurry.github.io/LUTrep/download.html), tick **DaVinci Resolve Studio**, and follow the steps. See the [install guide](../../docs/install.md) for the one-time security prompt.

**Manual install:** download `LUTrep-Resolve-<version>.zip` from the latest release and unzip it.

**Mac:** Close Resolve. Right-click `Install (Mac).command`, choose **Open**, and enter your Mac password when asked.
**Windows:** Close Resolve. Double-click `Install (Windows).bat` and click **Yes** on the admin prompt.

Then open Resolve and go to **Workspace → Workflow Integrations → LUTrep**.

The installer copies `WorkflowIntegration.node` (Blackmagic's connector file) from your own Resolve install. It also creates a `LUTrep` folder in Resolve's LUT folder that LUTrep can write to.

## Use it

1. **Reference:** drop, click to pick, or paste (Ctrl/⌘+V) a screenshot. Black letterbox bars are ignored automatically. Switch to **Multi** to combine 2–6 stills that share the look, for a more reliable match.
2. **Footage:** pick your camera's log profile, or *Rec.709 / phone* for normal footage. Go to the Color page, put the playhead on your clip, then click **Grab current frame**.
   **Several shots:** click **+ Add** under the preview for *This frame* (move the playhead first) or *Pick frames for me*, which picks up to 6 different frames across the timeline and skips fades and titles. LUTrep builds one LUT that fits every frame; click a frame to preview that shot.
3. Check the before/after preview (hold **Hold to compare**, or the B key, to see the footage without the grade) and adjust the sliders, grouped into Match, Tone and Colour. **Detect people** (under Colour, on by default) finds skin and people so skin protection only affects real skin; *Focus on people* makes the match care more about them. Click **Apply** (or Ctrl/⌘+Enter) to update the preview; **Undo** goes back one step:
   - **Strength:** how much of the look to apply.
   - **Match type:** leave it toward *Different scene* (the usual case, like a film still on your footage). Slide it toward *Same scene* only when the reference shows the same place and light.
   - **Contrast & tone / Copy brightness:** lower *Copy brightness* when the reference is dark only because it's a night scene.
   - **Colour / Copy palette:** *Colour* copies the tint and split-toning. *Copy palette* pushes the reference's actual colours onto your shot.
   - **Saturation, Skin protection, Exposure** (log footage only).
   - **Output:** 33- or 65-point LUT. The quality report under the sliders warns about banding risk, hue jumps or clipping.
4. Click **Create grade**. The LUT is applied to **node 1** of the current clip, and a copy is saved to `Documents/LUTrep LUTs`.
   **Export .cube** saves the LUT anywhere, for Premiere, CapCut, Final Cut, and so on.

## Tips

- Use a **DaVinci YRGB** project (no colour management), with timeline colour space Rec.709 Gamma 2.4. The camera profile converts log footage to Rec.709 for you, so don't add your own CST or log LUT before node 1.
- Grab the frame **before** adding other nodes. LUTrep analyses whatever the viewer shows.
- Pick a reference with lighting similar to your shot (day for day, interior for interior). This matters more than any slider.
- Copying a grade from one still is a guess. The tool can't fully tell the grade apart from the scene's own colours (a red car, a blue sky). Treat the result as a strong starting point.

## Without Resolve Studio

Use the free web version (linked from the main LUTrep page). It makes a .cube LUT you can load in free Resolve, Premiere, Final Cut, CapCut and other editors.

## Uninstall

Mac: run **Uninstall LUTrep.pkg** from the installer disk. Windows: **Settings → Apps → LUTrep → Uninstall**. If you used the manual install, run `Uninstall (Mac).command` or `Uninstall (Windows).bat`. Your LUTs are kept either way.
