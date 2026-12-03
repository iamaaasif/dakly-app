import { useEffect, useRef, useState } from 'react';

const recordingMs = 60_000;

type Recording = { recorder: MediaRecorder; release: () => void };

export function useVoiceRecording(onCapture: (blob: Blob) => void) {
  const live = useRef<Recording | null>(null);
  const mounted = useRef(false);
  const [active, setActive] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      live.current?.release();
    };
  }, []);

  async function start() {
    setError('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('This browser cannot record audio. Choose a recording instead.');
      return;
    }
    setStarting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current) {
        stopTracks(stream);
        return;
      }
      const capture = startRecording(
        stream,
        (blob) => {
          live.current = null;
          if (!mounted.current) return;
          setActive(false);
          if (blob?.size) onCapture(blob);
          else
            setError(
              blob
                ? 'No audio was captured. Try again or choose a recording.'
                : 'Recording stopped unexpectedly. Try again or choose a recording.',
            );
        },
        setElapsedSeconds,
      );
      live.current = capture;
      setElapsedSeconds(0);
      setActive(true);
    } catch {
      if (mounted.current)
        setError('Could not use the microphone. Check permissions or choose a recording.');
    } finally {
      if (mounted.current) setStarting(false);
    }
  }

  function stop() {
    const recorder = live.current?.recorder;
    if (recorder?.state === 'recording') recorder.stop();
  }

  return { active, elapsedSeconds, starting, error, start, stop, clearError: () => setError('') };
}

function startRecording(
  stream: MediaStream,
  onCapture: (blob: Blob | null) => void,
  onElapsed: (seconds: number) => void,
): Recording {
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, { audioBitsPerSecond: 32000 });
    recorder.start();
  } catch (error) {
    stopTracks(stream);
    throw error;
  }
  const chunks: Blob[] = [];
  const startedAt = performance.now();
  const ticker = window.setInterval(() => {
    onElapsed(Math.floor((performance.now() - startedAt) / 1000));
  }, 1000);
  const timer = window.setTimeout(() => {
    if (recorder.state === 'recording') recorder.stop();
  }, recordingMs);

  function release() {
    window.clearInterval(ticker);
    window.clearTimeout(timer);
    recorder.ondataavailable = null;
    recorder.onstop = null;
    recorder.onerror = null;
    stopTracks(stream);
  }

  recorder.ondataavailable = ({ data }) => chunks.push(data);
  recorder.onstop = () => {
    release();
    onCapture(new Blob(chunks, { type: recorder.mimeType }));
  };
  // Browsers can emit a stop event with partial audio after an error.
  recorder.onerror = () => {
    release();
    onCapture(null);
  };
  return { recorder, release };
}

function stopTracks(stream: MediaStream) {
  stream.getTracks().forEach((track) => track.stop());
}
