"""Create a compact AAC copy of a Project Pulse WAV cache."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from app import cache_filename, load_audio_cache


def compress_cache(source, destination, encoder):
    manifest = json.loads((source / "manifest.json").read_text())
    _, slots = load_audio_cache(source)
    if manifest.get("extension", ".wav") != ".wav":
        raise ValueError("Use the original WAV cache as the source.")
    if destination.exists():
        raise ValueError("Choose a new destination directory.")
    destination.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix=".pulse-compress-", dir=destination.parent) as temporary:
        staging = Path(temporary) / "cache"
        staging.mkdir()

        def encode(item):
            slot, path = item
            output = staging / cache_filename(slot, ".m4a")
            bitrate = "160k" if slot.startswith("instrument/") else "192k"
            result = subprocess.run(
                [encoder, "-nostdin", "-hide_banner", "-loglevel", "error", "-i", str(path),
                 "-map", "0:a:0", "-map_metadata", "-1", "-c:a", "aac", "-b:a", bitrate,
                 "-movflags", "+faststart", str(output)],
                capture_output=True, text=True, timeout=120,
            )
            if result.returncode:
                raise ValueError(f"Could not encode {slot}. {result.stderr.strip()}")
            return output.stat().st_size

        with ThreadPoolExecutor(max_workers=8) as workers:
            size = sum(workers.map(encode, slots.items()))
        (staging / "manifest.json").write_text(json.dumps(
            {**manifest, "extension": ".m4a", "bytes": size}, allow_nan=False,
        ))
        staging.rename(destination)
    return len(slots), size


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--ffmpeg", default="ffmpeg", help="Path to the FFmpeg encoder.")
    args = parser.parse_args()
    try:
        count, size = compress_cache(args.source, args.destination, args.ffmpeg)
    except (OSError, ValueError, subprocess.TimeoutExpired) as error:
        parser.exit(1, f"Audio compression failed. {error}\n")
    print(f"Encoded {count:,} clips ({size:,} bytes) to {args.destination}")
