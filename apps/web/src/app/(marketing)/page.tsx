import { Terrain } from '@/components/terrain';
import Link from 'next/link';
import { serverGet } from '@/lib/server-api';
import { CourseCard } from '@/components/course-card';
import type { CourseCard as Course } from '@geonova/contracts';

// SSG + ISR — SEO is the acquisition channel (arch 3.1).
export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const list = await serverGet<{ items: Course[] }>(
    '/v1/courses?sort=popular&limit=6',
  );
  const courses = list?.items ?? [];

  return (
    <div className="space-y-12">
      <section className="grid overflow-hidden rounded-2xl bg-gn-deep text-white md:grid-cols-[1.25fr_1fr]">
        <div className="p-7 sm:p-12">
          <div className="mb-5 text-xs font-bold uppercase tracking-[.2em] text-teal-200">
            GeoNova Analytics / GIS Academy
          </div>
          <h1 className="text-4xl font-bold leading-tight tracking-tight sm:text-5xl">
            Learn GIS by
            <br /> <span className="text-teal-200">making maps.</span>
          </h1>
          <p className="my-6 max-w-md text-white/80">
            Plot your first coordinates in QGIS, measure distances and put your
            skills to work on practical mapping projects.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link href="/courses" className="gn-btn-accent">
              Browse courses →
            </Link>
            <Link href="/courses/intro-to-gis" className="gn-btn">
              Start free
            </Link>
          </div>
        </div>
        <div className="relative min-h-40 overflow-hidden">
          <div className="absolute inset-0">
            <Terrain />
          </div>
        </div>
      </section>
      <section>
        <h2 className="mb-4 font-display text-2xl font-semibold">
          Explore courses
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {courses.map((c) => (
            <CourseCard key={c.id} course={c} />
          ))}
          {courses.length === 0 && (
            <p className="text-black/50">
              {list
                ? 'New courses are coming soon.'
                : 'The course catalog is temporarily unavailable.'}
            </p>
          )}
        </div>
      </section>

      <section className="gn-card flex flex-wrap items-center justify-between gap-4 p-6">
        <div>
          <h2 className="text-xl font-semibold">Verify a certificate</h2>
          <p className="text-sm text-slate-600">
            Enter the number printed on a GeoNova certificate.
          </p>
        </div>
        <form action="/verify" className="flex gap-2">
          <input
            className="gn-input min-w-0"
            required
            name="number"
            aria-label="Certificate number"
            placeholder="GNA-2026-…"
          />
          <button className="gn-btn">Verify</button>
        </form>
      </section>
    </div>
  );
}
