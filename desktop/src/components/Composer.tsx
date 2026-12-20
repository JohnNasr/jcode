import { useEffect, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import type { MediaAttachment } from "@1jehuang/jcode-sdk";
import { useDictation } from "../useDictation";
import { Icon } from "./Icon";

type Props = {
  enabled: boolean;
  busy: boolean;
  draft: string;
  setDraft(fn: (d: string) => string): void;
  onSend(text: string, images: MediaAttachment[]): void;
  onStop(): void;
  onError(msg: string): void;
  /** Bumped by the Ctrl+M shortcut in App. */
  micToggle: number;
};

const LANGS = [["en", "EN"], ["ar", "AR"], ["de", "DE"]] as const;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export function Composer(p: Props) {
  const [images, setImages] = useState<{ type: string; data: string; url: string }[]>([]);
  const [lang, setLang] = useState(() => localStorage.getItem("dictation.lang") ?? "en");
  const dict = useDictation(
    (text) => p.setDraft((d) => (d && !d.endsWith(" ") ? d + " " : d) + text),
    p.onError,
  );

  useEffect(() => {
    if (p.micToggle && p.enabled) dict.toggle();
    // Only the shortcut counter should trigger this, not every render.
  }, [p.micToggle]);

  function send() {
    const text = p.draft.trim();
    if ((!text && !images.length) || !p.enabled || p.busy) return;
    p.onSend(text, images.map((i) => [i.type, i.data] as MediaAttachment));
    images.forEach((i) => URL.revokeObjectURL(i.url));
    setImages([]);
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  }

  // Pasted screenshots become image attachments.
  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const files = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
    if (!files.length) return;
    e.preventDefault();
    for (const f of files) {
      if (f.size > MAX_IMAGE_BYTES) {
        p.onError(`${f.name || "Image"} is over 5 MB; not attached.`);
        continue;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const data = String(reader.result).split(",")[1] ?? "";
        setImages((cur) => [...cur, { type: f.type, data, url: URL.createObjectURL(f) }]);
      };
      reader.readAsDataURL(f);
    }
  }

  const recording = dict.state === "recording";
  return (
    <footer className="composer">
      {images.length > 0 && (
        <div className="attachments">
          {images.map((img, i) => (
            <figure key={img.url} className="attachment">
              <img src={img.url} alt={`Attachment ${i + 1}`} />
              <button
                className="attachment-remove"
                aria-label={`Remove attachment ${i + 1}`}
                onClick={() => setImages((cur) => cur.filter((x) => x.url !== img.url))}
              >
                <Icon name="close" size={16} />
              </button>
            </figure>
          ))}
        </div>
      )}
      <div className="composer-row">
        <textarea
          value={p.draft}
          onChange={(e) => p.setDraft(() => e.target.value)}
          onKeyDown={onKey}
          onPaste={onPaste}
          placeholder={p.enabled ? "Message — Enter to send, Shift+Enter new line, paste screenshots" : "Pick or start a session"}
          disabled={!p.enabled}
          aria-label="Message"
        />
        <div className="composer-actions">
          <div className="mic-group">
            <button
              className={`btn mic mic-${dict.state}`}
              onClick={dict.toggle}
              disabled={!p.enabled || dict.state === "transcribing"}
              aria-pressed={recording}
              title="Dictate (Ctrl+M). Runs Whisper on this PC."
            >
              {recording ? (
                <span className="bars" aria-hidden="true">
                  {[0.6, 1, 0.75].map((k, i) => (
                    <span key={i} style={{ transform: `scaleY(${0.2 + dict.level * k})` }} />
                  ))}
                </span>
              ) : <Icon name="mic" />}
              {dict.state === "transcribing" ? "Writing…" : recording ? "Stop" : "Dictate"}
            </button>
            <select
              className="lang"
              value={lang}
              aria-label="Dictation language"
              onChange={(e) => {
                setLang(e.target.value);
                localStorage.setItem("dictation.lang", e.target.value);
              }}
            >
              {LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </div>
          {p.busy ? (
            <button className="btn btn-danger stop" onClick={p.onStop} title="Stop (Esc)"><Icon name="stop" />Stop</button>
          ) : (
            <button
              className="btn btn-primary send"
              onClick={send}
              disabled={!p.enabled || (!p.draft.trim() && !images.length)}
            >
              <Icon name="send" />
              Send
            </button>
          )}
        </div>
      </div>
    </footer>
  );
}
