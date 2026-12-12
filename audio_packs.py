"""Curated mixer selections from local sample folders."""
from functools import lru_cache
from hashlib import blake2s
import os
from pathlib import Path
import re

# Each selection keeps its tonal layers in the same key and at the source tempo.
# The folder is relative to PULSE_SAMPLE_ROOT. Asset values match WAV stems.
PACKS = {
    "house-air": ("House", "Air · Drivetime", 124, "A minor", 45, "Air /loops/music loops", {
        "full": "124_music_loop_drivetime_am", "synth": "124_music_loop_drivetime_am",
    }),
    "house-groova": ("House", "Groova · Bury", 125, "A♯ minor", 46, "Groova - Future Garage - Zenhiser", {
        "full": "125_music_loop_bury_a#m", "bass": "bass_synth_loop_bury_a#m", "synth": "pluck_synth_loop_bury_a#m",
        "drums": "drum_loop_groove_bury",
    }),
    "house-powder": ("House", "Powder · Daintree", 124, "E minor", 52, "Powder", {
        "full": "124_music_loop_daintree_em", "bass": "bass_loop_daintree_em",
        "synth": "piano_loop_daintree_em", "atmosphere": "pad_loop_daintree_em",
        "drums": "drum_loop_groove_daintree",
    }),
    "house-1": ("House", "Subterra · Burn", 124, "A minor", 45, "Subterra - Deep House - Zenhiser", {
        "full": "124_stem_full_mix_burn_am", "bass": "stem_bass_burn_am",
        "synth": "stem_pluck_burn_am", "atmosphere": "stem_chords_burn_am",
        "drums": "stem_drums_burn_am",
    }),
    "house-3": ("House", "Subterra · Beyond", 124, "F minor", 53, "Subterra - Deep House - Zenhiser", {
        "full": "124_stem_full_mix_beyond_fm",
        "drums": "stem_drums_beyond_fm", "bass": "stem_bass_beyond_fm",
        "synth": "stem_pluck_beyond_fm", "atmosphere": "stem_chords_main_beyond_fm",
    }),
    "lofi-1": ("Lo-fi", "Lo-fi & Chill 1 · 001", 88, "E minor", 52, "Lofi & Chill - Part 1 - Zenhiser", {
        "full": "001 full mix 88bpm em", "bass": "001 (a) bassline 88bpm em",
        "drums": "001(a) drum beat 88bpm",
    }),
    "lofi-3": ("Lo-fi", "Lo-fi & Chill 1 · 002", 77, "D minor", 50, "Lofi & Chill - Part 1 - Zenhiser", {
        "full": "002 full mix 77bpm dm",
    }),
    "lofi-chill-2": ("Lo-fi", "Lo-fi & Chill 2 · 001", 88, "E minor", 52, "Lofi & Chill - Part 2- Zenhiser", {
        "synth": "001 (a) synth loop 88bpm em",
    }),
    "lofi-hip-hop-3": ("Lo-fi", "Lo-fi Hip Hop 3 · 001", 80, "F♯", 54, "Lofi Hip Hop 3 - Zenhiser", {
        "full": "001 full mix 80bpm f#", "bass": "001 bassline 80bpm f#", "synth": "001 synth loop 80bpm f#",
    }),
    "lofi-serene": ("Lo-fi", "Serene · 004", 63, "D minor", 50, "Serene - Lofi Hip Hop - Zenhiser", {
        "full": "full mix - 004 songstarter 63bpm dm", "bass": "006 bassline 63bpm dm",
        "synth": "001 piano 63bpm dm", "atmosphere": "003 pad 63bpm dm",
        "drums": "015 drums 63bpm dm",
    }),
    "lofi-solace": ("Lo-fi", "Solace · Circle", 60, "D minor", 50, "Solace - Ambient - Zenhiser", {
        "full": "60_music_loop_circle_dm", "bass": "bass_synth_loop_circle_dm",
        "synth": "keys_synth_loop_circle_dm", "atmosphere": "pad_synth_loop_circle_dm",
        "drums": "drum_loop_groove_circle",
    }),
    "edm-devmelodies": ("EDM", "DEVMELODIES · 001", 140, "G minor", 55, "DEVMELODIES copy", {
        "full": "001_full_loop_140bpm_g_minor", "bass": "001_a__bass_loop_140bpm_g_minor",
        "synth": "001_synth_loop_140bpm_g_minor",
        "drums": "001_a__drum_loop_140bpm_g_minor",
    }),
    "edm-magnetic": ("EDM", "Magnetic 3 · 001", 136, "B minor", 47, "Magnetic - Part 3 - Zenhiser", {
        "full": "001 full mix 136bpm b min", "synth": "001 brass loop 136bpm b min -",
    }),
    "edm-rokit": ("EDM", "Rokit V2 · Bassface", 130, "D minor", 50, "Rokit V2 - Zenhiser", {
        "full": "stem_full_mix_bassface_dm", "bass": "stem_bass_bassface_dm",
        "synth": "stem_lead1_bassface_dm", "atmosphere": "stem_pad1_bassface_dm",
        "drums": "stem_drums_bassface_dm",
    }),
    "trap-blaze": ("Trap", "Blaze · Bussin", 120, "F♯ minor", 54, "Blaze", {
        "full": "120_music_loop_bussin_f#min", "bass": "bass_synth_loop_bussin_f#min",
        "synth": "synth_loop_bussin_f#min",
        "drums": "drum_loop_groove_bussin",
    }),
    "trap-dusty": ("Trap", "Dusty 1 · 001", 104, "C minor", 48, "Dusty - Part 1 - Zenhiser", {
        "full": "001 full mix loop 104bpm c minor",
        "kick": "001 kick -", "hat": "001 hi hat -", "clap": "001 clap -",
    }),
    "trap-pressure": ("Trap", "Pressure · Deepforest", 172, "D major", 50, "Pressure - Drum n Bass - Zenhiser", {
        "full": "172_music_loop_deepforest_dmaj", "bass": "bass_synth_loop_deepforest_dmaj",
        "synth": "lead_synth_loop_deepforest_dmaj",
        "drums": "drum_groove_deepforest",
    }),
    "trap-1": ("Trap", "Ravage · 001", 150, "E", 52, "Ravage - Trap - Zenhiser", {
        "full": "001 full mix 150bpm e", "bass": "001 bass loop 150bpm e", "synth": "001 synth loop 150bpm e",
    }),
    "trap-3": ("Trap", "Ravage · 002", 150, "D", 50, "Ravage - Trap - Zenhiser", {
        "full": "002 full mix 150bpm d -",
    }),
    "trap-tremor": ("Trap", "Tremor · Tearoutish", 160, "D minor", 50, "Tremor - Halftime - Zenhiser", {
        "full": "160_music_loop_tearoutish_dm", "bass": "bass_synth_loop_tearoutish_dm",
        "synth": "synth_loop_tearoutish_dm",
        "drums": "drum_loop_groove_tearoutish",
    }),
    "garage-delectable": ("Future garage", "Delectable Future 1 · 001", 75, "G♯", 44, "Delectable Future - Part 1 - Zenhiser", {
        "full": "001 full mix 75bpm g#", "bass": "001 ghetto sub loop 75bpm g#", "clap": "001 layered snare -",
        "drums": "001(a) drum loop 75bpm g#",
    }),
    "garage-2": ("Future garage", "Future Garage 2 · 001", 134, "C minor", 48,
                 "Future Garage - Part 2 - Zenhiser/FUTUREGARAGE - Loops - Full Mix", {
        "full": "001 full mix 134bpm cm",
    }),
    "garage-3": ("Future garage", "Future Garage 2 · 002", 115, "A♭ minor", 44,
                 "Future Garage - Part 2 - Zenhiser/FUTUREGARAGE - Loops - Full Mix", {
        "full": "002 full mix 115bpm abm",
    }),
}

