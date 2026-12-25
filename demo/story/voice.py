"""WHAT: makes the sound of the front page story: the narrator, his "huss" chant, the music and the effects.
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

HUSS = "HUSS! HUSS! HUSS! HUSS! HUSS! HUSS!"  # The chant as it is shown: one word per breath.
CHANT = "hˈʌs! hˈʌs! hˈʌs!"  # The same in sound letters, so the voice says "huss" and not "hush".
BEAT = .23  # Seconds from one "huss" to the next, like in the reels.
REST = .8  # The narrator hardly breathes between sentences. Only the long silences stay as they are.
# The story has the shape of these videos: a rule, "except me", a silly detail (the socks) that comes back, and an ending that turns the rule around.
# One list per chapter. A line is (what is said, what is shown, silence after it in seconds).
# CAREFUL: the film (hall/film.ts) and the effects below count these lines. Change the words freely, but keep the number of lines.
LINES = [
    # Chapter 1: the rule, and the one it does not work for.
    [("In this town,", "In this town,", .1), ("everybody gets paid.", "everybody gets paid.", .32), ("Except me.", "Except me.", .3), HUSS],
    # Chapter 2: the name is written down.
    [("You see, I'm a payment.", "You see, I’m a payment.", .28), ("Four hundred ninety nine rupees. For socks.", "₹499. For socks.", .32), ("Before I take one step,", "Before I take one step,", .1),
     ("the town writes my name in a big book.", "the town writes my name in a big book.", .34), ("Click pay twice?", "Click Pay twice?", .3), ("Same name, same book.", "Same name, same book.", .28), ("Still just one me.", "Still just one me.", .5)],
    # Chapter 3: the router picks a bank.
    [("Then the router checks every bank.", "Then the router checks every bank.", .3), ("Who picks up?", "Who picks up?", .2), ("Who keeps falling over?", "Who keeps falling over?", .34),
     ("Today, it sends me to bravo.", "Today, it sends me to Bravo.", .3), HUSS],
    # Chapter 4: the reply is lost.
    [("Bravo takes the money.", "Bravo takes the money.", .4), ("And then,", "And then,", .7), ("nothing.", "nothing.", 2.4), ("Not a yes.", "Not a yes.", .35), ("Not even a no.", "Not even a no.", .9)],
    # Chapter 5: what a careless system would do.
    [("Now, the next town over", "Now, the next town over", .1), ("would just send me again.", "would just send me again.", .35), ("And somebody pays twice for socks.", "And somebody pays twice for socks.", .8)],
    # Chapter 6: what Paisa-X does.
    [("But not this town.", "But not this town.", .35), ("This town waits.", "This town waits.", .4), ("Then somebody goes over there and asks:", "Then somebody goes over there and asks:", .35),
     ("Did you take the money?", "“Did you take the money?”", .9)],
    [("Bravo says yes.", "Bravo says yes.", .35), ("So I'm paid.", "So I’m paid.", .3), ("Once.", "Once.", .3), HUSS],  # Chapter 7: paid, one time.
    # Chapter 8: the money check.
    [("Then the town counts every rupee.", "Then the town counts every rupee.", .32), ("Our book.", "Our book.", .28), ("The banks' books.", "The banks’ books.", .4), ("Zero rupees missing.", "₹0.00 missing.", .9)],
    # Chapter 9: now the visitor tries it, and the rule turns around.
    [("So go on.", "So go on.", .3), ("Break a bank.", "Break a bank.", .25), ("Lose a reply.", "Lose a reply.", .25), ("Click pay twice.", "Click Pay twice.", .4), ("In this town,", "In this town,", .1),
     ("nobody pays twice.", "nobody pays twice.", .35), HUSS],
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
    return lively(sound)  # Make it lively.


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


def chant(three):  # "Huss, huss, huss!", said twice by the narrator. Answers with the sound and the second when each word starts.
    deep = soft(np.abs(soft(three, 25)), 1200)  # How loud the deep sounds are: the "uh" of each word. "h" and "s" are only air, so they vanish here.
    loud = deep > deep.max() * .4  # The places where an "uh" is heard.
    starts = np.flatnonzero(np.diff(loud.astype(int)) == 1)  # Where each one begins.
    assert len(starts) == 3, starts / RATE  # The voice must say exactly three.
    cuts = [0, *(int(s) - 1200 for s in starts[1:]), len(three)]  # Cut in the quiet moment before each "uh".
    beats = [i * BEAT + (i > 2) * .27 for i in range(6)]  # An even beat, with a short breath after the third.
    out = np.zeros(int((beats[-1] + .45) * RATE))  # Start with silence.
    for i, beat in enumerate(beats):  # Six words.
        word = three[cuts[i % 3]: cuts[i % 3 + 1]].copy()  # One of the three.
        word[-200:] *= np.linspace(1, 0, 200)  # Fade its very end, so the cut makes no click.
        s = int(beat * RATE)  # The place in the list.
        out[s: s + len(word)] += word[: len(out) - s]  # Add it.
    return out, beats  # The sound and the times.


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
    breath, puffs = chant(take(engine, CHANT, True))  # The chant: three husses in about 0.7 seconds, like in the reels.
    voice, chapters, now = [], [], .25  # All sounds, all chapters, and the time now.
    voice.append(np.zeros(int(now * RATE)))  # A short silence at the start.
    for lines in LINES:  # One chapter after the other.
        chapter = {"start": round(now, 3), "lines": []}  # When it starts, and its sentences.
        for line in lines:  # One sentence after the other.
            if line == HUSS:  # The chant?
                sound, shown, rest = breath, HUSS, .3  # The sound, the words on the screen, and the silence after it.
            else:  # A normal sentence.
                sound, (_, shown, rest) = take(engine, line[0]), line  # The same three things.
                rest *= REST if rest < .6 else 1  # Short silences become even shorter.
            long, words = len(sound) / RATE, shown.split()  # How long it is, and its words.
            size = np.cumsum([0] + [len(w) + 2 for w in words]) / sum(len(w) + 2 for w in words)  # Longer words take longer.
            starts = puffs if line == HUSS else long * size  # When each word starts.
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
