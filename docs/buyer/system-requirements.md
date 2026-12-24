# What your PC needs

| | Needed | Good to know |
|---|---|---|
| **Windows** | 11, 64 bit | Windows 10 has not been tested. There is no version for Mac or Linux. |
| **Processor** | any from the last years | It was tested on an Intel Core 7 with 16 threads. |
| **Memory** | tested with 24 GB | Auto Edit is about twice as fast with 5 GB or more free: close your browser and other large programs. |
| **Graphics card** | not needed | An NVIDIA, Intel or AMD card with a video encoder takes over the encoding. If it fails, the export goes on without it. |
| **Drive** | 2 GB for the program | Recordings are copied into the project, so plan for them twice, plus room for exports. An SSD helps. |
| **Internet** | not needed | Only for an online AI model of your own and for activating a licence key. |

## How long things take

Measured on the PC above, **without** using its graphics card:

| | Time |
|---|---|
| Starting | 2 seconds (about 15 the very first time) |
| Auto Edit of a recording of 2:24 | 2:30; with little free memory 5:10 |
| Listening to 2:21 of speech | 10 seconds |
| Exporting 1:48 with effects, 1080p | 17 to 21 seconds on the graphics card of the test PC (RTX 5050 laptop) |
| Exporting 30 seconds of it on the Intel graphics of that PC | 12 to 14 seconds |
| Exporting one minute of 4K | 22 seconds on that card |
| Exporting without any graphics card | About 9 pictures a second: one minute takes 3 to 4 |
| Recording the screen, 1920 × 1200 | 30 pictures a second, all of them in time. 60 can be chosen, but was not measured |
| Exporting one minute in 1080p that is full of effects | about 2:20 |

Exporting again after a small change only renders what changed.

## Languages

Listening works in **English** out of the box. For other languages, choose a larger Whisper model in *Settings > Speech*; you have to get
that model yourself. The editor itself is in English.

## An AI model is optional

Auto Edit, the styles and all effects work without one. With a model, Auto Edit chooses the lines to show better, and the **AI Assistant** works: you
write what you want changed. There are two ways, both in *File > Settings > AI models*:

- **On your PC**, with LM Studio, Ollama or llama.cpp. Free and private. It was measured with Qwen4 35B (3 billion active parameters) on a card with
  8 GB. Give the model a context length of 32768 or more; Ollama's normal setting of 4096 is too small.
- **Online with your own key**, from OpenRouter, OpenAI, Anthropic or a compatible provider. The provider bills you, and gets the spoken words,
  text on the screen and single pictures of your video.
