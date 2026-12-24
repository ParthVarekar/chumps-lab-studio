# AI models and settings

Open **Settings** on the start screen, or *File > Settings* (`Ctrl+,`) in the editor. It has the pages **Storage**, **AI models**,
**Speech**, **Add-ons** and **Privacy**.

## Do you need an AI model?

No. Recording, Auto Edit, the styles, all effects and export work without one. A model adds:

- **Auto Edit** can let it choose the lines that matter and name the chapters of longer videos.
- The **Assistant** panel: you write what you want changed, see it on the timeline, and apply it or not.
- **Graphics**: you describe an animated element that doesn't exist yet, such as "a speedometer at 78 %".

## AI models: a model on your own PC

Nothing leaves your PC this way.

1. Start LM Studio, Ollama or llama.cpp and load a model. Models under 7 billion parameters are usually too weak for editing.
2. Give it a context length of 32768 or more. Ollama's usual 4096 is too small.
3. In *Settings > AI models*, under **On this PC**, choose the program (its usual address is filled in) and press **Try it**. It lists the
   models it offers.

The choice **Qwen** in the Auto Edit window is for a Qwen model. With another model loaded it says so, and you can use **No model**
there. The Assistant uses whatever model is loaded.

## AI models: an online model with your own key

Under **Online, with your own key**, choose OpenRouter (a free model unless you enter another), OpenAI, Anthropic, or any service that
speaks OpenAI's language, and save your key. Windows keeps it encrypted for your user only.

The provider gets the words you say, the text on your screen and single pictures of your video, and bills you for what you use
unless the model is a free one.

## AI models: which one is asked

| Choice | What it does |
|---|---|
| The one on this PC first, then the online one | The usual choice |
| Only the one on this PC: nothing goes online | An online model is never used |
| The online one first | The model on your PC is the fallback |
| None | No model is used |

The Auto Edit window asks you each time who chooses the lines, and the one you pick decides alone: see [Auto Edit](auto-edit.md).

## Speech

Under **Who writes down what you say** you choose the speech recognition. Both run on your PC, so your voice is not sent anywhere.

- **Whisper** comes with the program and understands English. A larger model file, which you choose there, understands about 100
  languages.
- **Parakeet** is faster and knows 25 European languages, where its model is installed.

## Storage

**Where projects and videos go** changes the folder. Projects already there are not moved: copy the folder yourself if you want them
in the new place.

## Privacy

[Strict Offline Mode](offline-mode.md) refuses every connection to another computer. Switch it on under *Settings > Privacy*.
