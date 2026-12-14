import { serverGet } from '@/lib/server-api';
import { CourseCard } from '@/components/course-card';
import type { CourseCard as Course } from '@geonova/contracts';

export const revalidate = 60;

export default async function CoursesPage({
  searchParams,
}: {
  searchParams: { q?: string; category?: string; level?: string };
}) {
  const qs = new URLSearchParams();
  if (searchParams.q) qs.set('q', searchParams.q);
  if (searchParams.category) qs.set('category', searchParams.category);
  if (searchParams.level) qs.set('level', searchParams.level);
  qs.set('limit', '24');

  const list = await serverGet<{ items: Course[]; total: number }>(
    `/v1/courses?${qs}`,
  );
  const courses = list?.items ?? [];

  return (
    <div>
      <h1 className="mb-6 font-display text-3xl font-bold">Courses</h1>
      <form className="mb-6 flex gap-2" action="/courses">
        <input
          name="q"
          defaultValue={searchParams.q}
          placeholder="Search courses…"
          className="gn-input max-w-sm"
        />
        <button className="gn-btn">Search</button>
      </form>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {courses.map((c) => (
          <CourseCard key={c.id} course={c} />
        ))}
      </div>
      {courses.length === 0 && (
        <p className="text-black/50">
          {list
            ? 'No courses match.'
            : 'The course catalog is temporarily unavailable.'}
        </p>
      )}
    </div>
  );
}
