'use client';

import Link from 'next/link';
import { useAuth } from '@/lib/auth';

export function SiteHeader() {
  const { user, logout, loading } = useAuth();
  return (
    <header className="border-b border-black/5 bg-white">
      <div className="mx-auto flex max-w-6xl items-center justify-between flex-wrap gap-2 px-4 py-3">
        <Link
          href="/"
          className="font-display text-xl font-bold text-gn-primary"
        >
          GeoNova
        </Link>
        <nav className="flex items-center gap-2 sm:gap-4 text-sm">
          <Link href="/courses" className="hover:text-gn-primary">
            Courses
          </Link>
          <Link href="/datasets">Datasets</Link>
          {!loading && user ? (
            <>
              <Link href="/dashboard" className="hover:text-gn-primary">
                Dashboard
              </Link>
              {user.roles.some((r) =>
                ['ADMIN', 'SUPER_ADMIN', 'INSTRUCTOR'].includes(r),
              ) && (
                <Link href="/studio" className="text-gn-primary">
                  Studio
                </Link>
              )}
              <span className="hidden md:inline text-black/50">
                {user.fullName}
              </span>
              <button onClick={() => logout()} className="text-gn-danger">
                Logout
              </button>
            </>
          ) : (
            <>
              <Link href="/login" className="hover:text-gn-primary">
                Login
              </Link>
              <Link href="/register" className="gn-btn px-3 py-1.5 text-sm">
                Sign up
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
