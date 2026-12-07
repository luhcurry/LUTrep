#!/bin/bash
# Builds dist/LUTrep-Installer-mac.dmg (Install LUTrep.pkg + Uninstall LUTrep.pkg). Runs on macOS only.
# Run `npm run build` first. The installer is unsigned (see docs/install.md for the first-run steps).
set -euo pipefail
cd "$(dirname "$0")/.."
V=$(node -p "require('./package.json').version")
SRC=installers/mac
OUT=dist/mac
rm -rf "$OUT"; mkdir -p "$OUT/pkgs" "$OUT/dmg" "$OUT/resources"

# --- payloads
R="$OUT/root-resolve/Library/Application Support/Blackmagic Design/DaVinci Resolve/Workflow Integration Plugins/com.lutrep.resolve"
mkdir -p "$R"; cp -R dist/LUTrep-Resolve/plugin/. "$R/"
P="$OUT/root-premiere/Library/Application Support/LUTrep"
mkdir -p "$P"; cp "dist/LUTrep-Premiere-$V.ccx" "$P/LUTrep-Premiere.ccx"
chmod +x "$SRC"/scripts/*/*

# --- component packages
pkgbuild --root "$OUT/root-resolve" --install-location / --ownership recommended \
  --identifier io.github.luhcurry.lutrep.resolve --version "$V" --scripts "$SRC/scripts/resolve" "$OUT/pkgs/resolve.pkg"
pkgbuild --root "$OUT/root-premiere" --install-location / --ownership recommended \
  --identifier io.github.luhcurry.lutrep.premiere --version "$V" --scripts "$SRC/scripts/premiere" "$OUT/pkgs/premiere.pkg"
pkgbuild --nopayload --identifier io.github.luhcurry.lutrep.cleanup --version "$V" --scripts "$SRC/scripts/cleanup" "$OUT/pkgs/cleanup.pkg"
pkgbuild --nopayload --identifier io.github.luhcurry.lutrep.uninstall --version "$V" --scripts "$SRC/scripts/uninstall" "$OUT/pkgs/uninstall.pkg"

# --- installer UI
cp "$SRC"/resources/* "$OUT/resources/"
cp LICENSE "$OUT/resources/LICENSE.txt"
for f in "$OUT"/resources/*.html; do sed -i '' "s/__VERSION__/$V/g" "$f"; done
sed "s/__VERSION__/$V/g" "$SRC/distribution.xml" > "$OUT/distribution.xml"
sed "s/__VERSION__/$V/g" "$SRC/uninstall-distribution.xml" > "$OUT/uninstall-distribution.xml"

productbuild --distribution "$OUT/distribution.xml" --resources "$OUT/resources" --package-path "$OUT/pkgs" "$OUT/dmg/Install LUTrep.pkg"
productbuild --distribution "$OUT/uninstall-distribution.xml" --resources "$OUT/resources" --package-path "$OUT/pkgs" "$OUT/dmg/Uninstall LUTrep.pkg"
cp "$SRC/README.txt" "$OUT/dmg/Read Me.txt"

# --- disk image
hdiutil create -volname "LUTrep $V" -srcfolder "$OUT/dmg" -fs HFS+ -format UDZO -ov "dist/LUTrep-Installer-mac.dmg"
echo "Built dist/LUTrep-Installer-mac.dmg (LUTrep $V)"
