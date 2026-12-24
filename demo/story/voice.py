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
PUFFS = [.03 + i * .228 + (i > 2) * .34 for i in range(6)]  # When each breath starts.
REST = .8  # The narrator hardly breathes between sentences. Only the long silences stay as they are.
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
    sound = sound[max(0, loud[0] - 200): loud[-1] + 900]
    return sound if phonemes else lively(sound)


def seconds(n):  # The time of each of n numbers.
    return np.arange(int(n * RATE)) / RATE


def soft(noise, width):  # Makes noise duller by averaging neighbours.
    return np.convolve(noise, np.ones(width) / width, "same")


def pitch_of(sound, step=240, size=720):  # How high the voice is, 100 times a second. 0 = no voice there.
    out = []
    for i in range(0, len(sound) - size - 320, step):
        part = sound[i: i + size]
        match = [float(np.dot(part, sound[i + lag: i + lag + size]) / np.sqrt(np.dot(part, part) * np.dot(sound[i + lag: i + lag + size], sound[i + lag: i + lag + size]) + 1e-9)) for lag in range(100, 320, 2)]
        best = int(np.argmax(match))
        out.append(24000 / (100 + 2 * best) if match[best] > .6 else 0)
    return np.array(out)


def lively(sound):  # Makes high parts higher and low parts lower, so the voice sounds excited and not read from paper.
    pitch = pitch_of(sound)
    known = np.flatnonzero(pitch)
    if len(known) < 5:
        return sound
    middle = np.median(pitch[known])
    curve = np.interp(np.arange(len(pitch)), known, np.clip(pitch[known] / middle, .7, 1.5))
    curve = np.convolve(np.pad(curve, 6, "edge"), np.ones(13) / 13, "valid") ** .45  # Smooth, so one wrong value does no harm.
    speed = np.interp(np.arange(len(sound)), np.arange(len(curve)) * 240 + 360, np.clip(curve, .8, 1.35))
    places = np.cumsum(speed) - speed[0]  # Where to read next. Reading faster makes it higher.
    return np.interp(places[places < len(sound) - 1], np.arange(len(sound)), sound)


def huss(word, dice):  # Three fast breaths, twice. Each: a push of air, a short "uh" that jumps up and falls, and a sharp "s".
    pitch = pitch_of(word)
    voiced = np.flatnonzero(pitch)
    vowel = word[voiced[0] * 240: voiced[-1] * 240 + 720]  # Only the "uh" of the voice.
    out = np.zeros(int(1.78 * RATE))
    for i in range(6):
        t = seconds(.125)
        x = t / t[-1]
        speed = 1.02 + .55 * np.sin(np.pi * x ** .8) + (i % 3 == 2) * .12  # The pitch goes up and down again. The third one is the highest.
        places = np.cumsum(speed)
        there = np.abs((places + len(vowel) - 1) % (2 * len(vowel) - 2) - (len(vowel) - 1))  # At the end of the vowel, read it backwards.
        uh = np.interp(there, np.arange(len(vowel)), vowel)
        uh = uh + 3 * (uh - soft(uh, 7))  # Brighter, like a shout.
        uh = np.tanh(uh / np.abs(uh).max() * 2.2) * np.minimum(1, t / .012) * np.minimum(1, (t[-1] - t) / .03)  # A little rough, like somebody out of breath.
        air = dice.normal(size=int(.2 * RATE))
        time_ = np.arange(len(air)) / RATE
        breath = (soft(air, 4) - soft(air, 26)) * np.minimum(1, time_ / .02) * np.exp(-np.maximum(0, time_ - .05) * 30) * .2
        hiss = air[: int(.075 * RATE)]
        hiss = (hiss - soft(hiss, 4)) * np.sin(np.pi * np.arange(len(hiss)) / len(hiss)) * .6  # The "s": only the high part of the noise.
        start = PUFFS[i]
        for sound, at in ((breath * .5, 0), (uh * .36, .03), (hiss * .5, .145)):
            s = int((start + at) * RATE)
            out[s: s + len(sound)] += sound[: len(out) - s]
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
                rest *= REST if rest < .6 else 1
            long, words = len(sound) / RATE, shown.split()
            size = np.cumsum([0] + [len(w) + 2 for w in words]) / sum(len(w) + 2 for w in words)  # Longer words take longer.
            starts = PUFFS if line == HUSS else long * size
            chapter["lines"].append({"start": round(now, 3), "end": round(now + long, 3), "words": [[w, round(now + s, 3)] for w, s in zip(words, starts)]})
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
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(TAKES / "mix.wav"), "-af", "loudnorm=I=-16:TP=-2:LRA=11,aresample=44100,alimiter=limit=0.7:level=false", "-ar", "44100", "-ac", "1", "-b:a", "112k", str(OUT / "story.mp3")], check=True)
    (OUT / "story.json").write_text(json.dumps({"length": round(total, 3), "chapters": chapters}, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print("done:", round(total, 1), "seconds,", (OUT / "story.mp3").stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
