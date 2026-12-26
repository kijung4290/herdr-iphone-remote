# 휴대폰에서 온 말소리를 이 PC 안에서 글자로 바꾼다(faster-whisper). 음성은 인터넷으로 나가지 않는다.
# speech.js가 띄우고, 표준 입력이 닫히면 스스로 끝난다.
# 받기: JSON 한 줄 {"id":1,"bytes":N,"language":"ko","prompt":"..."} 다음에 16kHz 모노 16비트 PCM N바이트
# 답하기: JSON 한 줄 {"ready":true} / {"download":true} / {"id":1,"text":"..."} / {"id":1,"error":"..."}
import json, os, sys

def say(obj):
    sys.stdout.buffer.write((json.dumps(obj, ensure_ascii=False) + '\n').encode('utf-8'))
    sys.stdout.buffer.flush()

import numpy as np
from faster_whisper import WhisperModel

def load(name):
    # PC가 버벅이지 않게 코어를 조금 남긴다
    options = dict(device='cpu', compute_type='int8', cpu_threads=max(2, min(6, (os.cpu_count() or 4) // 2 - 1)))
    try:
        return WhisperModel(name, local_files_only=True, **options)
    except Exception:
        say({'download': True})  # 처음 한 번은 모델을 내려받는다
        return WhisperModel(name, **options)

model = load(sys.argv[1] if len(sys.argv) > 1 else 'small')
say({'ready': True})

source = sys.stdin.buffer
while True:
    line = source.readline()
    if not line:
        break
    job = json.loads(line)
    data = source.read(job['bytes'])
    if len(data) < job['bytes']:
        break
    try:
        pcm = np.frombuffer(data, dtype=np.int16).astype(np.float32) / 32768.0
        # vad_filter: 말이 없는 구간을 빼서, 조용할 때 없는 말을 지어내지 않게 한다
        segments, _ = model.transcribe(pcm, language=job.get('language') or None, beam_size=5, vad_filter=True,
                                       condition_on_previous_text=False, initial_prompt=job.get('prompt') or None)
        say({'id': job['id'], 'text': ' '.join(s.text.strip() for s in segments).strip()})
    except Exception as e:
        say({'id': job['id'], 'error': str(e)})
