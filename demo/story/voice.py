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

HERE = Path(__file__).parent  # The folder of this file.
OUT = HERE.parent / "src" / "control"  # Where the page looks for the sound.
TAKES = HERE / ".takes"  # The kept sentences.
VOICE, FAST = "am_adam", 1.33  # Playing the voice faster also makes it higher. That is the sound of these videos.
RATE = int(24000 * FAST)  # Kokoro makes 24,000 numbers a second. We play more of them per second.

HUSS = "huss"  # Three breaths, twice.
PUFFS = [.03 + i * .228 + (i > 2) * .34 for i in range(6)]  # When each breath starts.
REST = .8  # The narrator hardly breathes between sentences. Only the long silences stay as they are.
# One list per chapter. A line is (what is said, what is shown, silence after it in seconds).
LINES = [
    # Chapter 1: the kid says what is wrong.
    [("In this town,", "In this town,", .1), ("every payment gets a reply.", "every payment gets a reply.", .32), ("Except mine.", "Except mine.", .3), HUSS],
    # Chapter 2: the name is written down.
    [("You see, I am a payment.", "You see, I am a payment.", .28), ("Four hundred ninety nine rupees.", "₹499.", .32), ("Before I go anywhere,", "Before I go anywhere,", .1),
     ("the town writes down my name.", "the town writes down my name.", .34), ("Click pay twice?", "Click Pay twice?", .3), ("Same name.", "Same name.", .28), ("Still one of me.", "Still one of me.", .5)],
    # Chapter 3: the router picks a bank.
    [("Then the router picks my bank.", "Then the router picks my bank.", .3), ("It knows who answers,", "It knows who answers,", .12), ("and who keeps failing.", "and who keeps failing.", .34),
     ("Today, it says bravo.", "Today, it says bravo.", .3), HUSS],
    # Chapter 4: the reply is lost.
    [("Bravo takes the money.", "Bravo takes the money.", .4), ("And then,", "And then,", .7), ("nothing.", "nothing.", 2.4), ("Not a yes.", "Not a yes.", .35), ("Not a no.", "Not a no.", .9)],
    # Chapter 5: what a careless system would do.
    [("Now, a careless town", "Now, a careless town", .1), ("would just send me again.", "would just send me again.", .35), ("And the customer pays twice.", "And the customer pays twice.", .8)],
    # Chapter 6: what Paisa-X does.
    [("But not this town.", "But not this town.", .35), ("This town waits.", "This town waits.", .4), ("And the recovery worker goes to ask.", "And the recovery worker goes to ask:", .35),
     ("Did you take the money?", "did you take the money?", .9)],
    [("Bravo says yes.", "Bravo says yes.", .35), ("So I am paid.", "So I am paid.", .3), ("One time.", "One time.", .3), HUSS],  # Chapter 7: paid, one time.
    # Chapter 8: the money check.
    [("Then they count everything.", "Then they count everything.", .32), ("Our books.", "Our books.", .28), ("The banks' books.", "The banks' books.", .4), ("Zero rupees difference.", "₹0.00 difference.", .9)],
    # Chapter 9: now the visitor tries it.
    [("So go on.", "So go on.", .3), ("Break a bank.", "Break a bank.", .25), ("Lose a reply.", "Lose a reply.", .25), ("Click pay twice.", "Click Pay twice.", .4), ("In this town,", "In this town,", .1),
     ("the money still adds up.", "the money still adds up.", .35), HUSS],
]


def take(engine, text, phonemes=False):  # One spoken part. Read once, then kept.
    file = TAKES / (hashlib.sha1(f"{VOICE}{text}".encode()).hexdigest()[:12] + ".wav")  # A name made from the text, so a changed sentence gets a new file.
    if not file.exists():  # Not read yet?
        sound, _ = engine().create(text, voice=VOICE, speed=1.0, is_phonemes=phonemes)  # Let the voice read it.
        sf.write(file, sound, 24000)  # Keep it.
        print(time.strftime("%H:%M:%S"), "read:", text, flush=True)  # Say so.
    sound = sf.read(file)[0]  # Load the kept sound.
    loud = np.flatnonzero(np.abs(sound) > .012)  # Cut the silence at both ends.
    sound = sound[max(0, loud[0] - 200): loud[-1] + 900]  # Leave a little air before and after.
    return sound if phonemes else lively(sound)  # Sentences become lively, the breath stays as it is.


