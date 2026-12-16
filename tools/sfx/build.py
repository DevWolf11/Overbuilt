# Cut, loop, level and encode the game's recordings: python3 tools/sfx/build.py assets/sfx [names...] (only those named,
# else every one), run from a folder holding
# recipe.json (tools/sfx/recipe.json) and raw/<what>_<id>.mp3, the Freesound HQ preview of sound <id>
# (https://freesound.org/s/<id>/; every one CC0, assets/sfx/CREDITS.md). Needs ffmpeg and numpy.
# A loop: its piece crossfaded into itself (xf s), a whole number of 10 ms long (whole samples at 44.1 and 48 kHz), levelled to
# -18 dBFS RMS, and written with 0.1 s of itself either side (the cyclic pad audio.js's SFX.pad skips). A shot: cut from
# its onset (found within win s of t), faded, peak -1 dBFS. All mono MP3, 96 kbit/s.
import subprocess, numpy as np, json, sys, os
SR = 44100; PAD = 0.1
OUT = sys.argv[1]; ONLY = set(sys.argv[2:])
def load(src):
    b = subprocess.run(['ffmpeg','-v','error','-i',f'raw/{src}.mp3','-ac','1','-ar',str(SR),'-af','highpass=f=22','-f','f32le','-'], capture_output=True).stdout
    return np.frombuffer(b, np.float32).astype(np.float64)
def onset(x, t, win=0.4):
    a, b = max(0, int((t - win) * SR)), min(len(x), int((t + win) * SR))
    w = int(SR * 0.003); e = np.convolve(x[a:b] ** 2, np.ones(w) / w, 'same')
    d = np.diff(np.log(e + 1e-10)); thr = e.max() * 0.05
    i = next((k for k in range(len(e)) if e[k] > thr), 0)
    return (a + max(0, i - int(SR * 0.004))) / SR
def seg(x, t0, dur): return x[int(t0 * SR): int((t0 + dur) * SR)].copy()
def fade(y, fi, fo):
    n = int(fi * SR); m = int(fo * SR)
    if n: y[:n] *= np.linspace(0, 1, n) ** 0.5
    if m: y[-m:] *= np.cos(np.linspace(0, np.pi / 2, m)) ** 2
    return y
def loopify(x, t0, dur, xf):
    L = int(round(dur * 100)) * 441  # (a whole number of 10 ms: whole samples at 44.1 and 48 kHz)
    X = int(xf * SR); y = x[int(t0 * SR): int(t0 * SR) + L + X].copy()
    a = np.sin(np.linspace(0, np.pi / 2, X)) ; b = np.cos(np.linspace(0, np.pi / 2, X))
    y[:X] = y[:X] * a + y[L:L + X] * b
    y = y[:L]; P = int(PAD * SR)
    return np.concatenate([y[-P:], y, y[:P]]), L
def enc(name, y, kbps):
    p = f'{OUT}/{name}.mp3'
    subprocess.run(['ffmpeg','-v','error','-y','-f','f64le','-ar',str(SR),'-ac','1','-i','-','-c:a','libmp3lame','-b:a',f'{kbps}k',p], input=y.astype(np.float64).tobytes(), check=True)
    return os.path.getsize(p)
R = json.load(open('recipe.json')); man = {}; tot = 0
for name, r in R.items():
    if ONLY and name not in ONLY: continue
    x = load(r['src'])
    if r['type'] == 'loop':
        y, L = loopify(x, r['t'], r['dur'], r.get('xf', 0.5))
        rms = np.sqrt(np.mean(y ** 2)); y *= 10 ** (-18 / 20) / rms
        pk = np.abs(y).max()
        if pk > 0.95: y *= 0.95 / pk
        man[name] = [round(PAD, 3), round(L / SR, 4)]
    else:
        t = onset(x, r['t'], r.get('win', 0.05)) if r.get('onset', True) else r['t']
        y = fade(seg(x, t, r['dur']), r.get('fi', 0.002), r.get('fo', min(0.3, r['dur'] / 3)))
        y *= 10 ** (-1 / 20) / np.abs(y).max(); man[name] = 0
    s = enc(name, y, r.get('kbps', 96)); tot += s
    print(f'{name:12} {len(y)/SR:6.2f}s {s/1024:6.1f} KB')
if not ONLY: json.dump(man, open(f'{OUT}/manifest.json', 'w'))
print('total', round(tot / 1024), 'KB')
