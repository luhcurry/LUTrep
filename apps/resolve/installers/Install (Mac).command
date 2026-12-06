#!/bin/bash
# LUTrep installer for DaVinci Resolve Studio (macOS). Asks for your Mac password (admin rights).
set -e
cd "$(dirname "$0")"
ROOT="/Library/Application Support/Blackmagic Design/DaVinci Resolve"
PLUG="$ROOT/Workflow Integration Plugins/com.lutrep.resolve"
DEV="$ROOT/Developer/Workflow Integrations"
NODE=$(find "$DEV" -name WorkflowIntegration.node -path "*SamplePlugin*" 2>/dev/null | head -1)
[ -z "$NODE" ] && NODE=$(find "$DEV" -name WorkflowIntegration.node 2>/dev/null | head -1)
if [ -z "$NODE" ]; then
  echo "Couldn't find Resolve's WorkflowIntegration.node. Is DaVinci Resolve Studio installed?"; read -n1 -p "Press any key…"; exit 1
fi
echo "Installing LUTrep (you may be asked for your password)…"
sudo rm -rf "$PLUG"
sudo mkdir -p "$PLUG"
sudo cp -R ./plugin/ "$PLUG/"
sudo cp "$NODE" "$PLUG/"
sudo mkdir -p "$ROOT/LUT/LUTrep"
sudo chmod 777 "$ROOT/LUT/LUTrep"
echo ""
echo "Done. Restart DaVinci Resolve Studio, then open Workspace > Workflow Integrations > LUTrep."
read -n1 -p "Press any key to close…"
