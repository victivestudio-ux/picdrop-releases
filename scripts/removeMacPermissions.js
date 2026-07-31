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
