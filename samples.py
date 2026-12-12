"""Read-only WAV inspection. All generated metadata stays in the project."""
import argparse
from collections import Counter
import json
import math
import os
from pathlib import Path
import re
import sqlite3
import struct
import time
import wave

ROOT = Path(__file__).resolve().parent
INDEX = ROOT / ".private" / "samples.sqlite"
AUDIO = {".wav", ".mp3", ".aiff", ".aif", ".flac", ".ogg", ".m4a", ".caf"}
MOTIFS = {"cloudy": "Am", "lucent": "Cm", "velour": "Dm"}
TONAL = {"bass_synth": "bass", "pluck_synth": "synth", "chord_synth": "atmosphere"}
ROLES = {
    "kick": r"kick", "hat": r"hi[ _-]?hat|hihat|\bhat\b",
    "clap": r"clap|snare", "bass": r"bass", "synth": r"synth|pluck",
    "atmosphere": r"pad|atmos", "effects": r"\bfx\b|riser|impact",
}


def inspect(path, root):
    relative = str(path.relative_to(root))
    label = re.sub(r"_", " ", path.stem).lower()
    bpm = re.search(r"(?<!\d)([6-9]\d|1\d\d|20\d)\s*bpm\b", label)
    if bpm is None:
        bpm = re.match(r"\d+ ([6-9]\d|1\d\d|20\d) ", label)
    key = re.search(r"(?:^|[ _-])([A-G][#b]?(?:m|\sMinor|\sMajor)?)(?=$|[ _-])", path.stem)
    role = next((name for name, pattern in ROLES.items() if re.search(pattern, label)), "other")
    record = dict(pack=path.relative_to(root).parts[0], role=role,
                  bpm=int(bpm[1]) if bpm else None, key=key[1] if key else None,
                  metadataConfidence="filename" if bpm or key else "unclassified",
                  loop="loop" in label, name=path.name, relative=relative)
    try:
        with wave.open(str(path), "rb") as wav:
            rate = wav.getframerate()
            count = wav.getnframes()
            width = wav.getsampwidth()
            raw = wav.readframes(min(rate, count))
        record.update(duration=round(count / rate, 3), rate=rate)
        if width in (2, 3, 4) and raw:
            if width == 3:
                values = [int.from_bytes(raw[i:i+3], "little", signed=True)
                          for i in range(0, len(raw), 3)]
            else:
                values = [value for (value,) in struct.iter_unpack("<h" if width == 2 else "<i", raw)]
            scale = 2 ** (8 * width - 1)
            record.update(peak=round(max(map(abs, values)) / scale, 4),
                          rms=round(math.sqrt(sum(v*v for v in values) / len(values)) / scale, 4))
    except (EOFError, OSError, wave.Error):
        pass
    return record


def tonal_slot(name):
    match = re.fullmatch(r"\d+_124_(bass_synth|pluck_synth|chord_synth)_loop_(cloudy|lucent|velour)_(Am|Cm|Dm)_SUBTERRA_Zenhiser\.wav", name)
    if match and MOTIFS[match[2]] == match[3]:
        return f"{match[2]}-{TONAL[match[1]]}"
    return None


def index(root, full=False):
    root = root.resolve(strict=True)
    started = time.perf_counter()
    INDEX.parent.mkdir(exist_ok=True)
    formats = Counter()
    packs = Counter()
    roles = Counter()
    size = 0
    processed = 0
    indexed = set()
    sampled = Counter()
    with sqlite3.connect(INDEX) as db:
        db.execute("CREATE TABLE IF NOT EXISTS samples (root TEXT, path TEXT, stamp INTEGER, payload TEXT, PRIMARY KEY(root,path))")
        for path in sorted(root.rglob("*")):
            if path.suffix.lower() not in AUDIO or not path.is_file() or path.is_symlink():
                continue
            stat = path.stat()
            formats[path.suffix.lower()] += 1
            pack = path.relative_to(root).parts[0]
            packs[pack] += 1
            size += stat.st_size
            subterra = "subterra" in pack.lower()
            tonal = tonal_slot(path.name) if subterra else None
            if not full and not tonal and (not subterra or path.suffix.lower() != ".wav" or "one shots" not in path.parts):
                continue
            label = re.sub(r"_", " ", path.stem).lower()
            role = next((name for name, pattern in ROLES.items() if re.search(pattern, label)), "other")
            if not full and not tonal and (role not in {"kick", "hat", "clap"} or sampled[role] >= 20):
                continue
            sampled[role] += 1
            relative = str(path.relative_to(root))
            indexed.add(relative)
            previous = db.execute("SELECT payload FROM samples WHERE root=? AND path=? AND stamp=?",
                                  (str(root), relative, stat.st_mtime_ns)).fetchone()
            record = json.loads(previous[0]) if previous else inspect(path, root)
            if not previous:
                db.execute("INSERT OR REPLACE INTO samples VALUES (?, ?, ?, ?)",
                           (str(root), relative, stat.st_mtime_ns, json.dumps(record)))
                processed += 1
            roles[tonal.split("-", 1)[1] if tonal else record["role"]] += 1
        if full:
            previous_paths = db.execute("SELECT path FROM samples WHERE root=?", (str(root),)).fetchall()
            db.executemany("DELETE FROM samples WHERE root=? AND path=?",
                           [(str(root), path) for path, in previous_paths if path not in indexed])
    report = dict(files=sum(formats.values()), bytes=size, formats=formats, packs=packs,
                  indexed=len(indexed), processed=processed, sampleRoles=roles,
                  seconds=round(time.perf_counter()-started, 3))
    (INDEX.parent / "inventory.json").write_text(json.dumps(report, indent=2))
    return report


def playback_bank():
    root = os.environ.get("PULSE_SAMPLE_ROOT")
    if not root or not INDEX.exists():
        return {}
    directory = Path(root).resolve()
    with sqlite3.connect(INDEX) as db:
        rows = db.execute("SELECT payload FROM samples WHERE root=? ORDER BY path", (str(directory),))
        result = {}
        for (payload,) in rows:
            record = json.loads(payload)
            drum = record["role"]
            tonal = tonal_slot(record["name"]) if "subterra" in record["pack"].lower() else None
            role = tonal or drum
            path = directory / record["relative"]
            duration = record.get("duration", 0)
            compatible = (abs(duration - 32 * 60 / 124) < 0.05 if tonal else
                          drum in {"kick", "hat", "clap"} and not record["loop"] and 0.015 <= duration <= 0.8)
            if (role in result or not compatible or record.get("rate") is None
                    or not path.resolve().is_relative_to(directory) or not path.is_file()):
                continue
            result[role] = (path, {key: record[key] for key in ("name", "duration", "rate", "peak", "rms") if key in record})
        return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, default=os.environ.get("PULSE_SAMPLE_ROOT"))
    parser.add_argument("--full", action="store_true")
    args = parser.parse_args()
    if not args.root:
        parser.error("Set PULSE_SAMPLE_ROOT or pass --root")
    print(json.dumps(index(args.root, args.full), indent=2))
