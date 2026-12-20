// Local speech-to-text: Whisper running on this PC through transformers.js (onnxruntime-node).
// Nothing leaves the machine after the one-time model download (~80 MB, cached in cacheDir).
import { env, pipeline } from "@huggingface/transformers";

const MODEL = "Xenova/whisper-base"; // multilingual: English, Arabic, German, ...
let loading = null;

function transcriber(cacheDir) {
  env.cacheDir = cacheDir;
  env.allowLocalModels = false;
  loading ??= pipeline("automatic-speech-recognition", MODEL, { dtype: "q8" }).catch((e) => {
    loading = null; // let the next press retry (e.g. after a failed download)
    throw e;
  });
  return loading;
}


/** pcm: mono Float32Array at 16 kHz; language: Whisper code (en, ar, de). Returns the text. */
export async function transcribe(pcm, cacheDir, language = "en") {
  if (!(pcm instanceof Float32Array) || pcm.length === 0) return "";
  if (pcm.length > 16000 * 60 * 5) throw new Error("Recording too long (5 min max).");
  const asr = await transcriber(cacheDir);
  const out = await asr(pcm, { chunk_length_s: 30, stride_length_s: 5, task: "transcribe", language });
  return (Array.isArray(out) ? out.map((o) => o.text).join(" ") : out.text).trim();
}
