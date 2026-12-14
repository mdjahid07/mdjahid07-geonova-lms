import { redirect } from 'next/navigation';
export default function Verify({
  searchParams,
}: {
  searchParams: { number?: string };
}) {
  const id = String(searchParams.number || '')
    .trim()
    .toUpperCase();
  redirect(
    /^GNA-[A-Z0-9-]+$/.test(id)
      ? '/verify/' + encodeURIComponent(id)
      : '/verify/invalid',
  );
}
