'use client';

import { Mic } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Worker } from 'tesseract.js';
import { MAX_QUERY_LENGTH } from '../../../packages/shared/debate';

interface VoiceRecognition {
  lang: string;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  abort: () => void;
}

const listeningMessage = 'Listening…';

export function SearchInputTools({ onText, onAsk, askOpen }: {
  onText: (text: string) => void;
  onAsk?: () => void;
  askOpen: boolean;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const recognition = useRef<VoiceRecognition | null>(null);
  const [status, setStatus] = useState('');
  const [reading, setReading] = useState(false);
  const [listening, setListening] = useState(false);

  useEffect(() => () => {
    const active = recognition.current;
    if (!active) return;
    active.onresult = active.onerror = active.onend = null;
    active.abort();
  }, []);

  function voiceSearch() {
    if (recognition.current) {
      recognition.current.abort();
      setStatus('');
      return;
    }
    const browser = window as Window & {
      SpeechRecognition?: new () => VoiceRecognition;
      webkitSpeechRecognition?: new () => VoiceRecognition;
    };
    const Recognition = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
    if (!Recognition) {
      setStatus('Voice input isn’t available in this browser. You can type your search.');
      return;
    }

    const active = new Recognition();
    active.lang = navigator.language;
    active.onresult = (event) => {
      const text = event.results[0]?.[0]?.transcript.trim();
      if (text) onText(text.slice(0, MAX_QUERY_LENGTH));
      setStatus(text ? 'Voice text added to the search field.' : 'No speech was recognized.');
    };
    active.onerror = ({ error }) => {
      if (error === 'aborted') return;
      setStatus(error === 'not-allowed' ? 'Allow microphone access to use voice input.' : 'Voice input couldn’t recognize a query.');
    };
    active.onend = () => {
      recognition.current = null;
      setListening(false);
      setStatus((current) => current === listeningMessage ? 'No speech was recognized.' : current);
    };
    try {
      active.start();
      recognition.current = active;
      setListening(true);
      setStatus(listeningMessage);
    } catch {
      setStatus('Voice input couldn’t start.');
    }
  }

  async function readImage(file: File) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 10_000_000) {
      setStatus('Choose a JPG, PNG, or WebP image under 10 MB.');
      return;
    }
    setReading(true);
    setStatus('Reading text from the image…');
    try {
      const { createWorker } = await import('tesseract.js');
      const worker = await new Promise<Worker>((resolve, reject) => {
        void createWorker('eng', undefined, { errorHandler: reject }).then(resolve, reject);
      });
      try {
        const { data: { text } } = await worker.recognize(file);
        const line = text.split(/\r?\n/).map((value) => value.trim()).find((value) => /[\p{L}\p{N}]/u.test(value));
        if (line) onText(line.slice(0, MAX_QUERY_LENGTH));
        setStatus(line ? 'Image text added to the search field.' : 'No readable text found. Try an image with a visible name.');
      } finally {
        await worker.terminate();
      }
    } catch {
      setStatus('Couldn’t read that image. Try another image or type your search.');
    } finally {
      setReading(false);
    }
  }

  return <div className="search-input-tools">
    <button type="button" className="search-input-action" aria-label={listening ? 'Stop listening' : 'Voice input'}
      aria-pressed={listening} title="Voice input" onClick={voiceSearch}>
      <Mic size={22} className="voice-icon" aria-hidden="true" />
    </button>
    <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(event) => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = '';
      if (file) void readImage(file);
    }} />
    <button type="button" className="search-input-action" aria-label="Read text from an image" title="Read text from an image"
      disabled={reading} onClick={() => fileInput.current?.click()}>
      <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M3 10V8a3 3 0 0 1 3-3h3l1-2h4l1 2h3a3 3 0 0 1 3 3v2M3 14v3a3 3 0 0 0 3 3h4"
          fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="12" cy="12" r="3.5" />
        <circle cx="18.5" cy="18" r="2" />
      </svg>
    </button>
    {onAsk && <button type="button" className="search-ask-action" title="AI Mode" aria-label="AI Mode" aria-expanded={askOpen}
      aria-controls={askOpen ? 'profile-ask' : undefined}
      onClick={onAsk}>
      <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <path d="M12 9a5.5 5.5 0 1 1-5-7M10.5 11.5l6 6"
          stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        <path d="M15 0q.6 4.4 5 5-4.4.6-5 5-.6-4.4-5-5 4.4-.6 5-5Z" fill="currentColor" />
      </svg>
      <span>AI Mode</span>
    </button>}
    <span className="search-input-status" role="status">{status}</span>
  </div>;
}
