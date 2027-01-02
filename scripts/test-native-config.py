"""Cross-platform guard for release metadata (not a compiled native test)."""
import json
import plistlib
import re
import unittest
from pathlib import Path
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parents[1]
MOBILE = ROOT / 'apps/mobile'
IOS = MOBILE / 'ios'
NATIVE = IOS / 'Lockstep'


def read_plist(name):
    with (NATIVE / name).open('rb') as handle:
        return plistlib.load(handle)


class NativeConfigTests(unittest.TestCase):
    def setUp(self):
        self.expo = json.loads((MOBILE / 'app.json').read_text())['expo']
        self.plist = read_plist('Info.plist')
        self.project = (IOS / 'Lockstep.xcodeproj/project.pbxproj').read_text()

    def test_app_target_matches_expo_version_bundle_and_device_family(self):
        # Match the app's two PBXBuildConfiguration settings blocks, not
        # project-wide settings or a future app extension's settings.
        configs = re.findall(r'buildSettings = \{(.*?)\n\s*\};', self.project, re.S)
        app_configs = [c for c in configs if re.search(r'PRODUCT_BUNDLE_IDENTIFIER\s*=\s*"?com\.kt2102\.lockstep"?;', c)]
        self.assertEqual(len(app_configs), 2, 'Expected app Debug and Release configurations')
        self.assertEqual(self.expo['ios']['bundleIdentifier'], 'com.kt2102.lockstep')
        self.assertEqual(self.expo['version'], self.plist['CFBundleShortVersionString'])
        family = '1,2' if self.expo['ios']['supportsTablet'] else '1'
        for config in app_configs:
            self.assertIn(f'MARKETING_VERSION = {self.expo["version"]};', config)
            match = re.search(r'TARGETED_DEVICE_FAMILY\s*=\s*"?([^";]+)"?;', config)
            self.assertIsNotNone(match)
            self.assertEqual(match.group(1), family)
        if not self.expo['ios']['supportsTablet']:
            self.assertNotIn('UISupportedInterfaceOrientations~ipad', self.plist)

    def test_healthkit_permission_purpose_strings_and_entitlement(self):
        for key in ('NSHealthShareUsageDescription', 'NSHealthUpdateUsageDescription'):
            self.assertTrue(self.plist[key].strip(), f'Missing {key}')
            self.assertEqual(self.plist[key], self.expo['ios']['infoPlist'][key])
        entitlements = read_plist('Lockstep.entitlements')
        self.assertIs(entitlements['com.apple.developer.healthkit'], True)
        self.assertIs(self.expo['ios']['entitlements']['com.apple.developer.healthkit'], True)
        # Version 1.0 does not support native background HealthKit sync.
        self.assertFalse(entitlements.get('com.apple.developer.healthkit.background-delivery', False))

    def test_scene_lifecycle_configuration_prevents_known_launch_crash(self):
        props = next(p[1] for p in self.expo['plugins'] if isinstance(p, list) and p[0] == 'expo-build-properties')
        self.assertIs(props['ios']['enableSceneSupport'], True)
        manifest = self.plist['UIApplicationSceneManifest']
        self.assertIs(manifest['UIApplicationSupportsMultipleScenes'], False)
        scenes = manifest['UISceneConfigurations']['UIWindowSceneSessionRoleApplication']
        self.assertEqual(len(scenes), 1)
        self.assertEqual(scenes[0]['UISceneDelegateClassName'], 'EXExpoAppSceneDelegate')
        delegate = (NATIVE / 'AppDelegate.swift').read_text()
        self.assertRegex(delegate, r'class AppDelegate:\s*ExpoAppDelegate,\s*ExpoReactNativeFactoryProvider')
        self.assertNotRegex(delegate, r'factory\.startReactNative\s*\(')
        self.assertNotRegex(delegate, r'UIWindow\(frame:\s*UIScreen\.main\.bounds\)')

    def test_auth_redirect_scheme_matches_native_and_expo(self):
        schemes = [scheme for entry in self.plist['CFBundleURLTypes'] for scheme in entry['CFBundleURLSchemes']]
        self.assertEqual(self.expo['scheme'], 'lockstep')
        self.assertIn('lockstep', schemes)

    def test_privacy_manifest_has_required_categories_and_no_tracking(self):
        manifest = read_plist('PrivacyInfo.xcprivacy')
        self.assertIs(manifest['NSPrivacyTracking'], False)
        records = manifest['NSPrivacyCollectedDataTypes']
        self.assertTrue(all(not row['NSPrivacyCollectedDataTypeTracking'] for row in records))
        types = {row['NSPrivacyCollectedDataType'] for row in records}
        self.assertTrue({'NSPrivacyCollectedDataTypeEmailAddress', 'NSPrivacyCollectedDataTypeUserID',
                         'NSPrivacyCollectedDataTypeHealth', 'NSPrivacyCollectedDataTypeFitness',
                         'NSPrivacyCollectedDataTypeOtherUserContent'}.issubset(types))
        for row in manifest['NSPrivacyAccessedAPITypes']:
            self.assertTrue(row['NSPrivacyAccessedAPITypeReasons'])

    def test_archive_uses_release_and_main_app(self):
        scheme = ElementTree.parse(IOS / 'Lockstep.xcodeproj/xcshareddata/xcschemes/Lockstep.xcscheme')
        self.assertEqual(scheme.find('ArchiveAction').get('buildConfiguration'), 'Release')
        archive_entries = scheme.findall('./BuildAction/BuildActionEntries/BuildActionEntry')
        self.assertTrue(any(e.get('buildForArchiving') == 'YES' and e.find('BuildableReference').get('BuildableName') == 'Lockstep.app' for e in archive_entries))


if __name__ == '__main__':
    unittest.main(verbosity=2)
