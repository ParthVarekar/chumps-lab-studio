# The finished app: how it is built, and what was tested

State: 24 December 2026, version 0.1.0 (`T-0069`), with the new interface. It runs without Node, Python, FFmpeg or an internet connection. There is a
build without GPL parts now. **It may not be given to customers yet:** two things are missing, listed at the end.

## Build it

```powershell
cd app; node ../node_modules/tsx/dist/cli.mjs scripts/pack.mts
```

25 seconds later there is a folder in `D:\ChumpsLabStudio\dist`. Start `Chumps Lab Studio.exe` in it. `--zip` packs it, `--msix` makes a package
for the Microsoft Store (not signed; the Store signs it).

| Part | Size | Where it comes from |
|---|---:|---|
| Electron 45 | 323 MB | `node_modules/electron` |
| Chrome for rendering | 318 MB | the version Remotion wants |
| Python with OpenCV, ONNX Runtime and RapidOCR | 311 MB | the development environment, only what the editor loads (`scripts/lib/ai-runtime.mts`) |
| Whisper with the small English model | 161 MB | `D:\ChumpsLabStudio\vendor\whisper` |
| Sounds, brand icons, example | 87 MB | `library/sfx`, simple-icons, `app/assets/example` |
| Renderer, editor, server | 104 MB | this repository |
| FFmpeg | 455 MB | this PC's GPL build in a test build; 126 MB in one for customers |
| **Together** | **1.76 GB** | 833 MB as a zip |

**For customers** (no GPL parts, 1.54 GB):

```powershell
cd app; node ../node_modules/tsx/dist/cli.mjs scripts/pack.mts --distribution --ffmpeg=D:/ChumpsLabStudio/vendor/ffmpeg-lgpl/ffmpeg-n7.1.5-12-g1fdbca85aa-win64-lgpl-shared-7.1
```

The FFmpeg in it is BtbN's shared LGPL build of 7.1.5 (downloaded 23 Dec 2026 with the owner's OK, checksum `0f376f96…92c5d0`). Its licence, and where its
source is, stand in `resources/bin/FFMPEG-LICENSE.txt`. Without the graphics card it encodes through Windows (Media Foundation) or OpenH264, not x264.

`build-info.json` in the folder says what is inside and names everything that must not be passed on. A build for customers
(`--distribution`) stops if there is anything GPL in it, and any build stops if a program needs a library that a fresh Windows does not have.

## What is tested, and how

`app/test/packaged-smoke.test.mts` starts the finished app the way a customer does and uses it, 36 checks in 3.5 minutes. The PC is made to
look new: nothing but Windows in the path, an empty user profile, a user called "Jörg Müller" with a space and an umlaut in every path.

| Step | Result |
|---|---|
| Window appears | 0.6 s; the editor in it after 14 s the first time (Windows checks the new program), 2 s after that |
| First question: where to store everything | The app starts again by itself and uses that folder; it does not ask twice |
| "Try it with an example" | 36 s of recording are listened to, read and edited in 20 s; the sentence said twice is gone |
| Import, cut, title, a frame, export | 6 s of 720p in 13 s on the processor |
| Auto Edit of a raw recording of 2:24 | 138 s the first time, without a graphics card |
| Transcribing 2:21 with the speech pack | 10 s |
| `cls.cmd`, and an agent over MCP | Answer |
| Second start while it runs | Brings the open window to the front |
| Closing | Nothing it started is left running, nothing is left in the temp folder |

**Found and fixed by this:** the question for the storage folder never appeared; the first project would have gone into another folder than
the later ones; projects were kept in a hidden folder that uninstalling a Store app deletes; on a PC without Microsoft's C++ runtime none of
the AI features would have started; reading the screen took more than five times the length of a recording without a graphics card (now
0.8 times); "Install" for the speech pack led nowhere, so Whisper comes along instead.

**Not tested:** a really new PC or a virtual machine (this one has the C++ runtime, so its absence is checked by reading what every program
file asks for); Windows 10; a PC with an AMD or Intel graphics card; the installed Store package; other languages.

## Before the first customer

1. **Remotion's licence** for an app that is sold (`T-0031`).
2. **A signature.** Without one, Windows warns before the first start. The Microsoft Store signs for free (`T-0032`: a developer account); for a
   download from a website a certificate has to be bought.

After that: [clean PC checklist](packaging-plan.md) items on a virtual machine or a friend's PC, and the [buyer documents](../buyer/README.md).
