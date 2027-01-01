#!/usr/bin/env python3
"""Generates Smolf's synthesized sound effects into assets/audio/ (standard library only).

    python3 tools/make_sounds.py

wind.wav      arrow tiles: a soft, low gust (filtered noise that swells and fades)
zap.wav       boost tiles: an electric zing (rising buzz with crackle)
sand.wav      entering sand: a soft "shhk" with grains
ping.wav      your turn: a soft, short bell
star_note.wav     a results star: a marimba do with a light shake (played as do, re, mi)
platinum_chime.wav  platinum: sol do mi sol over a maracas roll
maracas_sad.wav   no stars: three tired, sagging shakes

Fixed seed, so every run writes the same files. The recorded clips (ball_*.m4a,
generic_smash.m4a) are not touched.
"""
import math
import os
import random
import struct
import wave

RATE = 22050
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'audio')


def write(name, samples, peak=0.85):
    top = max(1e-9, max(abs(s) for s in samples))
    scale = peak / top
    fade = int(0.004 * RATE)  # 4 ms fade out: no click at the end
    data = bytearray()
    for i, s in enumerate(samples):
        if i >= len(samples) - fade:
            s *= (len(samples) - i) / fade
        data += struct.pack('<h', int(max(-1, min(1, s * scale)) * 32767))
    with wave.open(os.path.join(OUT, name), 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(bytes(data))
    print(f'{name}: {len(samples) / RATE:.2f} s')


class Bandpass:
    """Two-pole resonant band-pass (RBJ biquad), with the centre frequency set per sample."""

    def __init__(self, q):
        self.q = q
        self.x1 = self.x2 = self.y1 = self.y2 = 0.0

    def __call__(self, x, freq):
        w = 2 * math.pi * freq / RATE
        alpha = math.sin(w) / (2 * self.q)
        b0, b2 = alpha, -alpha
        a0, a1, a2 = 1 + alpha, -2 * math.cos(w), 1 - alpha
        y = (b0 * x + b2 * self.x2 - a1 * self.y1 - a2 * self.y2) / a0
        self.x2, self.x1, self.y2, self.y1 = self.x1, x, self.y1, y
        return y


class OnePole:
    """One-pole low-pass (hp=True: the matching high-pass)."""

    def __init__(self, freq, hp=False):
        self.k = 1 - math.exp(-2 * math.pi * freq / RATE)
        self.y = 0.0
        self.hp = hp

    def __call__(self, x):
        self.y += self.k * (x - self.y)
        return x - self.y if self.hp else self.y


def wind():
    """A soft, low gust: broad filtered noise that swells and fades (no whistle)."""
    n = int(0.9 * RATE)
    bp = Bandpass(1.2)
    lp = OnePole(1100)
    out = []
    for i in range(n):
        t = i / n
        env = math.sin(math.pi * t) ** 2.2
        f = 260 + 300 * math.sin(math.pi * t)
        out.append(lp(bp(random.uniform(-1, 1), f)) * env)
    write('wind.wav', out, peak=0.6)

def zap():
    n = int(0.32 * RATE)
    hp = OnePole(300, hp=True)
    out, phase = [], 0.0
    for i in range(n):
        t = i / RATE
        u = i / n
        f = 220 + 2400 * u ** 1.4          # rising "zing"
        phase += 2 * math.pi * f / RATE
        saw = (phase / math.pi) % 2 - 1
        buzz = 1 if math.sin(2 * math.pi * 90 * t) > 0 else -0.6   # electric hum
        crackle = random.uniform(-1, 1) if random.random() < 0.18 else 0.0
        env = min(1, t / 0.006) * (1 - u) ** 1.3
        out.append(hp(0.6 * saw * (0.6 + 0.4 * buzz) + 0.5 * crackle) * env)
    write('zap.wav', out, peak=0.75)


def sand():
    n = int(0.42 * RATE)
    lp, lp2 = OnePole(1800), OnePole(120)
    out = []
    for i in range(n):
        t = i / RATE
        u = i / n
        env = min(1, t / 0.012) * math.exp(-t / 0.11)
        hiss = lp(random.uniform(-1, 1))
        grain = random.uniform(-1, 1) * 2.2 if random.random() < 0.04 * (1 - u) else 0.0
        thud = lp2(random.uniform(-1, 1)) * 6 * math.exp(-t / 0.05)
        out.append((hiss + grain * 0.4) * env + thud)
    write('sand.wav', out, peak=0.8)


def shake(out, start, length, amount):
    """Adds one maraca stroke (beads hitting the shell) at start seconds."""
    for _ in range(int(140 * amount)):
        at = start + random.betavariate(1.3, 3.0) * length
        i0 = int(at * RATE)
        amp = random.uniform(0.3, 1.0) * amount
        decay = random.uniform(0.0015, 0.004)
        for k in range(int(decay * 5 * RATE)):
            if i0 + k < len(out):
                out[i0 + k] += amp * random.uniform(-1, 1) * math.exp(-k / (decay * RATE))


def highpassed(samples, freq):
    hp = OnePole(freq, hp=True)
    return [hp(s) for s in samples]


def maracas_sad():
    """No stars: three tired, slowing shakes that sag (duller and quieter each time)."""
    out = [0.0] * int(1.1 * RATE)
    for j, (at, amount) in enumerate(((0.0, 1.0), (0.3, 0.7), (0.68, 0.45))):
        shake(out, at, 0.09 + 0.05 * j, amount)
    lp = OnePole(3200)
    write('maracas_sad.wav', [lp(x) for x in highpassed(out, 1400)], peak=0.6)


def ping():
    n = int(0.5 * RATE)
    out = []
    for i in range(n):
        t = i / RATE
        env = min(1, t / 0.004) * math.exp(-t / 0.13)
        s = (math.sin(2 * math.pi * 1318.5 * t)                                  # E6
             + 0.25 * math.sin(2 * math.pi * 2637 * t) * math.exp(-t / 0.05)     # bright octave, fades first
             + 0.12 * math.sin(2 * math.pi * 3637 * t) * math.exp(-t / 0.03))    # a touch of bell shimmer
        out.append(s * env)
    write('ping.wav', out, peak=0.5)


def note(out, start, freq, amp, decay=0.35):
    """Adds a soft marimba-like note: a round fundamental, a quick-fading 4th partial and a mallet tick."""
    i0 = int(start * RATE)
    for k in range(int(decay * 5 * RATE)):
        if i0 + k >= len(out):
            break
        t = k / RATE
        env = min(1, t / 0.002) * math.exp(-t / decay)
        s = (math.sin(2 * math.pi * freq * t)
             + 0.35 * math.sin(2 * math.pi * freq * 4 * t) * math.exp(-t / 0.04)
             + 0.12 * math.sin(2 * math.pi * freq * 10 * t) * math.exp(-t / 0.012))
        out[i0 + k] += amp * s * env


def star_note():
    """One results star: do (C5) with a light maracas shake. The game raises it to re and mi."""
    out = [0.0] * int(0.9 * RATE)
    note(out, 0.0, 523.25, 1.0)
    shake_layer = [0.0] * len(out)
    shake(shake_layer, 0.0, 0.06, 0.35)
    shake_layer = highpassed(shake_layer, 3000)
    write('star_note.wav', [a + 0.5 * b for a, b in zip(out, shake_layer)], peak=0.7)


def platinum_chime():
    """Platinum: the scale carries on, sol do mi sol (G5 C6 E6 G6), over a maracas roll."""
    out = [0.0] * int(1.6 * RATE)
    for j, f in enumerate((783.99, 1046.5, 1318.5, 1567.98)):
        note(out, j * 0.09, f, 0.8 + 0.1 * j, decay=0.3 + 0.15 * j)
    roll = [0.0] * len(out)
    for j in range(6):
        shake(roll, j * 0.07, 0.05, 0.35 + 0.05 * j)
    shake(roll, 0.42, 0.1, 0.7)
    roll = highpassed(roll, 3000)
    write('platinum_chime.wav', [a + 0.45 * b for a, b in zip(out, roll)], peak=0.7)


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for make in (wind, zap, sand, maracas_sad, ping, star_note, platinum_chime):
        random.seed(make.__name__)
        make()