def seconds(n):  # The time of each of n numbers.
    return np.arange(int(n * RATE)) / RATE  # 0, 1/RATE, 2/RATE, and so on.


def soft(noise, width):  # Makes noise duller by averaging neighbours.
    return np.convolve(noise, np.ones(width) / width, "same")  # Each number becomes the average of its neighbours.


def pitch_of(sound, step=240, size=720):  # How high the voice is, 100 times a second. 0 = no voice there.
    out = []  # One value per step.
    for i in range(0, len(sound) - size - 320, step):  # Walk through the sound in small steps.
        part = sound[i: i + size]  # A short piece.
        # A voice repeats itself. Shift the piece by `lag` and see how well it matches itself.
        match = [float(np.dot(part, sound[i + lag: i + lag + size]) / np.sqrt(np.dot(part, part) * np.dot(sound[i + lag: i + lag + size], sound[i + lag: i + lag + size]) + 1e-9)) for lag in range(100, 320, 2)]
        best = int(np.argmax(match))  # The best match.
        out.append(24000 / (100 + 2 * best) if match[best] > .6 else 0)  # The shift tells us the pitch. A weak match means there is no voice.
    return np.array(out)  # As a list of numbers.


def lively(sound):  # Makes high parts higher and low parts lower, so the voice sounds excited and not read from paper.
    pitch = pitch_of(sound)  # How high the voice is over time.
    known = np.flatnonzero(pitch)  # The places where there is a voice.
    if len(known) < 5:  # Too short to judge.
        return sound  # Leave it alone.
    middle = np.median(pitch[known])  # The normal height.
    curve = np.interp(np.arange(len(pitch)), known, np.clip(pitch[known] / middle, .7, 1.5))  # Higher or lower than normal? Fill the gaps in between.
    curve = np.convolve(np.pad(curve, 6, "edge"), np.ones(13) / 13, "valid") ** .45  # Smooth, so one wrong value does no harm.
    speed = np.interp(np.arange(len(sound)), np.arange(len(curve)) * 240 + 360, np.clip(curve, .8, 1.35))  # One reading speed for every number of the sound.
    places = np.cumsum(speed) - speed[0]  # Where to read next. Reading faster makes it higher.
    return np.interp(places[places < len(sound) - 1], np.arange(len(sound)), sound)  # Read the sound at those places.


def huss(word, dice):  # Three fast breaths, twice. Each: a push of air, a short "uh" that jumps up and falls, and a sharp "s".
    pitch = pitch_of(word)  # How high the word is.
    voiced = np.flatnonzero(pitch)  # The places where there is a voice.
    vowel = word[voiced[0] * 240: voiced[-1] * 240 + 720]  # Only the "uh" of the voice.
    out = np.zeros(int(1.78 * RATE))  # Start with silence.
    for i in range(6):  # Six breaths.
        t = seconds(.125)  # An eighth of a second.
        x = t / t[-1]  # 0 at the start, 1 at the end.
        speed = 1.02 + .55 * np.sin(np.pi * x ** .8) + (i % 3 == 2) * .12  # The pitch goes up and down again. The third one is the highest.
        places = np.cumsum(speed)  # Where to read next.
        there = np.abs((places + len(vowel) - 1) % (2 * len(vowel) - 2) - (len(vowel) - 1))  # At the end of the vowel, read it backwards.
        uh = np.interp(there, np.arange(len(vowel)), vowel)  # The "uh" at the new pitch.
        uh = uh + 3 * (uh - soft(uh, 7))  # Brighter, like a shout.
        uh = np.tanh(uh / np.abs(uh).max() * 2.2) * np.minimum(1, t / .012) * np.minimum(1, (t[-1] - t) / .03)  # A little rough, like somebody out of breath.
        air = dice.normal(size=int(.2 * RATE))  # Noise = air.
        time_ = np.arange(len(air)) / RATE  # The time of each number.
        # A soft push of air that fades quickly.
        breath = (soft(air, 4) - soft(air, 26)) * np.minimum(1, time_ / .02) * np.exp(-np.maximum(0, time_ - .05) * 30) * .2
        hiss = air[: int(.075 * RATE)]  # A short piece of the same noise.
        hiss = (hiss - soft(hiss, 4)) * np.sin(np.pi * np.arange(len(hiss)) / len(hiss)) * .6  # The "s": only the high part of the noise.
        start = PUFFS[i]  # When this breath starts.
        for sound, at in ((breath * .5, 0), (uh * .36, .03), (hiss * .5, .145)):  # Three layers: sound and its delay.
            s = int((start + at) * RATE)  # The place in the list.
            out[s: s + len(sound)] += sound[: len(out) - s]  # Add it to what is there.
    return out  # All six.


