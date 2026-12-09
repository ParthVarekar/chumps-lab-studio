# Strict Offline Mode

Turn it on when nothing may leave your computer: client footage under NDA, a recording that shows secrets, or a machine with no internet.

```powershell
$env:CLS_OFFLINE = '1'
cd app
node ../node_modules/tsx/dist/cli.mjs server/main.ts
```

Set it the same way before starting the desktop app. The server prints *Strict Offline Mode is on* when it starts.

## What it guarantees

- **The editor server** (`app/server/offline.ts`) refuses every connection, DNS lookup and web request that isn't to this computer (`localhost`, `127.x`, `::1`). It refuses before any packet is sent. The check sits underneath every library, so a code path we forgot can't get around it.
- **The Python sidecar** (`sidecar/src/cls_sidecar/offline.py`) does the same for transcription, OCR, the planner and the model gateway.
- **The desktop window** (Electron) cancels any request to another host.
- **The AI uses only the local model** (`CLS_AI=qwen`). Model libraries are told not to download (`HF_HUB_OFFLINE` and friends), so they use what's already on disk.

`app/test/offline.test.mts` proves it in all three places: remote requests, sockets and DNS fail with `CLS_OFFLINE_BLOCKED`, and local traffic still works.

## What still works

Everything that runs on your machine: editing, the local Qwen server, transcription and OCR (once their models are downloaded), previews and exports.

## What doesn't

Cloud models (OpenRouter), first-time model downloads, and anything else that needs the internet. Download models once while you're online, before turning the mode on.

**Allowing your own server:** to use a model server elsewhere on your network, add its address to `CLS_OFFLINE_ALLOW`, for example `CLS_OFFLINE_ALLOW=192.168.1.20`.

## Limits

- **FFmpeg and the headless Chrome** used for rendering are separate programs, and the guard can't patch them. They only read the project's local files, and the editor never gives them a web address.
- **A link you click** opens in your normal browser. That's you, not the app.
