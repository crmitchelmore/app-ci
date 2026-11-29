"""Check the SDK recorded on the main iOS application in a release archive."""

import argparse
from pathlib import Path
import plistlib
import re
from xml.parsers.expat import ExpatError


def archived_sdk(archive):
    apps = sorted((archive / "Products" / "Applications").glob("*.app"))
    if len(apps) != 1:
        raise ValueError(f"Expected one archived application, found {len(apps)}")
    with (apps[0] / "Info.plist").open("rb") as file:
        info = plistlib.load(file)
    if not isinstance(info, dict):
        raise ValueError("The archived Info.plist must contain a dictionary")
    sdk = info.get("DTSDKName")
    match = re.fullmatch(r"iphoneos([1-9][0-9]*)(?:\.[0-9]+)*", sdk if isinstance(sdk, str) else "")
    if not match or info.get("DTPlatformName") != "iphoneos":
        raise ValueError("Expected DTPlatformName=iphoneos and a versioned iphoneos DTSDKName")
    return sdk, int(match.group(1))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("minimum_major", type=int)
    args = parser.parse_args()
    if args.minimum_major < 1:
        parser.error("minimum_major must be positive")
    try:
        sdk, major = archived_sdk(args.archive)
        if major < args.minimum_major:
            raise ValueError(f"Archive uses {sdk}. Require iOS SDK {args.minimum_major} or later")
    except (OSError, ValueError, plistlib.InvalidFileException, ExpatError) as error:
        parser.exit(1, f"Archive verification failed: {error}\n")
    print(f"Archive uses {sdk} (required major {args.minimum_major})")


if __name__ == "__main__":
    main()