DRUMS = {"kick": ("kick",), "hat": ("hi hat", "hihat", "hat"), "clap": ("clap", "snare")}


@lru_cache(maxsize=None)
def _wav_files(folder, root):
    if not folder.is_dir() or not folder.resolve().is_relative_to(root):
        return ()
    return tuple(path for path in sorted(folder.rglob("*"))
                 if path.suffix.lower() == ".wav" and not path.is_symlink()
                 and path.is_file() and path.resolve().is_relative_to(root))


@lru_cache(maxsize=1)
def _catalog(root):
    catalog = {}
    for identifier, (genre, label, bpm, key, note, relative, fragments) in PACKS.items():
        assets = {}
        drum_hits = {}
        for path in _wav_files(root / relative, root):
            name = path.stem.lower()
            for role, fragment in fragments.items():
                if fragment in name:
                    assets.setdefault(role, path)
            parent = path.parent.name.lower()
            if any(marker in parent for marker in ("drum hits", "one shot", " - drums - ")):
                words = name.replace("_", " ").split(maxsplit=1)
                if len(words) == 2 and words[0].isdigit():
                    for role, prefixes in DRUMS.items():
                        if words[1].startswith(tuple(token + " " for token in prefixes)):
                            drum_hits.setdefault(role, path)
        if fragments.keys() != {"full"}:
            for role, path in drum_hits.items():
                assets.setdefault(role, path)
        if assets:
            catalog[identifier] = {
                "id": identifier, "genre": genre, "label": label, "bpm": bpm, "key": key, "root": note,
                "full": "full" in assets, "kit": bool(assets.keys() - {"full"}),
                "roles": sorted(assets), "assets": assets,
            }
    _wav_files.cache_clear()
    return catalog