def note(pitch, long=.5):  # One soft wooden note, like a marimba.
    t = seconds(long)  # The time.
    f = 440 * 2 ** ((pitch - 69) / 12)  # From the number of a piano key to its pitch. 69 = the note A, 440 times a second.
    # A deep tone, a high click at the start, and a fast fade.
    return (np.sin(2 * np.pi * f * t) + .35 * np.sin(2 * np.pi * f * 3.93 * t) * np.exp(-t * 28)) * np.exp(-t * 8) * np.minimum(1, t / .004)


def main():  # Makes both files.
    model = []  # Empty until the voice is needed.

    def engine():  # The voice is only loaded when a sentence is new.
        if not model:  # Not loaded yet?
            from kokoro_onnx import Kokoro  # Loaded only here, because it is big.
            model.append(Kokoro(sys.argv[1], sys.argv[2]))  # The two files from the command line.
            print("voice loaded", time.strftime("%H:%M:%S"), flush=True)  # Say so.
        return model[0]  # The voice.

    TAKES.mkdir(exist_ok=True)  # Make the folder if needed.
    dice = np.random.default_rng(7)  # The same "random" noise every time.
    breath = huss(take(engine, "hˈʌs!", True), dice)  # The breath, made from one spoken "huss".
    voice, chapters, now = [], [], .25  # All sounds, all chapters, and the time now.
    voice.append(np.zeros(int(now * RATE)))  # A short silence at the start.
    for lines in LINES:  # One chapter after the other.
        chapter = {"start": round(now, 3), "lines": []}  # When it starts, and its sentences.
        for line in lines:  # One sentence after the other.
            if line == HUSS:  # The breath?
                sound, shown, rest = breath, "Huss, huss, huss! Huss, huss, huss!", .3  # The sound, the words on the screen, and the silence after it.
            else:  # A normal sentence.
                sound, (_, shown, rest) = take(engine, line[0]), line  # The same three things.
                rest *= REST if rest < .6 else 1  # Short silences become even shorter.
            long, words = len(sound) / RATE, shown.split()  # How long it is, and its words.
            size = np.cumsum([0] + [len(w) + 2 for w in words]) / sum(len(w) + 2 for w in words)  # Longer words take longer.
            starts = PUFFS if line == HUSS else long * size  # When each word starts.
            # What the page needs to show each word at the right moment.
            chapter["lines"].append({"start": round(now, 3), "end": round(now + long, 3), "words": [[w, round(now + s, 3)] for w, s in zip(words, starts)]})
            voice += [sound, np.zeros(int(rest * RATE))]  # The sound, then the silence.
            now += long + rest  # Move the clock forward.
        chapter["end"] = round(now, 3)  # The chapter ends here.
        chapters.append(chapter)  # Keep it.
    total = now + 1.2  # A little time at the end.
    voice = np.concatenate([*voice, np.zeros(RATE * 2)])[: int(total * RATE)]  # One long sound.
    voice = voice / np.abs(voice).max() * .8  # The same loudness every time.

    # The music: a small tune that stops when the reply is lost, and comes back when somebody goes to ask.
    music, beat = np.zeros(len(voice)), 60 / 118 / 2  # Silence, and the length of one beat.
    tune = [60, 67, 64, 67, 62, 69, 65, 69, 57, 64, 60, 64, 59, 67, 62, 67]  # The notes as piano keys.
    # The three moments where the music changes.
    quiet, hope, happy = chapters[3]["lines"][2]["start"] - .25, chapters[5]["lines"][2]["start"], chapters[6]["start"]
    for i in range(int(total / beat) - 4):  # Every beat.
        t = i * beat  # When it is.
        if quiet <= t < hope:  # The reply is lost.
            continue  # No music here.
        level = .5 if hope <= t < happy else 1  # Softer until the good news.
        # One note, and a deep one on every fourth beat.
        for sound in ([note(tune[i % 16] + 12) * .5] + ([note(tune[i % 16 // 4 * 4] - 12, .8)] if i % 4 == 0 else [])):
            s = int(t * RATE)  # The place in the list.
            music[s: s + len(sound)] += (sound * level)[: len(music) - s]  # Add it.
    music *= .085  # Quiet, so the voice stays clear.

    # The effects, at the moments where something happens.
    effects = np.zeros(len(voice))  # Start with silence.

    def put(sound, at, level):  # Adds one effect.
        s = int(at * RATE)  # The place in the list.
        effects[s: s + len(sound)] += (sound * level)[: max(0, len(effects) - s)]  # Add it.

    def bell(at, *pitches):  # Bells.
        for i, p in enumerate(pitches):  # One after the other.
            put(note(p, 1.1), at + i * .09, .3)  # Each a little later.

    def swish(at, long):  # Air rushing past.
        t = seconds(long)  # The time.
        # Noise that gets louder and then softer.
        put((lambda n: soft(n, 9) - soft(n, 60))(dice.normal(size=len(t))) * np.sin(np.pi * t / long) ** 2, at, .5)

    c = chapters  # A short name.
    bell(c[1]["lines"][3]["end"], 84, 88)  # The name is written down.
    swish(c[1]["lines"][4]["end"] + .1, .5)  # The second click bounces off.
    bell(c[2]["lines"][3]["start"] - .2, 79)  # The arrow points.
    t = seconds(1.1)  # The time.
    put(np.sin(2 * np.pi * (150 * t - 45 * t ** 2)) * np.exp(-t * 3.2), quiet, .55)  # The lights go out.
    bell(c[6]["lines"][0]["end"], 79, 84, 88)  # Yes!
    swish(c[6]["lines"][2]["end"] + .1, 1.1)  # The jump over the bank.
    bell(c[7]["start"] - .35, 84, 91)  # Into the vault.
    for i in range(14):  # 14 coins.
        put(note(96 + i % 5, .3), c[7]["lines"][0]["start"] + .3 + i * .13, .07)  # Coins.
    bell(c[7]["lines"][3]["end"], 84, 88, 91)  # It adds up.

    mix = voice + music + effects  # Everything together.
    sf.write(TAKES / "mix.wav", np.clip(mix, -1, 1), RATE)  # Save it.
    sf.write(TAKES / "voice.wav", voice, RATE)  # Only the voice, to check the words.
    # ffmpeg sets the normal loudness and writes the MP3.
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(TAKES / "mix.wav"), "-af", "loudnorm=I=-16:TP=-2:LRA=11,aresample=44100,alimiter=limit=0.7:level=false", "-ar", "44100", "-ac", "1", "-b:a", "112k", str(OUT / "story.mp3")], check=True)
    # And the time of every word.
    (OUT / "story.json").write_text(json.dumps({"length": round(total, 3), "chapters": chapters}, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print("done:", round(total, 1), "seconds,", (OUT / "story.mp3").stat().st_size // 1024, "KB")  # Say how long and how big.


if __name__ == "__main__":  # Only when this file is started directly.
    main()  # Go.
