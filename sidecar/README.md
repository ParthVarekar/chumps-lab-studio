# cls-sidecar

The Python side of Chumps Lab Studio. The editor starts it as a program for one job at a time. Setting it up is in
[set up from source](../docs/dev/setup.md).

| Module (`src/cls_sidecar/`) | What it does |
|---|---|
| `asr.py`, `asr_whisper.py`, `word_times.py` | Writes down what is said, with a time for every word (Parakeet or Whisper) |
| `ocr.py` | Reads the text on the screen |
| `pointer.py` | Follows the pointer, clicks and shortcuts while the screen is recorded |
| `footage.py`, `smartzoom.py` | Finds where something moves, and what to zoom to |
| `steady.py` | Measures how a camera shook |
| `redact.py` | Finds passwords and addresses on the screen |
| `style_probe.py` | Measures the style of a video you show it |
| `film_voice.py`, `film_sound.py`, `film_look.py` | Voice, sounds and screen reading for films |
| `tts.py`, `vocab.py` | Speech from text, and how code words are said |
| `offline.py`, `paths.py` | Strict Offline Mode, and where heavy files go |
| `ingest.py`, `planner.py`, `compiler.py`, `prototype.py`, `qa.py`, `merge.py`, `gateway.py` | The older auto edit, where a model proposes every change ([how](../docs/ai/auto-edit.md)) |

## Where things are kept

The virtual environment, the download caches and the models are large. On the owner's PC the environment is
`D:\ChumpsLabStudio\envs\sidecar`, linked here as `.venv`; the caches are set in `pyproject.toml` and by `paths.py`.
`CLS_STUDIO_ROOT` moves the studio folder. Set up again after a fresh clone:

```powershell
uv venv D:\ChumpsLabStudio\envs\sidecar --python 3.12
cmd /c mklink /J .venv D:\ChumpsLabStudio\envs\sidecar
uv sync
```

Without a D: drive, plain `uv sync` is enough once `UV_CACHE_DIR` points somewhere else.

## Checks

```powershell
uv run python -m cls_sidecar.gpu_check
```

The tests are in `tests/`; the release check of the app runs them ([testing](../docs/dev/testing.md)).
