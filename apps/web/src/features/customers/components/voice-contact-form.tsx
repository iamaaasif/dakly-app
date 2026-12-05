import { useState } from 'react';

import {
  CUSTOMER_VOICE_MAX_BYTES,
  customerVoiceInputSchema,
  customerVoiceLanguages,
  customerVoiceTypes,
  detectCustomerVoiceType,
  voiceContactLabels,
  type CustomerVoiceDraft,
  type CustomerVoiceLanguage,
} from '@dakly/contracts/customer-voice';
import { Badge } from '@dakly/ui/badge';
import { Button } from '@dakly/ui/button';
import { Input } from '@dakly/ui/input';
import { Label } from '@dakly/ui/label';

import { useVoiceContact } from '../api/voice-contact';
import { ContactForm } from './contact-form';
import { emptyContactValues, type ContactFormValues } from './contact-form-values';
import { useVoiceRecording } from './use-voice-recording';

type SelectedRecording = { blob: Blob; name: string; attemptId: string };

const voiceLanguageLabels = {
  bangla: 'Bangla',
  english: 'English',
  mixed: 'Mixed',
} satisfies Record<CustomerVoiceLanguage, string>;

function useVoiceDraft(language: CustomerVoiceLanguage) {
  const [selected, setSelected] = useState<SelectedRecording>();
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const preview = useVoiceContact();

  function choose(blob: Blob, name: string) {
    preview.reset();
    setError('');
    setSelected({ blob, name, attemptId: crypto.randomUUID() });
  }

  async function read() {
    if (!selected) return;
    setError('');
    if (selected.blob.size > CUSTOMER_VOICE_MAX_BYTES) {
      setError('Choose a recording up to 650 KB.');
      return;
    }
    setReading(true);
    try {
      const contentType = detectCustomerVoiceType(
        new Uint8Array(await selected.blob.slice(0, 12).arrayBuffer()),
      );
      if (!contentType) {
        setError('Choose a WebM, M4A, MP3, WAV or OGG recording.');
        return;
      }
      const audio = await readAsBase64(selected.blob);
      const body = customerVoiceInputSchema.safeParse({
        audio,
        contentType,
        attemptId: selected.attemptId,
        language,
      });
      if (!body.success) setError('Choose a WebM, M4A, MP3, WAV or OGG recording.');
      else preview.mutate(body.data);
    } catch {
      setError('Could not read this recording. Choose it again.');
    } finally {
      setReading(false);
    }
  }

  function replaceRecording() {
    preview.reset();
    setSelected(undefined);
    setError('');
  }

  return {
    selected,
    choose,
    read,
    preview,
    error,
    replaceRecording,
    busy: reading || preview.isPending,
  };
}

export function VoiceContactForm({
  onAdded,
  onCancel,
}: {
  onAdded: () => void;
  onCancel: () => void;
}) {
  const [language, setLanguage] = useState<CustomerVoiceLanguage>('mixed');
  const { selected, choose, read, preview, error, busy, replaceRecording } =
    useVoiceDraft(language);
  const recording = useVoiceRecording((blob) => choose(blob, 'Microphone recording'));

  if (preview.data)
    return (
      <VoiceReview
        draft={preview.data}
        onAdded={onAdded}
        onCancel={onCancel}
        onReplace={replaceRecording}
      />
    );

  return (
    <div className="space-y-4">
      <RecordingLanguagePicker
        language={language}
        onChange={setLanguage}
        disabled={busy || recording.active || recording.starting}
      />
      <RecordingInput
        recording={recording}
        busy={busy}
        selected={selected}
        onSelect={(file) => {
          recording.clearError();
          choose(file, file.name);
        }}
      />
      <VoiceProblem error={error || recording.error || preview.error?.message} />
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          type="button"
          disabled={!selected || recording.active || recording.starting}
          loading={busy}
          onClick={() => void read()}
        >
          Read recording
        </Button>
      </div>
    </div>
  );
}

function RecordingLanguagePicker({
  language,
  onChange,
  disabled,
}: {
  language: CustomerVoiceLanguage;
  onChange: (language: CustomerVoiceLanguage) => void;
  disabled: boolean;
}) {
  return (
    <fieldset className="space-y-2" disabled={disabled}>
      <legend className="text-sm font-medium">Recording language</legend>
      <div className="flex flex-wrap gap-2">
        {customerVoiceLanguages.map((choice) => (
          <Button
            key={choice}
            variant={choice === language ? 'primary' : 'secondary'}
            className="rounded-full"
            aria-pressed={choice === language}
            onClick={() => onChange(choice)}
          >
            {voiceLanguageLabels[choice]}
          </Button>
        ))}
      </div>
    </fieldset>
  );
}

