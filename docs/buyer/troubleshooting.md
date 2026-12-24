# Troubleshooting

Look for what the program says. *Help > About > Copy for support* copies what stands about your PC, without file names or keys, for an e-mail.

## Starting

> The editor did not start

Close the window and start it again. If that doesn't help, the file named there says why. A virus scanner may hold back a new program for a while.

**The window stays empty for some seconds the first time.** Windows checks the new program. Later it takes about two seconds.

**Windows warns about an unknown publisher.** That is about the missing signature of a download. Only go on if you got the file from the page where you
bought it.

## Bringing in recordings

> This is not a video, a sound or a picture the editor can use.

The list behind it says what works. Save the recording as MP4, MOV, MKV or WebM. A whole folder can't be dropped, only the files in it.

> could not be read as media

The file is damaged or not finished, for example because the recording program was closed too early. Copy the file again, or make a new recording.

**A recording from a phone is prepared first.** Phones record with a changing frame rate, which would let sound and picture drift apart. The program makes a
steady copy in the project; your file stays as it is.

**A clip says Missing.** Its file was moved or deleted. Right-click it in the Project panel and choose *Find the Missing File…*.

## Recording

> The recording is saved, but there is no voice on it.

If you did speak, another microphone was chosen, or Windows keeps it from the program. Choose it in the Record window: the bar beside it moves when it hears
you. In Windows, look at *Settings > Privacy & security > Microphone* and allow it for desktop apps.

> Choose another shortcut for zooming.

Another program uses these keys already. Click on them in the Record window and press others, with `Ctrl` or `Alt`, or `F1` to `F12`.

## Auto Edit

> Nobody speaks in this sequence. Auto Edit follows the voice, so it needs a recording with speech.

Check that the recording has your voice on it: some recorders put the microphone on a second track. If you made it with **Record**, look at
[Your voice](../guide/recording.md#your-voice).

> Qwen is not running

Start the program that runs it and load a Qwen model, or choose **No model** in the Auto Edit window. That always works.

> An Auto Edit is already running. Wait for it, or stop it first.

*Stop* is in the Auto Edit window.

**Names are misspelled.** Correct the word in the *Text* panel; titles and captions follow.

## AI Assistant

> No AI model is connected. Connect one in File > Settings

The assistant is the only part that needs one. [Which ones work](system-requirements.md).

> The local model isn't running: nothing answers at

Start LM Studio, Ollama or llama.cpp, load a model, and in LM Studio switch on the server (*Developer*). *Try it* in the settings shows the models it offers.

> The AI model has too little room for this request.

Set the context length to 32768 or more in the program that runs the model and load it again. In Ollama it is a slider in its settings.

> The provider does not accept the key. Check it in File > Settings.

Copy the key again from the provider's page, and check that the right provider is chosen.

> The online AI model has reached its limit for now.

Wait, or look at your plan with the provider.

## Exporting

> Not enough free disk space on

Free some room on the drive with your projects. The folder `cache` inside the storage folder can be emptied when no export runs.

> Retrying the export with

The encoder of the graphics card failed, and the export goes on by itself with another one. If it happens often, update the driver or choose
*The processor* under *With*.

> An export is already running.

Wait for it, or cancel it on the Export page.

> no file. Find it in the Project panel first, or there will be a gap.

The recording of a clip was moved or deleted. Right-click it in the Project panel and choose *Find the Missing File…*.

**The sound is louder or quieter than in the editor.** The export brings it to -14 LUFS, what YouTube uses. Choose *Left alone* under *Loudness* to keep it as it is.

## Licence

> This key is not known. Copy all of it, from the first letter to the last.

It is in your account at the shop.

> This key is already used on as many PCs as it allows.

Remove it on a PC you no longer use: *Help > Licence… > Remove from this PC*, or in your account.

> The shop can't be reached. Check the internet connection and try again.

Your licence stays valid for 30 days without internet.

## Opening a project

> Studio project is locked by another edit. Retry shortly.

Another window or an agent is saving at this moment. Try again. After a crash the lock is taken over by itself.

> The project file was damaged, for example by a power cut.

There is nothing to do: the project was put together again from its saved steps, and you can go on. Look at the last few seconds of your work.

> The project file is damaged and can't be read

The steps are gone, too, for example because only a part of the folder was copied. Use a copy of the folder if you have one.

**You want an earlier state.** `Ctrl+Z` works across starts of the program, and the *History* panel lists every change.
