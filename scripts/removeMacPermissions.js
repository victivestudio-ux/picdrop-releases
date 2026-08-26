// electron-builder afterPack hook.
// Strips unused NSCameraUsageDescription / NSMicrophoneUsageDescription /
// NSBluetoothAlwaysUsageDescription / NSBluetoothPeripheralUsageDescription
// keys from Info.plist. These come from Electron's own default app template,
// not from this project's config -- the app never actually requests camera,
// microphone, or bluetooth access anywhere in main.js/preload.js/renderer.js,
// but their mere presence in Info.plist is a plausible contributor to macOS
// Tahoe's XProtect flagging the app as malware (unsigned app + unused
// sensitive-permission requests + device fingerprinting + anti-screenshot
// is a heuristic pattern shared with spyware).
//
// NOTE (2026-08-11): a previous version of this script also deleted
// Contents/Frameworks/Squirrel.framework, on the theory that its ShipIt
// auto-update helper (which can remove the quarantine xattr and replace the
// running app's own files at runtime) was contributing to the XProtect
// "Malware Blocked" false-positive. THAT WAS WRONG AND HAS BEEN REVERTED --
// Electron's own macOS framework binary (Contents/Frameworks/Electron
// Framework.framework) hard-links against Squirrel.framework as a required
// dyld dependency at the OS loader level. Deleting the framework makes the
// app crash at launch on EVERY Mac (EXC_CRASH / dyld "Library not loaded:
// @rpath/Squirrel.framework/Squirrel"), regardless of whether any JS code
// ever calls autoUpdater. Squirrel.framework must stay physically present
// in the bundle. main.js still gates the *use* of autoUpdater to
// Windows-only (process.platform === 'win32'), which is fine and unrelated
// to this dyld requirement -- that part of the fix was correct and is kept.
//
// If the ShipIt/XProtect theory is worth revisiting later, the safer
// experiment is neutralizing just the ShipIt executable inside the
// framework (e.g. replacing it with a no-op stub) rather than removing the
// framework directory itself -- untested, do not ship without verifying the
// app still launches on a real Mac first.
//
// Runs only for macOS builds, after packaging but before dmg/zip creation.
//
// NOTE (2026-08-27): a "universal" mac.target (single merged dmg/zip) was
// attempted and abandoned -- electron-builder 24.13.3 has a confirmed bug
// where the merge step cannot correctly handle the already-universal
// realesrgan-ncnn-vulkan binary shipped via extraResources (neither the
// x64ArchFiles config option nor copying it to only one intermediate build
// worked around it cleanly). Reverted to separate x64 + arm64 dmg/zip
// targets, which is the proven-working configuration. This script is back
// to its original form (no arch-specific copy logic).

const fs = require('fs');
const path = require('path');

const KEYS_TO_STRIP = [
  'NSCameraUsageDescription',
  'NSMicrophoneUsageDescription',
  'NSBluetoothAlwaysUsageDescription',
  'NSBluetoothPeripheralUsageDescription',
];

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return;

  const appName = context.packager.appInfo.productFilename;
  const plistPath = path.join(context.appOutDir, `${appName}.app`, 'Contents', 'Info.plist');

  if (!fs.existsSync(plistPath)) {
    console.warn(`[removeMacPermissions] Info.plist not found at ${plistPath}, skipping.`);
    return;
  }

  let xml = fs.readFileSync(plistPath, 'utf8');
  const before = xml;

  for (const key of KEYS_TO_STRIP) {
    const re = new RegExp(`<key>${key}</key>\\s*<string>[^<]*</string>`, 'g');
    xml = xml.replace(re, '');
  }

  if (xml !== before) {
    fs.writeFileSync(plistPath, xml, 'utf8');
    console.log(`[removeMacPermissions] Stripped unused permission keys from ${plistPath}`);
  } else {
    console.log('[removeMacPermissions] No matching permission keys found (already clean?).');
  }
};
