'use client';

import { ChevronRight, Play } from 'lucide-react';
import Link from 'next/link';
import { useRef, useState, type MouseEvent } from 'react';

import { Card } from '@dakly/ui/card';
import { cn } from '@dakly/ui/cn';
import { PageHeader } from '@dakly/ui/page-header';

import { guideTopics, type GuideTopic } from './guide-lessons';
import { VideoGuidePanel } from './video-guide-panel';

const thumbnailColors = [
  'from-text-secondary to-brand-dark',
  'from-action-hover to-brand-dark',
  'from-success to-brand-dark',
  'from-ai to-brand-dark',
];

export function VideoGuideScreen({ topic }: { topic?: string }) {
  const selected = guideTopics.find((item) => item.key === topic);
  const visibleTopics = selected ? [selected] : guideTopics;
  const lessons = visibleTopics.flatMap((group) =>
    group.lessons.map((lesson) => ({ ...lesson, topic: group.title })),
  );
  const [openLessonKey, setOpenLessonKey] = useState<string>();
  const opener = useRef<HTMLButtonElement | null>(null);
  const activeIndex = lessons.findIndex((lesson) => lesson.key === openLessonKey);
  const active = lessons[activeIndex];
  const previous = lessons[activeIndex - 1];
  const next = lessons[activeIndex + 1];

  function openLesson(lessonKey: string, event: MouseEvent<HTMLButtonElement>) {
    opener.current = event.currentTarget;
    setOpenLessonKey(lessonKey);
  }

  function closeLesson() {
    setOpenLessonKey(undefined);
    opener.current?.focus();
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5">
      <PageHeader
        title="Video guide"
        description="Browse short lessons by topic. Open a lesson to see the steps and jump to the right page."
      />
      <GuideTopicNavigation selected={selected?.key} />
      {visibleTopics.map((group) => (
        <GuideTopicSection key={group.key} group={group} onOpen={openLesson} />
      ))}
      {active ? (
        <VideoGuidePanel
          lesson={active}
          onClose={closeLesson}
          onPrevious={previous ? () => setOpenLessonKey(previous.key) : undefined}
          onNext={next ? () => setOpenLessonKey(next.key) : undefined}
        />
      ) : null}
    </div>
  );
}

function GuideTopicNavigation({ selected }: { selected?: string }) {
  return (
    <nav aria-label="Guide topics" className="flex gap-2 overflow-x-auto px-1 pt-1 pb-3">
      <Link
        href="/video-guide"
        scroll={false}
        aria-current={selected ? undefined : 'page'}
        className={topicLink(!selected)}
      >
        All
      </Link>
      {guideTopics.map((group) => (
        <Link
          key={group.key}
          href={`/video-guide?topic=${group.key}`}
          scroll={false}
          aria-current={selected === group.key ? 'page' : undefined}
          className={topicLink(selected === group.key)}
        >
          {group.title}
        </Link>
      ))}
    </nav>
  );
}

type GuideTopicSectionProps = {
  group: GuideTopic;
  onOpen: (lessonKey: string, event: MouseEvent<HTMLButtonElement>) => void;
};

function GuideTopicSection({ group, onOpen }: GuideTopicSectionProps) {
  return (
    <section aria-labelledby={`guide-${group.key}`} className="space-y-3">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h2 id={`guide-${group.key}`} className="text-md font-semibold tracking-tight">
          {group.title}
        </h2>
        <span className="text-sm text-text-muted">
          {group.lessons.length} {group.lessons.length === 1 ? 'lesson' : 'lessons'}
        </span>
      </div>
      <Card className="p-0">
        <ul className="divide-y divide-border">
          {group.lessons.map((lesson, index) => (
            <li key={lesson.key}>
              <button
                type="button"
                className="group flex w-full min-w-0 items-center gap-3 rounded-lg p-3 text-left hover:bg-surface-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus sm:gap-4 sm:p-4"
                aria-haspopup="dialog"
                onClick={(event) => onOpen(lesson.key, event)}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'grid aspect-video w-16 shrink-0 place-items-center rounded-md bg-linear-to-br sm:w-24',
                    thumbnailColors[index % thumbnailColors.length],
                  )}
                >
                  <span className="grid size-7 place-items-center rounded-full bg-surface text-text">
                    <Play size={12} strokeWidth={1.75} />
                  </span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold wrap-anywhere">{lesson.title}</span>
                  <span className="mt-0.5 block text-sm wrap-anywhere text-text-muted">
                    {lesson.description}
                  </span>
                </span>
                <ChevronRight
                  aria-hidden="true"
                  size={16}
                  strokeWidth={1.75}
                  className="shrink-0 text-text-muted group-hover:text-action"
                />
              </button>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}

function topicLink(active: boolean) {
  return cn(
    'inline-flex min-h-10 shrink-0 items-center rounded-full border px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
    active
      ? 'border-inverse bg-inverse text-on-primary'
      : 'border-border-strong bg-surface text-text-secondary hover:bg-surface-hover hover:text-text',
  );
}
