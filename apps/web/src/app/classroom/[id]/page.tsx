'use client';
import { Assessments } from '@/components/assessments';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
interface ClassRoom {
  course: { id: string; title: string; slug: string };
  progressPct: number;
  modules: {
    id: string;
    title: string;
    lessons: {
      id: string;
      title: string;
      locked: boolean;
      completed: boolean;
    }[];
  }[];
}
export default function Classroom({ params }: { params: { id: string } }) {
  const { user, loading } = useAuth();
  const { data, error } = useQuery({
    staleTime: 0,
    queryKey: ['class', user?.id, params.id],
    queryFn: () => api.get<ClassRoom>('/v1/enrollments/' + params.id),
    enabled: !!user,
  });
  if (!loading && !user) return <Link href="/login">Log in to continue</Link>;
  if (error) return <p role="alert">{error.message}</p>;
  if (!data) return <p>Opening course…</p>;
  return (
    <section className="mx-auto max-w-3xl space-y-5">
      <Link href="/dashboard" className="text-gn-primary">
        ← My learning
      </Link>
      <h1 className="text-3xl font-bold">{data.course.title}</h1>
      <p>{data.progressPct}% complete</p>
      {data.modules.map((m) => (
        <div key={m.id} className="gn-card p-6">
          <h2 className="mb-4 text-xl font-semibold">{m.title}</h2>
          {m.lessons.map((l, i) => (
            <div
              key={l.id}
              className="flex items-center justify-between border-t py-4"
            >
              <span>
                {i + 1}. {l.title}
              </span>
              {l.locked ? (
                'Locked'
              ) : (
                <Link
                  className="gn-btn"
                  href={'/learn/' + data.course.slug + '/' + l.id}
                >
                  {l.completed ? '✓ Review' : 'Open lesson →'}
                </Link>
              )}
            </div>
          ))}
        </div>
      ))}
      <Assessments courseId={data.course.id} />
    </section>
  );
}
