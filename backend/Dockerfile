FROM python:3.11-slim

WORKDIR /app

# Install Python dependencies
COPY requirements.txt .
RUN pip install --no-cache-dir --default-timeout=120 --retries 5 -r requirements.txt

# Copy project
COPY . .

# Admin assets. The key is only here so settings can load during the build.
RUN SECRET_KEY=build-only DATABASE_URL=sqlite:////tmp/build.sqlite3 python manage.py collectstatic --noinput

EXPOSE 8000

# Production start command (used by Render's docker runtime). Local dev via
# docker compose overrides this with runserver.
# Migrations run first because Render's free plan has no pre-deploy step.
CMD ["sh", "-c", "python manage.py migrate --noinput && exec gunicorn config.wsgi:application -c gunicorn.conf.py"]
