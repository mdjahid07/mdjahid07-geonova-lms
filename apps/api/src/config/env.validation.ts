import { z } from 'zod';

/**
 * Zod-validated environment. Fails fast at boot if anything required is missing,
 * so a misconfigured deployment never starts serving traffic.
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().default(4000),
  APP_URL: z.string().url().default('http://localhost:3000'),
  API_URL: z.string().url().default('http://localhost:4000'),

  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1).default('redis://localhost:6379'),

  JWT_PRIVATE_KEY_PATH: z.string().default('./keys/jwt-private.pem'),
  JWT_PUBLIC_KEY_PATH: z.string().default('./keys/jwt-public.pem'),
  JWT_ACCESS_TTL: z.coerce.number().default(900),
  JWT_REFRESH_TTL: z.coerce.number().default(2592000),
  JWT_ISSUER: z.string().default('geonova-lms'),

  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),

  // ---- media / video ----
  BUNNY_CDN_HOSTNAME: z.string().default('vz-example.b-cdn.net'),
  BUNNY_TOKEN_AUTH_KEY: z.string().default('changeme-bunny-token-key'),
  BUNNY_LIBRARY_ID: z.string().default('0'),
  VIMEO_ACCESS_TOKEN: z.string().optional(),
  MEDIA_TOKEN_TTL: z.coerce.number().default(14400), // 4 h
  CONCURRENT_STREAM_LIMIT: z.coerce.number().default(2),
  LESSON_COMPLETE_THRESHOLD: z.coerce.number().default(0.9), // 90% watched

  // ---- S3 / MinIO ----
  S3_ENDPOINT: z.string().default('http://localhost:9000'),
  S3_REGION: z.string().default('ap-south-1'),
  S3_ACCESS_KEY: z.string().default('geonova'),
  S3_SECRET_KEY: z.string().default('geonova-secret'),
  S3_BUCKET_DATASETS: z.string().default('geonova-datasets'),
  S3_BUCKET_SUBMISSIONS: z.string().default('geonova-submissions'),
  S3_BUCKET_CERTIFICATES: z.string().default('geonova-certificates'),
  S3_BUCKET_QUARANTINE: z.string().default('geonova-quarantine'),
  S3_FORCE_PATH_STYLE: z.coerce.boolean().default(true),
  S3_PRESIGN_TTL: z.coerce.number().default(900), // 15 min

  // ---- GeoServer ----
  GEOSERVER_URL: z.string().default('http://localhost:8080/geoserver'),
  GEOSERVER_ADMIN_USER: z.string().default('admin'),
  GEOSERVER_ADMIN_PASSWORD: z.string().default('geoserver'),
  GEOSERVER_WORKSPACE: z.string().default('geonova'),
  GEOSERVER_DATASTORE: z.string().default('geonova_postgis'),

  // ---- internal service-to-service auth (geo-worker → API) ----
  INTERNAL_API_KEY: z.string().default('changeme-internal-key'),

  // ---- dataset governance ----
  DATASET_MAX_FILE_BYTES: z.coerce.number().default(524288000), // 500 MB
  DATASET_DOWNLOAD_QUOTA: z.coerce.number().default(50),
  DATASET_QUOTA_PERIOD_DAYS: z.coerce.number().default(30),

  // ---- payments ----
  RAZORPAY_KEY_ID: z.string().default('rzp_test_changeme'),
  RAZORPAY_KEY_SECRET: z.string().default('changeme'),
  RAZORPAY_WEBHOOK_SECRET: z.string().default('changeme'),
  STRIPE_SECRET_KEY: z.string().default('sk_test_changeme'),
  STRIPE_WEBHOOK_SECRET: z.string().default('whsec_changeme'),
  GST_RATE: z.coerce.number().default(18), // percent
  SELLER_STATE: z.string().default('KA'), // place-of-supply origin (Karnataka)
  INVOICE_FY: z.string().default('2026-27'),
  REFUND_TWO_PERSON_THRESHOLD: z.coerce.number().default(5000000), // ₹50,000 in paise

  ARGON2_MEMORY_KIB: z.coerce.number().default(65536),
  ARGON2_TIME_COST: z.coerce.number().default(3),
  ARGON2_PARALLELISM: z.coerce.number().default(4),

  CORS_ORIGINS: z.string().default('http://localhost:3000'),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  if (parsed.data.NODE_ENV==='production') {
    for(const key of ['INTERNAL_API_KEY','RAZORPAY_WEBHOOK_SECRET','STRIPE_WEBHOOK_SECRET','S3_SECRET_KEY','BUNNY_TOKEN_AUTH_KEY'] as const){
      const v=parsed.data[key]; if(v.length<16||v.includes('changeme'))throw new Error('Set a private value for '+key);
    }
  }
  return parsed.data;
}
