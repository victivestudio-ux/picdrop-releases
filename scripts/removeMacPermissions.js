// electron-builder afterPack hook.
// Strips unused NSCameraUsageDescription / NSMicrophoneUsageDescription /
// NSBluetoothAlwaysUsageDescription / NSBluetoothPeripheralUsageDescription
// keys from Info.plist. These come from Electron's own default app template,
// not from this project's config — the app never actually requests camera,
// microphone, or bluetooth access anywhere in main.js/preload.js/renderer.js,
// but their mere presence in Info.plist is a plausible contributor to macOS
// Tahoe's XProtect flagging the app as malware (unsigned app + unused
// sensitive-permission requests + device fingerprinting + anti-screenshot
// is a heuristic pattern shared with spyware).
//
// ALSO strips Contents/Frameworks/Squirrel.framework (electron-updater's
// Mac auto-update mechanism, via the ShipIt helper). ShipIt contains code
// that programmatically removes the quarantine xattr and replaces/renames
// the running app's own files at runtime — a self-modifying/dropper-like
// pattern that XProtect's heuristic (YARA) engine is known to flag. This
// app currently has no working Mac auto-update path anyway (see main.js —
// autoUpdater calls should be gated to win32 only), so removing the unused
// framework closes off another plausible malware-detection trigger.
//
// Runs only for macOS builds, after packaging but before dmg/zip creation.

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
  const appPath = path.join(context.appOutDir, `${appName}.app`);
  const plistPath = path.join(appPath, 'Contents', 'Info.plist');

  // --- Strip unused permission keys from Info.plist ---
  if (!fs.existsSync(plistPath)) {
    console.warn(`[removeMacPermissions] Info.plist not found at ${plistPath}, skipping.`);
  } else {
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
  }

  // --- Remove Squirrel.framework (Mac auto-updater / ShipIt) ---
  const squirrelPath = path.join(appPath, 'Contents', 'Frameworks', 'Squirrel.framework');

  if (fs.existsSync(squirrelPath)) {
    fs.rmSync(squirrelPath, { recursive: true, force: true });
    console.log(`[removeMacPermissions] Removed Squirrel.framework from ${squirrelPath}`);
  } else {
    console.log('[removeMacPermissions] Squirrel.framework not found (already absent?).');
  }
};