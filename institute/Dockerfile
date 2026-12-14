FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /srv/site
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && useradd -u 10001 --create-home web
COPY . .
RUN python manage.py collectstatic --noinput && mkdir -p private && chown web private
USER web
CMD ["gunicorn","config.wsgi:application","--bind=0.0.0.0:8000","--workers=3","--threads=3","--timeout=60"]
