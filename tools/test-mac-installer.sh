#!/bin/bash
# CI smoke test (macOS runner): runs the installer for real with both panels selected, checks the files,
# then runs the uninstaller and checks they're gone. Fails loudly with ::error:: annotations.
set -uo pipefail
cd "$(dirname "$0")/.."
fail() { echo "::error::$1"; exit 1; }
MNT=$(mktemp -d)
hdiutil attach dist/LUTrep-Installer-mac.dmg -mountpoint "$MNT" -nobrowse -quiet || fail "could not mount the dmg"
ls "$MNT"
[ -f "$MNT/Install LUTrep.pkg" ] || fail "Install LUTrep.pkg missing from the dmg"
[ -f "$MNT/Uninstall LUTrep.pkg" ] || fail "Uninstall LUTrep.pkg missing from the dmg"

echo "--- choices as the installer sees them (runs the distribution JavaScript)"
installer -showChoicesXML -pkg "$MNT/Install LUTrep.pkg" -target / > /tmp/choices.plist || fail "installer could not read the choices (distribution.xml error?)"
grep -E "resolve|premiere|cleanup" /tmp/choices.plist | head -20

cat > /tmp/changes.plist <<'XML'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><array>
<dict><key>attributeSetting</key><integer>1</integer><key>choiceAttribute</key><string>selected</string><key>choiceIdentifier</key><string>resolve</string></dict>
<dict><key>attributeSetting</key><integer>1</integer><key>choiceAttribute</key><string>selected</string><key>choiceIdentifier</key><string>premiere</string></dict>
<dict><key>attributeSetting</key><integer>0</integer><key>choiceAttribute</key><string>selected</string><key>choiceIdentifier</key><string>cleanup</string></dict>
</array></plist>
XML
echo "--- install"
sudo installer -pkg "$MNT/Install LUTrep.pkg" -target / -applyChoiceChangesXML /tmp/changes.plist -verboseR || fail "install failed"
PLUG="/Library/Application Support/Blackmagic Design/DaVinci Resolve/Workflow Integration Plugins/com.lutrep.resolve"
for f in manifest.xml main.js preload.js index.html js/lutrep-core.js js/profiles.js js/ui.js; do
  [ -f "$PLUG/$f" ] || fail "Resolve panel file missing after install: $f"
done
[ -d "/Library/Application Support/Blackmagic Design/DaVinci Resolve/LUT/LUTrep" ] || fail "LUT folder not created"
[ -f "/Library/Application Support/LUTrep/LUTrep-Premiere.ccx" ] || fail "Premiere .ccx not installed"
pkgutil --pkgs | grep io.github.luhcurry.lutrep || fail "no package receipts"
echo "install OK"

echo "--- uninstall"
sudo installer -pkg "$MNT/Uninstall LUTrep.pkg" -target / -verboseR || fail "uninstall failed"
[ ! -e "$PLUG" ] || fail "Resolve panel still present after uninstall"
[ ! -e "/Library/Application Support/LUTrep" ] || fail "LUTrep support folder still present after uninstall"
[ -d "/Library/Application Support/Blackmagic Design/DaVinci Resolve/LUT/LUTrep" ] || fail "uninstall should keep the user's LUT folder"
pkgutil --pkgs | grep -q io.github.luhcurry.lutrep.resolve && fail "receipts not forgotten"
hdiutil detach "$MNT" -quiet
echo "uninstall OK"
