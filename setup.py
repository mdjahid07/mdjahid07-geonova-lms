"""Create local deployment secrets once. Does not change an existing installation."""
import secrets
from pathlib import Path
path=Path(__file__).resolve().parent/'.env'
if path.exists():
    raise SystemExit('Existing .env preserved. Use docker compose up -d --build')
settings={'APP_URL':'http://localhost:3000','S3_ENDPOINT':'http://localhost:9000',
          'SEED_ADMIN_EMAIL':'geonovaanalytics@gmail.com','SMTP_FROM':'geonovaanalytics@gmail.com'}
for key in ['POSTGRES_PASSWORD','SEED_ADMIN_PASSWORD','S3_SECRET_KEY','GEOSERVER_ADMIN_PASSWORD',
            'INTERNAL_API_KEY','RAZORPAY_WEBHOOK_SECRET','STRIPE_WEBHOOK_SECRET','BUNNY_TOKEN_AUTH_KEY']:
    settings[key]=secrets.token_hex(24)
with path.open('x') as f:
    path.chmod(0o600)
    for k,v in settings.items():
        f.write(f'{k}={v}\n')
print('Keep .env private. Your initial sign-in is SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD in that file.')
