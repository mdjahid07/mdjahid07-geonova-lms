'use client';
import { Teaching, Grading } from '@/components/teaching';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
type Course = {
  id: string;
  title: string;
  slug: string;
  status: string;
  modules: {
    id: string;
    title: string;
    lessons: { id: string; title: string; contentMd?: string; type: string }[];
  }[];
};
export default function Studio() {
  const { user, loading } = useAuth();
  const admin = user?.roles.some((r) => ['ADMIN', 'SUPER_ADMIN'].includes(r));
  const allowed = admin || user?.roles.includes('INSTRUCTOR');
  const [selected, select] = useState(''),
    [message, say] = useState(''),
    [busy, wait] = useState(false);
  const list = useQuery({
    queryKey: ['studio', user?.id],
    enabled: !!allowed,
    queryFn: () => api.get<Course[]>('/v1/courses/studio/list'),
  });
  const [q, search] = useState('');
  const members = useQuery({
    queryKey: ['members', user?.id, q],
    enabled: !!admin,
    queryFn: () =>
      api.get<{
        total: number;
        items: {
          id: string;
          fullName: string;
          email: string;
          status: string;
        }[];
      }>('/v1/users?q=' + encodeURIComponent(q)),
  });
  if (loading) return <p>Loading…</p>;
  if (!allowed) return <p>Instructor or administrator access required.</p>;
  const c = list.data?.find((x) => x.id === selected) ?? list.data?.[0];
  async function save(
    path: string,
    body = {},
    form?: HTMLFormElement,
    patch = false,
  ) {
    wait(true);
    say('');
    try {
      const result = await (patch ? api.patch : api.post)<{ id: string }>(
        '/v1/' + path,
        body,
      );
      if (path === 'courses') select(result.id);
      form?.reset();
      await list.refetch();
      say('Changes saved.');
    } catch (e) {
      say((e as Error).message);
    } finally {
      wait(false);
    }
  }
  function editor(
    path: string,
    label: string,
    lesson?: { title: string; contentMd?: string },
  ) {
    const article = path.includes('lessons');
    return (
      <form
        className="space-y-2 my-3"
        onSubmit={(e) => {
          e.preventDefault();
          const f = e.currentTarget,
            d = new FormData(f);
          void save(
            path,
            {
              title: d.get('title'),
              ...(article ? { type: 'ARTICLE', contentMd: d.get('text') } : {}),
              ...(path === 'courses'
                ? {
                    subtitle: d.get('subtitle'),
                    priceAmount: Math.round(Number(d.get('price')) * 100),
                  }
                : {}),
            },
            lesson ? undefined : f,
            !!lesson,
          );
        }}
      >
        <input
          className="gn-input"
          name="title"
          placeholder="Title"
          aria-label={label + ' title'}
          required
          maxLength={160}
          defaultValue={lesson?.title}
        />
        {path === 'courses' && (
          <>
            <input
              name="subtitle"
              placeholder="Short description"
              className="gn-input"
            />
            <label className="block text-sm">
              Price in ₹ (0 for free)
              <input
                className="gn-input"
                name="price"
                type="number"
                min="0"
                step=".01"
                defaultValue="0"
                required
              />
            </label>
          </>
        )}
        {article && (
          <textarea
            className="gn-input"
            rows={6}
            placeholder="Lesson text"
            required
            name="text"
            defaultValue={lesson?.contentMd}
          />
        )}
        <button className="gn-btn" disabled={busy}>
          {label}
        </button>
      </form>
    );
  }
  return (
    <>
      <h1 className="text-3xl font-bold">Course studio</h1>
      <p className="sticky top-0 z-10 bg-white text-gn-primary" role="status">
        {message || list.error?.message}
      </p>
      <div className="mt-6 grid gap-5 md:grid-cols-3">
        <aside className="gn-card p-4">
          <h2 className="font-bold">New course</h2>
          {editor('courses', 'Create draft')}
          {list.data?.map((x) => (
            <button
              className={
                'block w-full rounded p-3 text-left ' +
                (x.id === c?.id ? 'bg-teal-100' : '')
              }
              key={x.id}
              onClick={() => select(x.id)}
            >
              {x.title}
              <small className="block">{x.status}</small>
            </button>
          ))}
        </aside>
        {c && (
          <section key={c.id} className="gn-card p-6 md:col-span-2">
            <p className="text-xs text-gn-primary">{c.status}</p>
            <h2 className="text-2xl font-bold">{c.title}</h2>
            {c.modules.map((m) => (
              <div key={m.id} className="my-4 rounded bg-gn-surface p-4">
                <h3 className="font-bold">{m.title}</h3>
                {m.lessons.map((l) => (
                  <details key={l.id} className="my-3">
                    <summary className="cursor-pointer">{l.title}</summary>
                    {l.type === 'ARTICLE' && c.status === 'DRAFT' ? (
                      editor('lessons/' + l.id, 'Save lesson', l)
                    ) : (
                      <p className="whitespace-pre-wrap">
                        {l.contentMd || l.type}
                      </p>
                    )}
                  </details>
                ))}
                {c.status === 'DRAFT' &&
                  editor('modules/' + m.id + '/lessons', 'Add article')}
              </div>
            ))}
            {c.status === 'DRAFT' && (
              <>
                {editor('courses/' + c.id + '/modules', 'Add module')}
                <button
                  className="gn-btn-accent"
                  disabled={busy}
                  onClick={() => save('courses/' + c.id + '/submit-review')}
                >
                  Submit for review
                </button>
              </>
            )}
            {admin && c.status === 'IN_REVIEW' && (
              <button
                className="gn-btn"
                disabled={busy}
                onClick={() => save('courses/' + c.id + '/publish')}
              >
                Publish course
              </button>
            )}
            {c.status === 'PUBLISHED' && (
              <a className="text-gn-primary" href={'/courses/' + c.slug}>
                View course →
              </a>
            )}
            <Teaching id={c.id} />
          </section>
        )}
      </div>
      <Grading />
      {admin && (
        <section className="gn-card mt-5 p-5">
          <h2 className="text-xl font-bold">
            Accounts · {members.data?.total}
          </h2>
          <input
            className="gn-input my-4"
            placeholder="Search name or email"
            onChange={(e) => search(e.target.value)}
          />
          {members.error?.message}
          {members.data?.items.map((m) => (
            <p key={m.id} className="border-t py-2">
              {m.fullName} · {m.email} · {m.status}
            </p>
          ))}
        </section>
      )}
    </>
  );
}
