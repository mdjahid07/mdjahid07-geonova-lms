import { serverGet } from '@/lib/server-api';
import type { CertVerify } from '@geonova/contracts';

// SSR — must be live-accurate and crawlable/shareable (arch 3.1).
export const dynamic = 'force-dynamic';

export default async function VerifyPage({
  params,
}: {
  params: { certNo: string };
}) {
  const cert = await serverGet<CertVerify>(
    `/v1/public/certificates/${params.certNo}`,
    0,
  );

  if (!cert) {
    return (
      <div className="mx-auto max-w-lg text-center">
        <div className="gn-card p-8">
          <div className="text-4xl">❓</div>
          <h1 className="mt-4 font-display text-2xl font-bold">
            Certificate not found
          </h1>
          <p className="mt-2 text-black/60">
            We could not verify number{' '}
            <span className="font-mono">{params.certNo}</span>. Check the number
            and try again.
          </p>
        </div>
      </div>
    );
  }

  const revoked = cert.status === 'REVOKED';
  return (
    <div className="mx-auto max-w-lg">
      <div
        className={`gn-card p-8 ${revoked ? 'border-gn-danger' : 'border-gn-success'}`}
      >
        <div className="flex items-center gap-3">
          <div className="text-3xl">{revoked ? '⚠️' : '✅'}</div>
          <div>
            <div
              className={`font-display text-xl font-bold ${revoked ? 'text-gn-danger' : 'text-gn-success'}`}
            >
              {revoked ? 'Certificate revoked' : 'Valid certificate'}
            </div>
            <div className="font-mono text-sm text-black/50">
              {cert.certificateNo}
            </div>
          </div>
        </div>

        <dl className="mt-6 space-y-3 text-sm">
          <Row label="Learner" value={cert.learnerName} />
          <Row label="Course" value={cert.courseTitle} />
          {cert.instructorName && (
            <Row label="Instructor" value={cert.instructorName} />
          )}
          {cert.grade && <Row label="Grade" value={cert.grade} />}
          {cert.finalScore != null && (
            <Row label="Score" value={`${cert.finalScore}%`} />
          )}
          {cert.issuedAt && (
            <Row
              label="Issued"
              value={new Date(cert.issuedAt).toLocaleDateString('en-IN')}
            />
          )}
          {revoked && cert.revokeReason && (
            <Row label="Reason" value={cert.revokeReason} />
          )}
        </dl>

        {cert.contentHash && (
          <div className="mt-6 rounded-input bg-gn-surface p-3">
            <div className="text-xs uppercase text-black/40">
              Content hash (SHA-256)
            </div>
            <div className="break-all font-mono text-xs">
              {cert.contentHash}
            </div>
          </div>
        )}
      </div>
      <p className="mt-3 text-center text-xs text-black/40">
        Independently verified by GeoNova Analytics.
      </p>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between border-b border-black/5 pb-2">
      <dt className="text-black/50">{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  );
}