function RecordingInput({
  recording,
  busy,
  selected,
  onSelect,
}: {
  recording: ReturnType<typeof useVoiceRecording>;
  busy: boolean;
  selected?: SelectedRecording;
  onSelect: (file: File) => void;
}) {
  const minutes = Math.floor(recording.elapsedSeconds / 60);
  const seconds = String(recording.elapsedSeconds % 60).padStart(2, '0');
  return (
    <div className="space-y-3">
      <p className="text-sm text-text-muted">Say the contact’s name, number and other details.</p>
      {recording.active ? (
        <div className="flex items-center gap-3">
          <Button type="button" variant="secondary" onClick={recording.stop}>
            Stop recording
          </Button>
          <span role="timer" aria-label="Recording time" className="text-sm tabular-nums">
            {minutes}:{seconds}
          </span>
        </div>
      ) : (
        <Button
          type="button"
          variant="secondary"
          loading={recording.starting}
          disabled={busy}
          onClick={() => void recording.start()}
        >
          Record voice
        </Button>
      )}
      <div className="space-y-1">
        <Label htmlFor="voice-contact-file">Choose a recording</Label>
        <Input
          id="voice-contact-file"
          type="file"
          accept={customerVoiceTypes.join(',')}
          disabled={busy || recording.active || recording.starting}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) onSelect(file);
          }}
        />
      </div>
      {selected ? (
        <p role="status" className="text-sm break-words text-text-muted">
          {selected.name}
        </p>
      ) : null}
    </div>
  );
}

function VoiceProblem({ error }: { error?: string }) {
  return error ? (
    <p role="alert" className="text-sm text-danger">
      {error}
    </p>
  ) : null;
}

function VoiceReview({
  draft,
  onAdded,
  onCancel,
  onReplace,
}: {
  draft: CustomerVoiceDraft;
  onAdded: () => void;
  onCancel: () => void;
  onReplace: () => void;
}) {
  const { fields, transcript } = draft;
  return (
    <div className="space-y-4">
      <section aria-label="Recording review" className="space-y-2">
        <h3 className="font-semibold">Review the contact</h3>
        <p className="text-sm text-text-muted">Confirm or correct the details before saving.</p>
        {transcript ? (
          <RecordingTranscript transcript={transcript} />
        ) : (
          <p className="text-sm text-text-muted">No speech was found. Enter the details below.</p>
        )}
        <ul className="flex flex-wrap gap-1.5">
          {Object.keys(voiceContactLabels).map((key) => {
            const field = key as keyof typeof voiceContactLabels;
            const confidence = fields[field]?.confidence;
            return confidence ? (
              <li key={field}>
                <Badge variant={confidence === 'clear' ? 'info' : 'warning'}>
                  {voiceContactLabels[field]} ·{' '}
                  {confidence === 'clear' ? 'Matched transcript' : 'Check'}
                </Badge>
              </li>
            ) : null;
          })}
        </ul>
      </section>
      <ContactForm
        initialValues={contactValues(draft)}
        onAdded={onAdded}
        onCancel={onCancel}
        onReplaceRecording={onReplace}
      />
    </div>
  );
}

function RecordingTranscript({ transcript }: { transcript: string }) {
  return (
    <details className="rounded-md border border-border p-2 text-sm">
      <summary className="cursor-pointer font-medium">Recording transcript</summary>
      <p className="mt-2 break-words whitespace-pre-wrap">{transcript}</p>
    </details>
  );
}

function contactValues({ fields }: CustomerVoiceDraft): ContactFormValues {
  const detail = Object.fromEntries(
    Object.entries(fields).map(([name, field]) => [name, field.value]),
  );
  return {
    ...emptyContactValues,
    district: '',
    ...detail,
    sameAsMobile: Boolean(detail.whatsappPhone && detail.whatsappPhone === detail.phone),
    tags:
      detail.tags
        ?.split(',')
        .map((tag) => tag.trim())
        .filter(Boolean) ?? [],
  };
}

function readAsBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.readAsDataURL(blob);
  });
}
