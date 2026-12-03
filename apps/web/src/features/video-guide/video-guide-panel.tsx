'use client';

import { ArrowUpRight, VideoOff, X } from 'lucide-react';
import Link from 'next/link';
import { useContext, useEffect, useId, useRef } from 'react';

import { Button, buttonVariants } from '@dakly/ui/button';
import { cn } from '@dakly/ui/cn';

import type { GuideLesson } from './guide-lessons';
import { SessionInteraction } from '@/components/session-interaction';

type VideoGuidePanelProps = {
  lesson: GuideLesson & { topic: string };
  onClose: () => void;
  onPrevious?: () => void;
  onNext?: () => void;
};

export function VideoGuidePanel({ lesson, onClose, onPrevious, onNext }: VideoGuidePanelProps) {
  const blocked = useContext(SessionInteraction);
  const titleId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const panel = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (blocked) return;
    const dialog = panel.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, [blocked]);

  useEffect(() => {
    if (!blocked) title.current?.focus({ preventScroll: true });
  }, [blocked, lesson.key]);

  function closeLesson() {
    panel.current?.close();
    onClose();
  }

  return (
    <dialog
      ref={panel}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        closeLesson();
      }}
      className="motion-enter fixed inset-x-3 top-auto bottom-3 m-0 max-h-[calc(100dvh-1.5rem)] max-w-none overflow-y-auto rounded-lg border border-text-secondary bg-brand-dark p-4 text-on-primary shadow-overlay backdrop:bg-transparent sm:inset-x-auto sm:right-6 sm:bottom-6 sm:w-full sm:max-w-xl sm:p-5"
    >
      <LessonMedia key={lesson.key} video={lesson.video} />
      <div className="relative mt-4 space-y-1 pr-12">
        <p className="text-xs font-medium text-on-primary/75">{lesson.topic}</p>
        <h2
          ref={title}
          id={titleId}
          tabIndex={-1}
          className="text-lg leading-tight font-semibold focus:outline-none"
        >
          {lesson.title}
        </h2>
        <Button
          variant="secondary"
          aria-label="Close lesson"
          onClick={closeLesson}
          className="absolute top-0 right-0 border-on-primary/25 bg-brand-dark px-2 text-on-primary hover:bg-text-secondary focus-visible:outline-focus-on-dark"
        >
          <X aria-hidden="true" size={16} strokeWidth={1.75} />
        </Button>
      </div>
      <p className="mt-3 text-sm text-on-primary/85">{lesson.description}</p>
      <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm marker:font-semibold">
        {lesson.steps.map((step) => (
          <li key={step} className="pl-1">
            {step}
          </li>
        ))}
      </ol>
      <LessonActions action={lesson.action} onPrevious={onPrevious} onNext={onNext} />
    </dialog>
  );
}

function LessonMedia({ video }: { video: GuideLesson['video'] }) {
  return video ? (
    <video
      controls
      preload="metadata"
      playsInline
      className="aspect-video w-full rounded-lg bg-inverse"
      src={video.source}
    >
      <track kind="captions" src={video.captions} srcLang="en" label="English" />
    </video>
  ) : (
    <div className="flex items-center gap-3 rounded-lg bg-linear-to-br from-text-secondary to-inverse p-4">
      <VideoOff aria-hidden="true" className="shrink-0" size={20} strokeWidth={1.75} />
      <p className="text-sm">Video unavailable. Follow the written steps below.</p>
    </div>
  );
}

type LessonActionsProps = Pick<VideoGuidePanelProps, 'onPrevious' | 'onNext'> & {
  action: GuideLesson['action'];
};

function LessonActions({ action, onPrevious, onNext }: LessonActionsProps) {
  return (
    <div className="mt-5 flex flex-wrap justify-between gap-2 border-t border-on-primary/20 pt-4">
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          onClick={onPrevious}
          disabled={!onPrevious}
          className="border-on-primary/25 bg-brand-dark text-on-primary hover:bg-text-secondary focus-visible:outline-focus-on-dark"
        >
          Previous lesson
        </Button>
        <Button
          variant="secondary"
          onClick={onNext}
          disabled={!onNext}
          className="border-on-primary/25 bg-brand-dark text-on-primary hover:bg-text-secondary focus-visible:outline-focus-on-dark"
        >
          Next lesson
        </Button>
      </div>
      <Link
        href={action.href}
        className={cn(
          buttonVariants({ variant: 'secondary' }),
          'border-surface bg-surface text-text focus-visible:outline-focus-on-dark',
        )}
      >
        {action.label}
        <ArrowUpRight size={16} strokeWidth={1.75} aria-hidden="true" />
      </Link>
    </div>
  );
}
