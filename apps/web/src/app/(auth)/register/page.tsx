'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { registerSchema } from '@geonova/contracts';
import { useAuth } from '@/lib/auth';

export default function RegisterPage() {
  const { register } = useAuth();
  const router = useRouter();
  const [form, setForm] = useState({ fullName: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const parsed = registerSchema.safeParse(form);
    if (!parsed.success) {
      setError(parsed.error.issues[0].message);
      return;
    }
    setBusy(true);
    try {
      await register(form.email, form.password, form.fullName);
      const slug = sessionStorage.getItem('course');
      sessionStorage.removeItem('course');
      router.push(slug ? '/courses/' + encodeURIComponent(slug) : '/dashboard');
    } catch (e: any) {
      setError(e?.message ?? 'Registration failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-sm">
      <h1 className="mb-6 font-display text-2xl font-bold">
        Create your account
      </h1>
      <form onSubmit={submit} className="space-y-3">
        <input
          className="gn-input"
          placeholder="Full name"
          value={form.fullName}
          onChange={(e) => setForm({ ...form, fullName: e.target.value })}
        />
        <input
          className="gn-input"
          type="email"
          placeholder="Email"
          value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })}
        />
        <input
          className="gn-input"
          type="password"
          placeholder="Password (min 10 chars)"
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
        />
        {error && <p className="text-sm text-gn-danger">{error}</p>}
        <button className="gn-btn w-full" disabled={busy}>
          {busy ? '…' : 'Sign up'}
        </button>
      </form>
      <p className="mt-4 text-sm text-black/60">
        Have an account?{' '}
        <Link href="/login" className="text-gn-primary">
          Log in
        </Link>
      </p>
    </div>
  );
}
