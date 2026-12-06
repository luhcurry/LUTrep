#!/bin/bash
ROOT="/Library/Application Support/Blackmagic Design/DaVinci Resolve"
sudo rm -rf "$ROOT/Workflow Integration Plugins/com.lutrep.resolve"
echo "LUTrep removed. Your LUTs are still in $ROOT/LUT/LUTrep and ~/Documents/LUTrep LUTs."
read -n1 -p "Press any key to close…"
