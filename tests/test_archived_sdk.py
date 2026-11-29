from pathlib import Path
import plistlib
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "actions/verify-ios-sdk/verify.py"


class ArchiveSDKTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.archive = Path(temp.name) / "Sample App.xcarchive"
        self.app = self.archive / "Products/Applications/Sample.app"
        self.app.mkdir(parents=True)
        self.plist = self.app / "Info.plist"

    def run_check(self, passes, minimum=27):
        result = subprocess.run(
            [sys.executable, str(SCRIPT), str(self.archive), str(minimum)],
            capture_output=True, text=True,
        )
        self.assertEqual(result.returncode == 0, passes, result.stderr)
        return result.stdout + result.stderr

    def write_info(self, platform, sdk):
        self.plist.write_bytes(plistlib.dumps(
            {"DTPlatformName": platform, "DTSDKName": sdk, "MinimumOSVersion": "16.0"},
            fmt=plistlib.FMT_BINARY,
        ))

    def test_release_and_later_versions(self):
        for sdk in ["iphoneos27.0", "iphoneos27.1.2", "iphoneos28.0"]:
            with self.subTest(sdk=sdk):
                self.write_info("iphoneos", sdk)
                self.assertIn(sdk, self.run_check(True))

    def test_old_sdk_and_configurable_floor(self):
        self.write_info("iphoneos", "iphoneos26.5")
        self.assertIn("iphoneos26.5", self.run_check(False))
        self.run_check(True, 26)
        self.run_check(False, 0)

    def test_simulator_invalid_or_missing_evidence(self):
        for platform, sdk in [("iphonesimulator", "iphonesimulator27.0"),
                              ("watchos", "iphoneos27.0"), ("iphoneos", "iphoneos27."),
                              ("iphoneos", 27)]:
            with self.subTest(platform=platform, sdk=sdk):
                self.write_info(platform, sdk)
                self.run_check(False)
        self.plist.write_bytes(plistlib.dumps({}))
        self.run_check(False)
        self.plist.write_text("broken")
        self.run_check(False)
        self.plist.unlink()
        self.run_check(False)
        self.app.rmdir()
        self.run_check(False)

    def test_ambiguous_archive(self):
        self.write_info("iphoneos", "iphoneos27.0")
        (self.app.parent / "Extra.app").mkdir()
        self.run_check(False)
