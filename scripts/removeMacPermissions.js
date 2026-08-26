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
// NOTE (2026-08-27): since v0.1.84, mac.target uses arch "universal"
// (single merged dmg/zip instead of separate x64/arm64 files). This hook
// runs TWICE during a universal build -- once for the x64 intermediate
// build (dist/mac-universal-x64-temp) and once for arm64
// (dist/mac-universal-arm64-temp) -- BEFORE electron-builder merges the two
// into the final dist/mac-universal output. It does NOT run a third time on
// the merged app.
//
// realesrgan-ncnn-vulkan (the AI-upscale binary used by "Pertajam Otomatis")
// is already a universal/fat binary and is IDENTICAL for x64 and arm64.
// Previously it was copied into both intermediate builds via top-level
// "extraResources" in package.json -- this made electron-builder's merge
// step see the exact same file on both sides and abort with "Detected file
// ... that's the same in both x64 and arm64 builds and not covered by the
// x64ArchFiles rule". This is a confirmed electron-builder 24.13.3 bug (the
// x64ArchFiles config option that's supposed to allow this is fixed only in
// a much newer pre-release version, not safe to upgrade to yet).
// WORKAROUND: "realesrgan" was removed from the top-level extraResources in
// package.json entirely, and is instead copied here, manually, ONLY into
// the x64 intermediate build. Since the file then exists on only ONE side
// (not both), the merge step just carries it over into the final universal
// app without any conflict -- no x64ArchFiles option needed at all.
const fs = require('fs');
const path = require('path');
const { Arch } = require('electron-builder');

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

  // --- realesrgan universal-build workaround (see NOTE above) ---
  // Only copy during the x64 intermediate build, never arm64, never (were
  // it possible) the final merged universal pass -- so the file exists on
  // exactly one side going into the merge step.
  if (context.arch === Arch.x64) {
    const projectDir = context.packager.projectDir || process.cwd();
    const srcDir = path.join(projectDir, 'resources', 'realesrgan');
    const destDir = path.join(context.appOutDir, `${appName}.app`, 'Contents', 'Resources', 'realesrgan');

    if (fs.existsSync(srcDir)) {
      fs.cpSync(srcDir, destDir, { recursive: true });
      console.log(`[removeMacPermissions] Copied realesrgan resources (x64 build only) to ${destDir}`);
    } else {
      console.warn(`[removeMacPermissions] resources/realesrgan not found at ${srcDir}, skipping copy.`);
    }
  }
};
