'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface Dashboard {
  stats: {
    coursesEnrolled: number;
    active: number;
    completed: number;
    studyHoursTotal: number;
    studyHours7d: number;
    streakDays: number;
  };
  continueLearning: {
    enrollmentId: string;
    course: { slug: string; title: string } | null;
    progressPct: number;
    nextLesson: { id: string; title: string } | null;
  } | null;
  courses: {
    enrollmentId: string;
    status: string;
    progressPct: number;
    course: { slug: string; title: string } | null;
  }[];
}

export default function DashboardPage() {
  const { user, loading } = useAuth();
  const { data, isLoading } = useQuery({
    queryKey: ['dashboard', user?.id],
    staleTime: 0,
    refetchInterval: 30000,
    queryFn: () => api.get<Dashboard>('/v1/dashboard'),
    enabled: !!user,
  });

  const certs = useQuery({
    queryKey: ['certificates', user?.id],
    enabled: !!user,
    staleTime: 0,
    refetchInterval: 15000,
    queryFn: () =>
      api.get<{ certificateNo: string; courseTitle: string; status: string }[]>(
        '/v1/certificates',
      ),
  });
  if (loading) return <p>Loading…</p>;
  if (!user)
    return (
      <p>
        Please{' '}
        <Link href="/login" className="text-gn-primary">
          log in
        </Link>
        .
      </p>
    );
  if (isLoading || !data) return <p>Loading your dashboard…</p>;

  const s = data.stats;
  return (
    <div className="space-y-8">
      <h1 className="font-display text-3xl font-bold">
        Hi, {user.fullName.split(' ')[0]}
      </h1>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {[
          ['Enrolled', s.coursesEnrolled],
          ['Completed', s.completed],
          ['Study hrs', s.studyHoursTotal],
          ['Streak', `${s.streakDays}d`],
        ].map(([label, val]) => (
          <div key={label} className="gn-card p-4">
            <div className="font-mono text-2xl font-bold text-gn-primary">
              {val}
            </div>
            <div className="text-xs uppercase text-black/50">{label}</div>
          </div>
        ))}
      </div>

      {data.continueLearning?.course && (
        <div className="gn-card p-6">
          <div className="text-xs uppercase text-black/50">
            Continue learning
          </div>
          <h2 className="mt-1 font-display text-xl font-semibold">
            {data.continueLearning.course.title}
          </h2>
          <div className="mt-2 h-2 w-full rounded-full bg-black/10">
            <div
              className="h-2 rounded-full bg-gn-primary"
              style={{ width: `${data.continueLearning.progressPct}%` }}
            />
          </div>
          {data.continueLearning.nextLesson && (
            <Link
              href={`/learn/${data.continueLearning.course.slug}/${data.continueLearning.nextLesson.id}`}
              className="gn-btn mt-4"
            >
              Resume: {data.continueLearning.nextLesson.title}
            </Link>
          )}
        </div>
      )}

      <div>
        <h2 className="mb-3 font-display text-xl font-semibold">
          My certificates
        </h2>
        {certs.data?.map((c) => (
          <Link
            key={c.certificateNo}
            className="gn-card mb-3 block p-4 text-gn-primary"
            href={'/verify/' + c.certificateNo}
          >
            {c.courseTitle} · {c.status} · {c.certificateNo} →
          </Link>
        ))}
        {!certs.data?.length && (
          <p className="text-sm">
            {certs.error
              ? 'Unable to retrieve certificates.'
              : 'Certificates appear here when you meet the course requirements.'}
          </p>
        )}
        <h2 className="mt-8 mb-3 font-display text-xl font-semibold">
          My courses
        </h2>
        <div className="space-y-2">
          {data.courses.map((c) => (
            <div
              key={c.enrollmentId}
              className="gn-card flex items-center justify-between p-4"
            >
              <Link
                className="font-semibold text-gn-primary"
                href={'/classroom/' + c.enrollmentId}
              >
                {c.course?.title ?? 'Open course'} →
              </Link>
              <span className="text-sm text-black/50">
                {c.status} · {c.progressPct}%
              </span>
            </div>
          ))}
          {data.courses.length === 0 && (
            <p className="text-black/50">
              No enrollments yet —{' '}
              <Link href="/courses" className="text-gn-primary">
                browse courses
              </Link>
              .
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
