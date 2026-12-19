"""Build deterministic native sample and extension ZIP artifacts."""
import pathlib
import zipfile

root = pathlib.Path(__file__).resolve().parent.parent
(root / "dist").mkdir(exist_ok=True)
for name, files in {
    "ezoic-gdevelop-sdk.zip": ["EzoicGameSDK.json", "README.md", "LICENSE"],
    "ezoic-gdevelop-example.zip": ["examples/game.json", "README.md", "LICENSE"],
}.items():
    with zipfile.ZipFile(root / "dist" / name, "w", zipfile.ZIP_DEFLATED) as archive:
        for filename in files:
            archive_name = "game.json" if filename == "examples/game.json" else filename
            info = zipfile.ZipInfo(archive_name, date_time=(2026, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(info, (root / filename).read_bytes())
    print(root / "dist" / name)
