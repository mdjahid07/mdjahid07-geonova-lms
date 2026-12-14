'use client';

import { Suspense, useEffect, useState, useRef } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatINR } from '@geonova/contracts';

interface OrderResp {
  orderId: string;
  orderNo: string;
  amount: { total: number; subtotal: number; discount: number; tax: number };
  gatewayOrderId?: string;
  checkout?: { keyId: string; prefill?: { email?: string } } | null;
}

declare global {
  interface Window {
    Razorpay?: any;
  }
}

export default function CheckoutPage() {
  return (
    <Suspense fallback={<p>Opening checkout…</p>}>
      <Checkout />
    </Suspense>
  );
}
function Checkout() {
  const key = useRef('');
  const params = useSearchParams();
  const router = useRouter();
  const { user } = useAuth();
  const slug = params.get('course');
  const [course, setCourse] = useState<{
    id: string;
    title: string;
    priceAmount: number;
  } | null>(null);
  const [coupon, setCoupon] = useState('');
  const [status, setStatus] = useState('');

  useEffect(() => {
    if (slug)
      api
        .get<any>(`/v1/courses/${slug}`, false)
        .then((c) =>
          setCourse({ id: c.id, title: c.title, priceAmount: c.priceAmount }),
        )
        .catch(() => {});
    // Load Razorpay checkout script.
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.async = true;
    document.body.appendChild(s);
    return () => {
      document.body.removeChild(s);
    };
  }, [slug]);

  const pay = async () => {
    if (!user) {
      router.push('/login');
      return;
    }
    if (!course) return;
    setStatus('Creating order…');
    // Idempotency-Key prevents a double order on a double click.
    const idem = (key.current ||= crypto.randomUUID());
    const order = await api
      .post<OrderResp>(
        '/v1/orders',
        { items: [{ courseId: course.id }], couponCode: coupon || undefined },
        true,
        { 'Idempotency-Key': idem },
      )
      .catch((e) => {
        setStatus(e?.message ?? 'Order failed');
        return null;
      });
    if (!order) return;

    if (!order.checkout || !window.Razorpay) {
      setStatus(
        'Checkout unavailable. Please contact support before retrying.',
      );
      return;
    }
    const rzp = new window.Razorpay({
      key: order.checkout.keyId,
      order_id: order.gatewayOrderId,
      amount: order.amount.total,
      currency: 'INR',
      name: 'GeoNova LMS',
      description: course.title,
      prefill: order.checkout.prefill,
      handler: () => {
        // The webhook provisions enrollment; poll our own order status.
        setStatus('Payment received — provisioning your enrollment…');
        const poll = setInterval(async () => {
          const o = await api.get<{ status: string }>(
            `/v1/orders/${order.orderId}`,
          );
          if (o.status === 'PAID') {
            clearInterval(poll);
            router.push('/dashboard');
          }
        }, 3000);
      },
    });
    rzp.open();
  };

  if (!slug) return <p>No course selected.</p>;

  return (
    <div className="mx-auto max-w-md">
      <h1 className="mb-6 font-display text-2xl font-bold">Checkout</h1>
      <div className="gn-card p-6">
        <h2 className="font-medium">{course?.title ?? 'Loading…'}</h2>
        {course && (
          <p className="mt-2 font-mono text-xl font-bold">
            {formatINR(course.priceAmount)}
          </p>
        )}
        <input
          className="gn-input mt-4"
          placeholder="Coupon code (optional)"
          value={coupon}
          onChange={(e) => {
            key.current = '';
            setCoupon(e.target.value.toUpperCase());
          }}
        />
        <button className="gn-btn-accent mt-4 w-full" onClick={pay}>
          Pay with Razorpay
        </button>
        {status && <p className="mt-3 text-sm text-black/60">{status}</p>}
        <p className="mt-4 text-xs text-black/40">
          Card details never touch our servers — Razorpay hosts the payment
          form.
        </p>
      </div>
    </div>
  );
}
