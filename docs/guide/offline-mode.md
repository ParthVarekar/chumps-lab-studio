# Strict Offline Mode

Turn it on when nothing may leave your computer: client footage under NDA, a recording that shows secrets, or a PC without internet.

*File > Settings > Privacy > Strict Offline Mode*, then start the program again. In *Settings* you see that it is on.

## What it does

- Every connection to another computer is refused, before anything is sent. The check sits underneath all parts of the program.
- The AI assistant uses only a model that runs on this PC.
- Nothing is downloaded.

## What still works

Everything that runs on your PC: editing, Auto Edit, listening, reading the screen, exporting, and a local AI model.

## What doesn't

Online AI models, downloads of additional parts, and looking up a licence key. A key stays valid for 30 days without being looked up.

## Limits

- FFmpeg and the browser that draws the frames are separate programs which the check doesn't cover. They only get files of your project, never a web address.
- A link you click opens in your normal browser.

## For developers

`CLS_OFFLINE=1` does the same, `CLS_OFFLINE_ALLOW=192.168.1.20` lets one address through (a model server on your network). It is enforced in
`app/server/offline.ts`, `sidecar/src/cls_sidecar/offline.py` and the Electron window; `app/test/offline.test.mts` proves all three.