def catalog():
    root = os.environ.get("PULSE_SAMPLE_ROOT")
    return _catalog(Path(root).resolve()) if root else {}


NOTE = r"([a-g][#b]?)(?:\s*(minor|min|major|maj|m))?"
TEMPO = re.compile(r"(?:^|\s)([6-9]\d|1\d\d)\s*bpm\b")
NOTES = {"c": 0, "d": 2, "e": 4, "f": 5, "g": 7, "a": 9, "b": 11}


def sample_metadata(path):
    name = re.sub(r"[_-]", " ", path.stem.lower())
    folder = re.sub(r"[_-]", " ", path.parent.name.lower())
    if re.search(r"full\s+mix|music\s+loop|full\s+loop|fx\s+trail", name):
        return None
    hits = "one shot" in folder or "drum hit" in folder or "one shot" in name
    if hits or folder.strip() in {"kick", "kicks", "clap", "claps", "snares", "hi hats", "hats", "percussion"}:
        roles = {
            "kick": r"\bkicks?\b", "clap": r"\b(?:claps?|snares?|snaps?)\b",
            "hat": r"\b(?:hi\s*hat|hats?)\b", "perc": r"\bpercussion\b",
            "fx": r"\b(?:fx|foley)\b", "bassHit": r"\bbass\b", "synthHit": r"\b(?:synth|instrument)\b",
        }
        role = next((key for key, pattern in roles.items() if re.search(pattern, folder + " " + name)), None)
        if role in {"bassHit", "synthHit"}:
            if re.search(r"\bchord\b", name):
                return None
            note = re.search(r"(?:\s)" + NOTE + r"(?=\s*(?:\d{2,3}(?:\s*bpm)?\b|\s+(?:[a-z]{4,}|zenhiser)|$))",
                             name)
            if not note or note[2]:
                return None
            return {"role": role, "pitch": pitch_class(note[1])}
        return {"role": role} if role else None
    if "loop" not in folder + " " + name and "stem" not in name:
        return None
    tempo = TEMPO.search(name) or re.match(r"(?:\d{3}\s+)?([6-9]\d|1\d\d)\s+(?:stem|bass|synth|pad|piano|drum|lead|pluck)", name)
    if not tempo:
        return None
    bpm = int(tempo[1])
    if re.search(r"drum\s+(?:beats?|loops?|groove)|stem\s+drums", folder + " " + name):
        return {"role": "break", "bpm": bpm}
    match = re.search(r"\b(?:bass(?:line)?|sub|pad|atmosphere|keys|pluck|lead|piano|synth|brass)\b", name)
    if not match:
        return None
    note = re.search(NOTE + r"(?=\s+(?:[a-z]{3,}|zenhiser)|\s*$)", name[tempo.end():])
    if not note or not note[2]:
        return None
    role = {"bass": "bassLoop", "bassline": "bassLoop", "sub": "bassLoop",
            "pad": "texture", "atmosphere": "texture"}.get(match[0], "melody")
    return {"role": role, "bpm": bpm, "pitch": pitch_class(note[1]),
            "mode": "major" if note[2].startswith("maj") else "minor"}


def pitch_class(note):
    return (NOTES[note[0]] + note.count("#") - note.count("b", 1)) % 12


@lru_cache(maxsize=1)
def _instrument_library(root):
    library = {}
    folders = {relative.split("/")[0]: genre for genre, _, _, _, _, relative, _ in PACKS.values()}
    for folder, genre in folders.items():
        for path in _wav_files(root / folder, root):
            metadata = sample_metadata(path)
            if not metadata:
                continue
            identifier = blake2s(os.fsencode(path.relative_to(root)), digest_size=8).hexdigest()
            library[identifier] = {
                **metadata, "id": identifier, "genre": genre,
                "pack": re.sub(r"\s*-\s*Zenhiser$", "", folder),
                "label": re.sub(r"\s+Zenhiser$", "", re.split(r"\s+-\s+", path.stem)[0].replace("_", " ")),
                "path": path,
            }
    _wav_files.cache_clear()
    return library


def instrument_library():
    root = os.environ.get("PULSE_SAMPLE_ROOT")
    return _instrument_library(Path(root).resolve()) if root else {}


@lru_cache(maxsize=1)
def instrument_manifest(root):
    return [{key: value for key, value in asset.items() if key != "path"}
            for asset in _instrument_library(root).values()]


def available_instruments():
    root = os.environ.get("PULSE_SAMPLE_ROOT")
    return instrument_manifest(Path(root).resolve()) if root else []
