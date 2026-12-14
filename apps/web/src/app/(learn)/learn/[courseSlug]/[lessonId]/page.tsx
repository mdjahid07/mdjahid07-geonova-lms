'use client';

import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

import { useAuth } from '@/lib/auth';
import { useRouter } from 'next/navigation';
interface LessonContent {
  courseId: string;
  id: string;
  title: string;
  type: string;
  contentMd?: string | null;
  externalUrl?: string | null;
  hasVideo: boolean;
  durationSec?: number | null;
}
interface Playback {
  provider: string;
  playbackUrl: string | null;
  watermark: { text: string; opacity: number };
  resumePositionSec: number;
}

export default function LessonPlayer({
  params,
}: {
  params: { lessonId: string };
}) {
  const { lessonId } = params;
  const [playback, setPlayback] = useState<Playback | null>(null);
  const positionRef = useRef(0);

  const { user, loading } = useAuth(),
    router = useRouter();
  const [error, show] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  const { data: lesson, error: loadError } = useQuery({
    enabled: !!user,
    queryKey: ['lesson', user?.id, lessonId],
    queryFn: () => api.get<LessonContent>(`/v1/lessons/${lessonId}`),
  });

  // Mint a signed playback token for video lessons.
  useEffect(() => {
    if (lesson?.hasVideo) {
      api
        .post<Playback>(`/v1/lessons/${lessonId}/playback`)
        .then((p) => {
          setPlayback(p);
          positionRef.current = p.resumePositionSec;
        })
        .catch(() => show('Unable to start playback.'));
    }
  }, [lesson, lessonId]);

  useEffect(() => {
    if (!lesson) return;
    const session = api
      .post<{ sessionId: string }>('/v1/study-sessions/start', {
        courseId: lesson.courseId,
      })
      .catch(() => null);
    let ended = false;
    function end() {
      if (ended) return;
      ended = true;
      void session
        .then(
          (s) => s && api.post('/v1/study-sessions/' + s.sessionId + '/end'),
        )
        .catch(() => {});
    }
    window.addEventListener('pagehide', end);
    const timer = setInterval(() => {
      if (document.hidden || ended) return;
      const v = video.current;
      if (lesson.hasVideo && (!v || v.paused || v.seeking)) return;
      positionRef.current = v
        ? Math.floor(v.currentTime)
        : positionRef.current + 15;
      void api
        .post('/v1/lessons/' + lessonId + '/progress', {
          positionSec: positionRef.current,
          watchedDeltaSec: 15,
        })
        .catch(() => show('Progress could not be saved.'));
    }, 15000);
    return () => {
      clearInterval(timer);
      window.removeEventListener('pagehide', end);
      end();
    };
  }, [lesson?.id]);
  const cache = useQueryClient();
  async function complete() {
    try {
      await api.post('/v1/lessons/' + lessonId + '/complete');
      for (const name of ['class', 'dashboard', 'certificates'])
        cache.removeQueries({ queryKey: [name] });
      router.push('/dashboard');
    } catch {
      show('Unable to save completion. Please retry.');
    }
  }
  if (!loading && !user) return <a href="/login">Log in to view this lesson</a>;
  if (loadError) return <p role="alert">{loadError.message}</p>;
  if (!lesson) return <p>Loading lesson…</p>;

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="font-display text-2xl font-bold">{lesson.title}</h1>

      {lesson.hasVideo ? (
        <div className="relative overflow-hidden rounded-card bg-black">
          {playback?.playbackUrl ? (
            <video
              ref={video}
              onLoadedMetadata={(e) => {
                e.currentTarget.currentTime = playback.resumePositionSec || 0;
              }}
              src={playback.playbackUrl}
              controls
              className="aspect-video w-full"
            />
          ) : (
            <div className="flex aspect-video items-center justify-center text-white/60">
              Preparing secure stream…
            </div>
          )}
          {playback && (
            // Forensic watermark overlay (email · IP) — deters leaks.
            <div
              className="pointer-events-none absolute bottom-3 right-3 font-mono text-xs text-white"
              style={{ opacity: playback.watermark.opacity }}
            >
              {playback.watermark.text}
            </div>
          )}
        </div>
      ) : lesson.contentMd ? (
        <article className="gn-card whitespace-pre-wrap p-6">
          {lesson.contentMd}
        </article>
      ) : lesson.externalUrl ? (
        <a
          href={lesson.externalUrl}
          className="gn-btn"
          target="_blank"
          rel="noreferrer"
        >
          Open resource
        </a>
      ) : null}

      <p role="alert">{error}</p>
      <button onClick={complete} className="gn-btn-accent">
        Mark complete
      </button>
    </div>
  );
}
