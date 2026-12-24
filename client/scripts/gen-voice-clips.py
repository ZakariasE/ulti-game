"""Regenerate the spoken-announcement clips in public/sounds/hu.

Uses the offline Piper TTS (https://github.com/OHF-Voice/piper1-gpl) with a
Hungarian voice from https://huggingface.co/rhasspy/piper-voices (CC0 data):

    python -m venv .venv && .venv/bin/pip install piper-tts lameenc
    .venv/bin/python scripts/gen-voice-clips.py hu_HU-anna-medium.onnx [key ...]

With keys after the model, only those clips are (re)generated.

The file names are the clip keys in lib/voice.js (PHRASES); keep them in step.
"""
import array, io, os, sys, wave

import lameenc
from piper import PiperVoice

CLIPS = {
    'passz': 'Passz.', 'mehet': 'Mehet.', 'felveszem_a_talont': 'Felveszem a talont.',
    'bemondom': 'Bemondom.', 'jelentes': 'Jelentés.', 'husz': 'Húsz.', 'negyven': 'Negyven.',
    'adu': 'Adu.', 'ellen': 'Ellen', 'teritett': 'Terített',
    'kontra': 'Kontra.', 'rekontra': 'Rekontra.', 'szubkontra': 'Szubkontra.',
    'mordkontra': 'Mordkontra.', 'hirskontra': 'Hirskontra.', 'fedaksari': 'Fedáksári.',
    'parti': 'Parti.', 'ulti': 'Ulti.', 'negy_asz': 'Négy ász.', 'negyven_szaz': 'Negyven-száz.',
    'husz_szaz': 'Húsz-száz.', 'durchmars': 'Durchmars.', 'betli': 'Betli.',
    'piros': 'Piros', 'makk': 'Makk', 'zold': 'Zöld', 'tok': 'Tök',
    # Hozámondás: "Hozzámondok egy ultit, egy 40-100-at és egy durchmarsot".
    'hozzamondok': 'Hozzámondok', 'egy': 'egy', 'es': 'és', 'ultit': 'ultit.',
    'negy_aszt': 'négy ászt.', 'negyven_szazat': 'negyven-százat.', 'husz_szazat': 'húsz-százat.',
    'durchmarsot': 'durchmarsot.',
}

model = sys.argv[1]
only = set(sys.argv[2:])
out = os.path.join(os.path.dirname(__file__), '..', 'public', 'sounds', 'hu')
voice = PiperVoice.load(model)
os.makedirs(out, exist_ok=True)
for key, text in CLIPS.items():
    if only and key not in only:
        continue
    buf = io.BytesIO()
    with wave.open(buf, 'wb') as w:
        voice.synthesize_wav(text, w)
    buf.seek(0)
    with wave.open(buf) as w:
        rate = w.getframerate()
        pcm = array.array('h', w.readframes(w.getnframes()))
    loud = [i for i, v in enumerate(pcm) if abs(v) > 500]  # trim leading/trailing silence
    pcm = pcm[max(0, loud[0] - rate // 50):loud[-1] + rate // 25]
    enc = lameenc.Encoder()
    enc.set_bit_rate(48)
    enc.set_in_sample_rate(rate)
    enc.set_channels(1)
    with open(os.path.join(out, key + '.mp3'), 'wb') as f:
        f.write(enc.encode(pcm.tobytes()) + enc.flush())
    print(f'{key}: {len(pcm) / rate:.2f}s')
