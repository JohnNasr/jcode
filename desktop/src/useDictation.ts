import { useRef, useState } from "react";

export type DictationState = "idle" | "recording" | "transcribing";

/** Press to record from the mic, press again to stop; the text comes back through onText. */
export function useDictation(onText: (text: string) => void, onError: (msg: string) => void) {
  const [state, setState] = useState<DictationState>("idle");
  const [level, setLevel] = useState(0); // 0..1 mic level, for the listening bars
  const rec = useRef<{ recorder: MediaRecorder; stopMeter: () => void } | null>(null);

  async function start() {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return onError("Microphone not available. Check Windows Settings > Privacy > Microphone.");
    }
    const chunks: Blob[] = [];
    const recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (e) => chunks.push(e.data);
    recorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      setState("transcribing");
      try {
        const pcm = await toPcm16k(new Blob(chunks, { type: recorder.mimeType }));
        const lang = localStorage.getItem("dictation.lang") ?? "en";
        const res = await window.jcode.transcribe(pcm, lang);
        if (res.ok) {
          if (res.value) onText(res.value);
        } else onError(`Dictation failed: ${res.error}`);
      } catch (e) {
        onError(`Dictation failed: ${e instanceof Error ? e.message : String(e)}`);
      } finally {
        setState("idle");
        setLevel(0);
      }
    };
    rec.current = { recorder, stopMeter: meter(stream, setLevel) };
    recorder.start();
    setState("recording");
  }

  function stop() {
    rec.current?.stopMeter();
    rec.current?.recorder.stop();
    rec.current = null;
  }

  const toggle = () => (state === "recording" ? stop() : state === "idle" ? void start() : undefined);
  return { state, level, toggle };
}

function meter(stream: MediaStream, set: (v: number) => void) {
  const ctx = new AudioContext();
  const analyser = ctx.createAnalyser();
  ctx.createMediaStreamSource(stream).connect(analyser);
  const buf = new Uint8Array(analyser.fftSize);
  let raf = 0;
  const tick = () => {
    analyser.getByteTimeDomainData(buf);
    let peak = 0;
    for (const b of buf) peak = Math.max(peak, Math.abs(b - 128));
    set(Math.min(1, peak / 64));
    raf = requestAnimationFrame(tick);
  };
  tick();
  return () => {
    cancelAnimationFrame(raf);
    void ctx.close();
  };
}

/** Decode the recording and resample to mono 16 kHz, which Whisper expects. */
async function toPcm16k(blob: Blob): Promise<Float32Array> {
  const ctx = new AudioContext({ sampleRate: 16000 });
  try {
    const audio = await ctx.decodeAudioData(await blob.arrayBuffer());
    return audio.getChannelData(0).slice();
  } finally {
    void ctx.close();
  }
}
