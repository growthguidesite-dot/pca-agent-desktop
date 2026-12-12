"""PC Agent — Voice (streaming only, no voice models on the laptop).

STT: microphone -> WAV -> Worker POST /voice/stt (Groq Whisper, same free
Groq key). TTS: Worker /voice/tts is NOT configured (Groq has no TTS) —
the client falls back to Windows built-in speech (SAPI), which costs no
quota. Dictation: speak -> clean English text typed into the focused app.

Quota measurement (Report Part 7, Step 6): every STT call logs real
recorded seconds + the Worker's quota reply to voice_quota_log.csv, so the
daily voice allowance is MEASURED, not guessed. No number is promised
until a timed run has been logged.
"""
import csv
import datetime
import os
import platform

_APPDATA = os.environ.get("APPDATA")
LOG_PATH = (os.path.join(_APPDATA, "PC Agent", "state", "voice_quota_log.csv")
            if _APPDATA else os.path.join(os.path.expanduser("~"), ".pc-agent",
                                          "voice_quota_log.csv"))


def log_voice_use(seconds, requests=1, quota=None):
    os.makedirs(os.path.dirname(LOG_PATH), exist_ok=True)
    new = not os.path.exists(LOG_PATH)
    with open(LOG_PATH, "a", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        if new:
            w.writerow(["timestamp_utc", "seconds", "requests", "brain_requests_today", "voice_seconds_today"])
        q = quota or {}
        w.writerow([datetime.datetime.now(datetime.timezone.utc).isoformat(),
                    round(float(seconds), 2), requests,
                    q.get("brain_requests", ""), q.get("voice_seconds", "")])
    return {"ok": True, "log": LOG_PATH}


def record_wav(path, seconds=5):
    """Record `seconds` from the default microphone to a WAV file.
    Windows-only in practice (sounddevice); honest error elsewhere."""
    if platform.system() != "Windows":
        raise NotImplementedError("record_wav needs Windows + a microphone on the laptop.")
    import sounddevice as sd
    import soundfile as sf
    data = sd.rec(int(seconds * 16000), samplerate=16000, channels=1)
    sd.wait()
    sf.write(path, data, 16000)
    return {"ok": True, "path": path, "seconds": seconds}


def speak(text, speed=None):
    """Speak text aloud. Windows built-in speech (SAPI) — no cloud quota."""
    if platform.system() != "Windows":
        raise NotImplementedError("speak needs Windows built-in speech on the laptop.")
    if speed is None:
        import settings_store
        speed = settings_store.load_settings()["voice_speed"]
    rate = {"Slow": -2, "Normal": 0, "Fast": 2}.get(str(speed), 0)
    import win32com.client
    speaker = win32com.client.Dispatch("SAPI.SpVoice")
    speaker.Rate = rate
    speaker.Speak(str(text))
    return {"ok": True, "spoken_chars": len(str(text))}


if __name__ == "__main__":
    print("Voice module loaded. STT goes through the Worker; TTS is Windows SAPI.")
    print("Quota log:", LOG_PATH)
