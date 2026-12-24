"""WHAT: makes the sound of the front page story: the narrator, the "huss" breaths, the music and the effects.
WHY: every sound is made here, so nothing is copied from someone else's video.
HOW: the free Kokoro voice (Apache 2.0 licence) reads LINES on this computer. Then the film gets two files:
     ../src/control/story.mp3 (the sound) and ../src/control/story.json (when each word is spoken).
RUN: python voice.py MODEL.onnx VOICES.bin     (needs: pip install kokoro-onnx soundfile, and ffmpeg)
SAFE TO CHANGE: LINES. Spoken parts are kept in .takes/, so only new sentences are read again.
"""
import hashlib  # Names the kept takes.
import json  # Writes the word times.
import subprocess  # Starts ffmpeg.
import sys  # Reads the two model paths.
import time  # Shows how long a sentence takes.
from pathlib import Path  # File paths.

import numpy as np  # Sound is a list of numbers.
import soundfile as sf  # Reads and writes sound files.

HERE = Path(__file__).parent
OUT = HERE.parent / "src" / "control"
TAKES = HERE / ".takes"
VOICE, FAST = "am_adam", 1.33  # Playing the voice faster also makes it higher. That is the sound of these videos.
RATE = int(24000 * FAST)  # Kokoro makes 24,000 numbers a second. We play more of them per second.

HUSS = "huss"  # Three breaths, twice.
# One list per chapter. A line is (what is said, what is shown, silence after it in seconds).
LINES = [
    [("In this town,", "In this town,", .1), ("every payment gets a reply.", "every payment gets a reply.", .32), ("Except mine.", "Except mine.", .3), HUSS],
    [("You see, I am a payment.", "You see, I am a payment.", .28), ("Four hundred ninety nine rupees.", "₹499.", .32), ("Before I go anywhere,", "Before I go anywhere,", .1),
     ("the town writes down my name.", "the town writes down my name.", .34), ("Click pay twice?", "Click Pay twice?", .3), ("Same name.", "Same name.", .28), ("Still one of me.", "Still one of me.", .5)],
    [("Then the router picks my bank.", "Then the router picks my bank.", .3), ("It knows who answers,", "It knows who answers,", .12), ("and who keeps failing.", "and who keeps failing.", .34),
     ("Today, it says bravo.", "Today, it says bravo.", .3), HUSS],
    [("Bravo takes the money.", "Bravo takes the money.", .4), ("And then,", "And then,", .7), ("nothing.", "nothing.", 2.4), ("Not a yes.", "Not a yes.", .35), ("Not a no.", "Not a no.", .9)],
    [("Now, a careless town", "Now, a careless town", .1), ("would just send me again.", "would just send me again.", .35), ("And the customer pays twice.", "And the customer pays twice.", .8)],
    [("But not this town.", "But not this town.", .35), ("This town waits.", "This town waits.", .4), ("And the recovery worker goes to ask.", "And the recovery worker goes to ask:", .35),
     ("Did you take the money?", "did you take the money?", .9)],
    [("Bravo says yes.", "Bravo says yes.", .35), ("So I am paid.", "So I am paid.", .3), ("One time.", "One time.", .3), HUSS],
    [("Then they count everything.", "Then they count everything.", .32), ("Our books.", "Our books.", .28), ("The banks' books.", "The banks' books.", .4), ("Zero rupees difference.", "₹0.00 difference.", .9)],
    [("So go on.", "So go on.", .3), ("Break a bank.", "Break a bank.", .25), ("Lose a reply.", "Lose a reply.", .25), ("Click pay twice.", "Click Pay twice.", .4), ("In this town,", "In this town,", .1),
     ("the money still adds up.", "the money still adds up.", .35), HUSS],
]


def take(engine, text, phonemes=False):  # One spoken part. Read once, then kept.
    file = TAKES / (hashlib.sha1(f"{VOICE}{text}".encode()).hexdigest()[:12] + ".wav")
    if not file.exists():
        sound, _ = engine().create(text, voice=VOICE, speed=1.0, is_phonemes=phonemes)
        sf.write(file, sound, 24000)
        print(time.strftime("%H:%M:%S"), "read:", text, flush=True)
    sound = sf.read(file)[0]
    loud = np.flatnonzero(np.abs(sound) > .012)  # Cut the silence at both ends.
    return sound[max(0, loud[0] - 200): loud[-1] + 900]


def seconds(n):  # The time of each of n numbers.
    return np.arange(int(n * RATE)) / RATE


def soft(noise, width):  # Makes noise duller by averaging neighbours.
    return np.convolve(noise, np.ones(width) / width, "same")


def huss(word, dice):  # Two times three breaths: the voice plus a puff of air.
    out = np.zeros(int(2.15 * RATE))
    for i in range(6):
        start = int((.05 + i * .32 + (i > 2) * .12) * RATE)
        t = seconds(.27)
        air = dice.normal(size=len(t))
        air = (soft(air, 5) - soft(air, 23)) * np.minimum(1, t / .015) * np.exp(-t * 11) * .75  # Starts sharp, ends soft.
        part = word[: int(.3 * RATE)] * .8
        for sound in (air, part):
            out[start: start + len(sound)] += sound[: len(out) - start]
    return out


