'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/lib/auth';

export default function LoginPage() {
  const { login } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(email, password);
      const slug = sessionStorage.getItem('course');
      sessionStorage.removeItem('course');
      router.push(slug ? '/courses/' + encodeURIComponent(slug) : '/dashboard');
    } catch {
      setError('Invalid credentials');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-sm">
      <h1 className="mb-6 font-display text-2xl font-bold">Log in</h1>
      <form onSubmit={submit} className="space-y-3">
        <input
          className="gn-input"
          type="email"
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <input
          className="gn-input"
          type="password"
          placeholder="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        {error && <p className="text-sm text-gn-danger">{error}</p>}
        <button className="gn-btn w-full" disabled={busy}>
          {busy ? '…' : 'Log in'}
        </button>
      </form>
      <p className="mt-4 text-sm text-black/60">
        No account?{' '}
        <Link href="/register" className="text-gn-primary">
          Sign up
        </Link>
      </p>
    </div>
  );
}
