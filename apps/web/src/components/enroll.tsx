'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
export function Enroll({
  id,
  slug,
  free,
}: {
  id: string;
  slug: string;
  free: boolean;
}) {
  const { user, loading } = useAuth(),
    router = useRouter();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function go() {
    if (!user) {
      sessionStorage.setItem('course', slug);
      router.push('/login');
      return;
    }
    if (!free) {
      router.push('/checkout?course=' + encodeURIComponent(slug));
      return;
    }
    setBusy(true);
    try {
      const res = await api.post<{ id: string }>(
        '/v1/courses/' + id + '/enroll',
      );
      router.push('/classroom/' + res.id);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <>
      <button
        disabled={loading || busy}
        className="gn-btn-accent mt-4 w-full"
        onClick={go}
      >
        {busy ? 'Opening…' : free ? 'Enroll free' : 'Buy now'}
      </button>
      <p role="alert">{error}</p>
    </>
  );
}
