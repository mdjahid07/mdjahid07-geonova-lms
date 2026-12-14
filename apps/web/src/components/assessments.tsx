'use client';
import { useState, useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
type Exam = {
  id: string;
  title: string;
  durationMinutes: number;
  maxAttempts: number;
};
type Assignment = {
  id: string;
  title: string;
  instructionsMd: string;
  requiredFiles: { role: string; formats?: string[]; required: boolean }[];
};
type Answer = { selectedOptions?: string[]; textAnswer?: string };
type Paper = {
  attemptId: string;
  status: string;
  expiresAt: string;
  serverNow: string;
  percentage?: number;
  questions?: {
    questionId: string;
    type: string;
    stemMd: string;
    options?: { id: string; text: string }[];
    saved: Answer | null;
  }[];
};
function Test({ exam }: { exam: Exam }) {
  const [paper, set] = useState<Paper>(),
    [msg, say] = useState(''),
    [busy, wait] = useState(false);
  const [seconds, tick] = useState(0);
  const form = useRef<HTMLFormElement>(null);
  const chain = useRef(Promise.resolve());
  const path = '/v1/attempts/' + paper?.attemptId;
  function save() {
    if (!form.current || !paper?.questions) return Promise.resolve();
    const data = new FormData(form.current);
    const answers = paper.questions.map((q) => ({
      questionId: q.questionId,
      ...(q.options?.length
        ? { selectedOptions: data.getAll(q.questionId) }
        : { textAnswer: data.get(q.questionId) }),
    }));
    const request = chain.current.then(async () => {
      await api.post(path + '/answers', { answers });
      say('Answers saved');
    });
    chain.current = request.catch(() => say('Saving failed. Please retry.'));
    return request;
  }
  async function finish(expired = false) {
    wait(true);
    try {
      if (!expired) await save();
      set(await api.post<Paper>(path + '/submit'));
      say('');
    } catch (e) {
      say((e as Error).message);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    if (!paper?.questions) return;
    const end =
      Date.now() + Date.parse(paper.expiresAt) - Date.parse(paper.serverNow);
    const timer = setInterval(() => {
      const t = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      tick(t);
      if (!t) {
        clearInterval(timer);
        void finish(true);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [paper]);
  return (
    <div className="gn-card p-5">
      <h3 className="font-bold">{exam.title}</h3>
      {!paper ? (
        <button
          className="gn-btn mt-2"
          disabled={busy}
          onClick={async () => {
            wait(true);
            try {
              set(await api.post<Paper>('/v1/exams/' + exam.id + '/attempts'));
              say('');
            } catch (e) {
              say((e as Error).message);
            } finally {
              wait(false);
            }
          }}
        >
          Start or resume · {exam.durationMinutes} min
        </button>
      ) : paper.questions ? (
        <form
          ref={form}
          onSubmit={(e) => {
            e.preventDefault();
            void finish();
          }}
          onChange={() => {
            say('Saving…');
            void save().catch(() => {});
          }}
        >
          <p className="sticky top-0 bg-white py-2 text-gn-primary">
            {Math.floor(seconds / 60)}m {seconds % 60}s remaining
          </p>
          {paper.questions.map((q, i) => (
            <fieldset key={q.questionId} className="my-4">
              <legend>
                {i + 1}. {q.stemMd}
              </legend>
              {q.options?.length ? (
                q.options.map((o) => (
                  <label key={o.id} className="block py-1">
                    <input
                      type={q.type === 'MSQ' ? 'checkbox' : 'radio'}
                      value={o.id}
                      name={q.questionId}
                      defaultChecked={q.saved?.selectedOptions?.includes(o.id)}
                    />{' '}
                    {o.text}
                  </label>
                ))
              ) : (
                <textarea
                  className="gn-input"
                  name={q.questionId}
                  defaultValue={q.saved?.textAnswer || ''}
                />
              )}
            </fieldset>
          ))}
          <button className="gn-btn" disabled={busy}>
            Submit answers
          </button>
        </form>
      ) : (
        <p>
          {paper.status}{' '}
          {paper.percentage != null ? paper.percentage + '%' : ''}
        </p>
      )}
      <p role="status">{msg}</p>
    </div>
  );
}
function Practical({ a }: { a: Assignment }) {
  const [msg, say] = useState(''),
    [busy, wait] = useState(false);
  const { user } = useAuth();
  const key = 'submission-' + user?.id + '-' + a.id;
  const [id, track] = useState('');
  useEffect(() => track(localStorage.getItem(key) || ''), [key]);
  const result = useQuery({
    queryKey: ['work', id],
    enabled: !!id,
    refetchInterval: 15000,
    queryFn: () =>
      api.get<{
        status: string;
        autoScore?: number;
        finalScore?: number;
        feedbackMd?: string;
      }>('/v1/submissions/' + id),
  });
  async function submit(form: HTMLFormElement) {
    wait(true);
    say('Uploading…');
    try {
      const data = new FormData(form);
      const files = (a.requiredFiles || [])
        .map((f) => ({ role: f.role, file: data.get(f.role) as File }))
        .filter((f) => f.file?.size);
      const draft = await api.post<{
        submissionId: string;
        uploadUrls: { url: string; role: string }[];
      }>('/v1/assignments/' + a.id + '/submissions', {
        notesMd: data.get('notes'),
        files: files.map(({ role, file }) => ({
          role,
          filename: file.name,
          sizeBytes: file.size,
          contentType: file.type || 'application/octet-stream',
        })),
      });
      for (const target of draft.uploadUrls) {
        const file = files.find((f) => f.role === target.role)!.file;
        if (
          !(
            await fetch(target.url, {
              method: 'PUT',
              body: file,
              headers: {
                'Content-Type': file.type || 'application/octet-stream',
              },
            })
          ).ok
        )
          throw Error('File upload failed');
      }
      await api.post('/v1/submissions/' + draft.submissionId + '/submit');
      localStorage.setItem(key, draft.submissionId);
      track(draft.submissionId);
      say('Submitted');
      form.reset();
    } catch (e) {
      say((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <form
      className="gn-card space-y-3 p-5"
      onSubmit={(e) => {
        e.preventDefault();
        void submit(e.currentTarget);
      }}
    >
      <h3 className="font-bold">{a.title}</h3>
      <p>{a.instructionsMd}</p>
      {(a.requiredFiles || []).map((f) => (
        <label key={f.role} className="block">
          {f.role} · {f.formats?.join(', ')}
          <input
            className="block w-full"
            type="file"
            name={f.role}
            required={f.required}
          />
        </label>
      ))}
      <textarea className="gn-input" placeholder="Notes" name="notes" />
      <button className="gn-btn" disabled={busy}>
        Submit work
      </button>
      <p role="status">{msg}</p>
      {result.data && (
        <p>
          {result.data.status} · Score{' '}
          {result.data.finalScore ?? result.data.autoScore ?? 'pending'}{' '}
          {result.data.feedbackMd}
        </p>
      )}
    </form>
  );
}
export function Assessments({ courseId }: { courseId: string }) {
  const { user } = useAuth();
  const path = '/v1/courses/' + courseId;
  const exams = useQuery({
    queryKey: [path, user?.id, 'exams'],
    queryFn: () => api.get<Exam[]>(path + '/exams'),
  });
  const work = useQuery({
    queryKey: [path, user?.id, 'assignments'],
    queryFn: () => api.get<Assignment[]>(path + '/assignments'),
  });
  return (
    <>
      {(exams.error || work.error) && (
        <p>Some assessments could not be loaded.</p>
      )}
      {work.data?.map((a) => (
        <Practical a={a} key={a.id} />
      ))}
      {exams.data?.map((e) => (
        <Test exam={e} key={e.id} />
      ))}
    </>
  );
}
