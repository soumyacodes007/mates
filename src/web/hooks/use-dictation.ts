import { useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '../lib/api';

type Phase = 'idle' | 'recording' | 'transcribing';

export function useDictation(onText: (text: string) => void) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState('');
  const capture = useRef<{ recorder: MediaRecorder; stream: MediaStream; chunks: Blob[] } | null>(
    null,
  );
  const deliver = useRef(onText);
  deliver.current = onText;
  useEffect(
    () => () => {
      const current = capture.current;
      if (!current) return;
      current.recorder.onstop = null;
      if (current.recorder.state !== 'inactive') current.recorder.stop();
      for (const track of current.stream.getTracks()) track.stop();
    },
    [],
  );
  const start = async () => {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (event) => event.data.size && chunks.push(event.data);
      recorder.onstop = async () => {
        for (const track of stream.getTracks()) track.stop();
        capture.current = null;
        const type = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunks, { type });
        if (!blob.size) {
          setPhase('idle');
          setError('No audio was recorded.');
          return;
        }
        setPhase('transcribing');
        try {
          const body = new FormData();
          body.append('file', new File([blob], 'voice.webm', { type }));
          const result = await api<{ text: string }>('/api/speech/transcribe', {
            method: 'POST',
            body,
          });
          deliver.current(result.text);
        } catch (cause) {
          setError(`The recording couldn’t be turned into text: ${errorMessage(cause)}`);
        } finally {
          setPhase('idle');
        }
      };
      capture.current = { recorder, stream, chunks };
      recorder.start();
      setPhase('recording');
    } catch (cause) {
      setPhase('idle');
      setError(`The microphone couldn’t start: ${errorMessage(cause)}`);
    }
  };
  const stop = () => capture.current?.recorder.stop();
  return { phase, error, start, stop };
}
