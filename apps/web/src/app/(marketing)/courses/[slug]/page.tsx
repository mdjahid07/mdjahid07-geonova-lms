import { notFound } from 'next/navigation';
import { Enroll } from '@/components/enroll';
import { serverGet } from '@/lib/server-api';
import { formatINR } from '@geonova/contracts';

export const revalidate = 60;

interface CourseDetail {
  id: string;
  slug: string;
  title: string;
  subtitle?: string;
  description?: string;
  level: string;
  priceAmount: number;
  mrpAmount?: number | null;
  outcomes?: string[];
  prerequisites?: string[];
  softwareRequired?: string[];
  modules: {
    id: string;
    title: string;
    lessons: { id: string; title: string; type: string; isPreview: boolean }[];
  }[];
}

export default async function CourseDetailPage({
  params,
}: {
  params: { slug: string };
}) {
  const course = await serverGet<CourseDetail>(`/v1/courses/${params.slug}`);
  if (!course) notFound();

  return (
    <div className="grid gap-8 lg:grid-cols-3">
      <div className="lg:col-span-2">
        <div className="mb-2 text-xs uppercase tracking-wide text-gn-primary">
          {course.level}
        </div>
        <h1 className="font-display text-3xl font-bold">{course.title}</h1>
        {course.subtitle && (
          <p className="mt-2 text-lg text-black/70">{course.subtitle}</p>
        )}
        {course.description && (
          <p className="mt-4 text-black/80">{course.description}</p>
        )}

        {course.outcomes && course.outcomes.length > 0 && (
          <section className="mt-8">
            <h2 className="font-display text-xl font-semibold">
              What you'll learn
            </h2>
            <ul className="mt-3 grid gap-2 sm:grid-cols-2">
              {course.outcomes.map((o) => (
                <li key={o} className="flex gap-2 text-sm">
                  <span className="text-gn-primary">✓</span>
                  {o}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="mt-8">
          <h2 className="font-display text-xl font-semibold">Curriculum</h2>
          <div className="mt-3 space-y-3">
            {course.modules.map((m) => (
              <div key={m.id} className="gn-card p-4">
                <h3 className="font-medium">{m.title}</h3>
                <ul className="mt-2 space-y-1 text-sm text-black/70">
                  {m.lessons.map((l) => (
                    <li
                      key={l.id}
                      className="flex items-center justify-between"
                    >
                      <span>
                        <span className="mr-2 text-xs uppercase text-black/40">
                          {l.type}
                        </span>
                        {l.title}
                      </span>
                      {l.isPreview && (
                        <span className="text-xs text-gn-primary">Preview</span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      </div>

      <aside>
        <div className="gn-card sticky top-6 p-6">
          <div className="flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold">
              {course.priceAmount === 0
                ? 'Free'
                : formatINR(course.priceAmount)}
            </span>
            {course.mrpAmount ? (
              <span className="text-sm text-black/40 line-through">
                {formatINR(course.mrpAmount)}
              </span>
            ) : null}
          </div>
          <Enroll
            id={course.id}
            slug={course.slug}
            free={course.priceAmount === 0}
          />
          {course.softwareRequired && course.softwareRequired.length > 0 && (
            <p className="mt-4 text-xs text-black/50">
              Software: {course.softwareRequired.join(', ')}
            </p>
          )}
        </div>
      </aside>
    </div>
  );
}
