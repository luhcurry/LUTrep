# Installing LUTrep

Get the installer for your computer from the **[download page](https://luhcurry.github.io/LUTrep/download.html)**. It picks Mac or Windows for you.

LUTrep's installers aren't signed by Apple or Microsoft yet (signing costs money every year). Your computer will ask you to confirm the first time you open one. That's expected, and you only do it once per download.

## Mac (Apple silicon and Intel, macOS 11 or later)

1. Open **LUTrep-Installer-mac.dmg** from your Downloads, then double-click **Install LUTrep.pkg**.
2. macOS says it "can't verify" the installer. Click **Done** (not Move to Trash).
3. Open **System Settings → Privacy & Security**. Scroll down to **Security** and click **Open Anyway** next to "Install LUTrep.pkg". Confirm with your password or Touch ID.
4. The installer opens. On **Installation Type**, choose:
   - **DaVinci Resolve Studio panel**
   - **Premiere Pro panel**
   - **Move the installer to the Trash when finished** (ticked by default)

   Apps found on your Mac are ticked for you.
5. For Premiere, Creative Cloud may ask you to confirm the plugin. Click **OK** / **Install**.

**Remove LUTrep:** run **Uninstall LUTrep.pkg** from the same disk image. **Repair or add a panel:** run the installer again.

## Windows (10 or 11, 64-bit)

1. Run **LUTrep-Setup-Windows.exe** from your Downloads.
2. If a blue "Windows protected your PC" box appears, click **More info**, then **Run anyway**.
3. Click **Yes** to allow changes.
4. Tick **DaVinci Resolve Studio** and/or **Premiere Pro**, then click through. On the last page, **Move this installer to the Recycle Bin** is ticked by default.

**Remove LUTrep:** Settings → Apps → Installed apps → LUTrep → Uninstall. **Repair or add a panel:** run the installer again.

## Opening the panel

- **DaVinci Resolve Studio:** Color page → **Workspace → Workflow Integrations → LUTrep**.
- **Premiere Pro 25.6+:** **Window → UXP Plugins → LUTrep**.

## Something went wrong?

| Problem | Fix |
|---|---|
| Resolve panel says *WorkflowIntegration.node is missing* | Install or update DaVinci Resolve Studio, then run the LUTrep installer again. |
| Workflow Integrations menu is greyed out or missing | You have the free version of Resolve. Use the [web version](https://luhcurry.github.io/LUTrep/) instead. |
| LUTrep isn't in Premiere's UXP Plugins menu | Make sure Premiere is 25.6 or later and the Creative Cloud app is installed and signed in, then run the installer again. Or double-click the `.ccx` from the [Releases page](https://github.com/luhcurry/LUTrep/releases/latest). |
| The installer is gone from Downloads | That's the tidy-up option. It's in the Trash / Recycle Bin if you need it again. |

## Update alerts

When a newer version is out, the panels show a small banner that opens the download page. To check, each panel asks GitHub for the latest release number once each time it opens. Nothing about you, your footage or your projects is sent.
