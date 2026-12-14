'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth';
type Item = {
  submissionId: string;
  assignment: string;
  notesMd?: string;
  maxScore: number;
  status: string;
  autoScore?: number;
};
export function Grading() {
  const { user } = useAuth();
  const queue = useQuery({
    queryKey: ['marking', user?.id],
    queryFn: () => api.get<{ items: Item[] }>('/v1/instructor/grading-queue'),
    refetchInterval: 30000,
  });
  const [message, say] = useState('');
  return (
    <section className="gn-card mt-6 p-5">
      <h2 className="text-xl font-bold">Grading queue</h2>
      <p role="status">{message || queue.error?.message}</p>
      {queue.data?.items.length === 0 && <p>No work awaiting review.</p>}
      {queue.data?.items.map((x) => (
        <form
          className="my-3 space-y-2 border-t pt-3"
          key={x.submissionId}
          onSubmit={async (e) => {
            e.preventDefault();
            const d = new FormData(e.currentTarget);
            try {
              await api.post('/v1/submissions/' + x.submissionId + '/grade', {
                finalScore: Number(d.get('score')),
                feedbackMd: d.get('feedback'),
              });
              say('Grade saved');
              await queue.refetch();
            } catch (err) {
              say((err as Error).message);
            }
          }}
        >
          <strong>
            {x.assignment} · {x.status}
          </strong>
          <p>{x.notesMd}</p>
          {x.autoScore != null && <p>Automatic score {x.autoScore}</p>}
          <label>
            Score out of {x.maxScore}
            <input
              className="gn-input"
              type="number"
              step=".01"
              name="score"
              min={0}
              max={x.maxScore}
              required
            />
          </label>
          <input name="feedback" placeholder="Feedback" className="gn-input" />
          <button className="gn-btn">Save grade</button>
        </form>
      ))}
    </section>
  );
}
export function Teaching({ id }: { id: string }) {
  const [message, say] = useState(''),
    [busy, wait] = useState(false);
  async function create(f: HTMLFormElement, quiz: boolean) {
    const data = new FormData(f),
      title = String(data.get('title')),
      body = String(data.get('body'));
    wait(true);
    say('');
    try {
      if (quiz) {
        const bank = await api.post<{ id: string }>('/v1/question-banks', {
          name: title,
          courseId: id,
        });
        const q = await api.post<{ id: string }>(
          '/v1/question-banks/' + bank.id + '/questions',
          {
            type: 'MCQ',
            stemMd: body,
            options: ['a', 'b', 'c'].map((k) => ({
              id: k,
              text: data.get(k),
              isCorrect: k === 'a',
            })),
          },
        );
        const exam = await api.post<{ examId: string }>(
          '/v1/courses/' + id + '/exams',
          {
            title,
            durationMinutes: 10,
            maxAttempts: 3,
            questions: [{ questionId: q.id, marks: 1 }],
          },
        );
        await api.post('/v1/exams/' + exam.examId + '/publish');
      } else
        await api.post('/v1/courses/' + id + '/assignments', {
          title,
          instructionsMd: body,
          maxScore: 100,
        });
      say('Published to classroom');
      f.reset();
    } catch (e) {
      say((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="my-4 border-t pt-3">
      {[false, true].map((quiz) => (
        <details key={String(quiz)} className="my-2">
          <summary className="cursor-pointer text-gn-primary">
            {quiz ? 'Add a quick quiz' : 'Add a written assignment'}
          </summary>
          <form
            className="my-3 space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              void create(e.currentTarget, quiz);
            }}
          >
            <input
              className="gn-input"
              name="title"
              placeholder="Assessment title"
              required
            />
            <textarea
              className="gn-input"
              name="body"
              placeholder={quiz ? 'Question' : 'Assignment instructions'}
              required
            />
            {quiz && (
              <>
                <input
                  className="gn-input"
                  name="a"
                  placeholder="Correct answer"
                  required
                />
                <input
                  className="gn-input"
                  name="b"
                  placeholder="Incorrect answer 1"
                  required
                />
                <input
                  className="gn-input"
                  name="c"
                  placeholder="Incorrect answer 2"
                  required
                />
                <p>One question · 10 minutes · 3 attempts</p>
              </>
            )}
            <button disabled={busy} className="gn-btn">
              Publish to classroom
            </button>
          </form>
        </details>
      ))}
      <p role="status">{message}</p>
    </div>
  );
}