def note(pitch, long=.5):  # One soft wooden note, like a marimba.
    t = seconds(long)
    f = 440 * 2 ** ((pitch - 69) / 12)
    return (np.sin(2 * np.pi * f * t) + .35 * np.sin(2 * np.pi * f * 3.93 * t) * np.exp(-t * 28)) * np.exp(-t * 8) * np.minimum(1, t / .004)


def main():
    model = []

    def engine():  # The voice is only loaded when a sentence is new.
        if not model:
            from kokoro_onnx import Kokoro
            model.append(Kokoro(sys.argv[1], sys.argv[2]))
            print("voice loaded", time.strftime("%H:%M:%S"), flush=True)
        return model[0]

    TAKES.mkdir(exist_ok=True)
    dice = np.random.default_rng(7)  # The same "random" noise every time.
    breath = huss(take(engine, "hˈʌs!", True), dice)
    voice, chapters, now = [], [], .25
    voice.append(np.zeros(int(now * RATE)))
    for lines in LINES:
        chapter = {"start": round(now, 3), "lines": []}
        for line in lines:
            if line == HUSS:
                sound, shown, rest = breath, "Huss, huss, huss! Huss, huss, huss!", .3
            else:
                sound, (_, shown, rest) = take(engine, line[0]), line
            long, words = len(sound) / RATE, shown.split()
            size = np.cumsum([0] + [len(w) + 2 for w in words]) / sum(len(w) + 2 for w in words)  # Longer words take longer.
            chapter["lines"].append({"start": round(now, 3), "end": round(now + long, 3), "words": [[w, round(now + long * s, 3)] for w, s in zip(words, size)]})
            voice += [sound, np.zeros(int(rest * RATE))]
            now += long + rest
        chapter["end"] = round(now, 3)
        chapters.append(chapter)
    total = now + 1.2
    voice = np.concatenate([*voice, np.zeros(RATE * 2)])[: int(total * RATE)]
    voice = voice / np.abs(voice).max() * .8

    # The music: a small tune that stops when the reply is lost, and comes back when somebody goes to ask.
    music, beat = np.zeros(len(voice)), 60 / 118 / 2
    tune = [60, 67, 64, 67, 62, 69, 65, 69, 57, 64, 60, 64, 59, 67, 62, 67]
    quiet, hope, happy = chapters[3]["lines"][2]["start"] - .25, chapters[5]["lines"][2]["start"], chapters[6]["start"]
    for i in range(int(total / beat) - 4):
        t = i * beat
        if quiet <= t < hope:
            continue
        level = .5 if hope <= t < happy else 1
        for sound in ([note(tune[i % 16] + 12) * .5] + ([note(tune[i % 16 // 4 * 4] - 12, .8)] if i % 4 == 0 else [])):
            s = int(t * RATE)
            music[s: s + len(sound)] += (sound * level)[: len(music) - s]
    music *= .085

    # The effects, at the moments where something happens.
    effects = np.zeros(len(voice))

    def put(sound, at, level):
        s = int(at * RATE)
        effects[s: s + len(sound)] += (sound * level)[: max(0, len(effects) - s)]

    def bell(at, *pitches):
        for i, p in enumerate(pitches):
            put(note(p, 1.1), at + i * .09, .3)

    def swish(at, long):  # Air rushing past.
        t = seconds(long)
        put((lambda n: soft(n, 9) - soft(n, 60))(dice.normal(size=len(t))) * np.sin(np.pi * t / long) ** 2, at, .5)

    c = chapters
    bell(c[1]["lines"][3]["end"], 84, 88)  # The name is written down.
    swish(c[1]["lines"][4]["end"] + .1, .5)  # The second click bounces off.
    bell(c[2]["lines"][3]["start"] - .2, 79)  # The arrow points.
    t = seconds(1.1)
    put(np.sin(2 * np.pi * (150 * t - 45 * t ** 2)) * np.exp(-t * 3.2), quiet, .55)  # The lights go out.
    bell(c[6]["lines"][0]["end"], 79, 84, 88)  # Yes!
    swish(c[6]["lines"][2]["end"] + .1, 1.1)  # The jump over the bank.
    bell(c[7]["start"] - .35, 84, 91)  # Into the vault.
    for i in range(14):
        put(note(96 + i % 5, .3), c[7]["lines"][0]["start"] + .3 + i * .13, .07)  # Coins.
    bell(c[7]["lines"][3]["end"], 84, 88, 91)

    mix = voice + music + effects
    sf.write(TAKES / "mix.wav", np.clip(mix, -1, 1), RATE)
    sf.write(TAKES / "voice.wav", voice, RATE)  # Only the voice, to check the words.
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(TAKES / "mix.wav"), "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-ar", "44100", "-ac", "1", "-b:a", "80k", str(OUT / "story.mp3")], check=True)
    (OUT / "story.json").write_text(json.dumps({"length": round(total, 3), "chapters": chapters}, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print("done:", round(total, 1), "seconds,", (OUT / "story.mp3").stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
