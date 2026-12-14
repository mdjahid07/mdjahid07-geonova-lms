import { Terrain } from './terrain';
import Link from 'next/link';
import { formatINR, type CourseCard as Course } from '@geonova/contracts';

export function CourseCard({ course }: { course: Course }) {
  return (
    <Link
      href={`/courses/${course.slug}`}
      className="gn-card block overflow-hidden transition hover:shadow-md"
    >
      <div className="aspect-[2.6/1] bg-gn-deep/5">
        {course.thumbnailUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={course.thumbnailUrl}
            alt={course.title}
            className="h-full w-full object-cover"
          />
        ) : (
          <Terrain warm={course.priceAmount > 0} />
        )}
      </div>
      <div className="p-4">
        <div className="mb-1 text-xs uppercase tracking-wide text-gn-primary">
          {course.level}
        </div>
        <h3 className="font-display font-semibold leading-tight">
          {course.title}
        </h3>
        {course.subtitle && (
          <p className="mt-1 text-sm text-black/60">{course.subtitle}</p>
        )}
        <div className="mt-3 flex items-center justify-between">
          <span className="font-mono font-semibold">
            {course.priceAmount === 0 ? 'Free' : formatINR(course.priceAmount)}
          </span>
          <span className="text-xs text-black/50">
            {course.ratingAvg > 0
              ? '★ ' + course.ratingAvg.toFixed(1) + ' · '
              : ''}
            {course.lessonCount}{' '}
            {course.lessonCount === 1 ? 'lesson' : 'lessons'}
          </span>
        </div>
      </div>
    </Link>
  );
}
