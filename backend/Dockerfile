FROM python:3.13-slim

ENV PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    PATH="/app/.venv/bin:$PATH"

WORKDIR /app

# tzdata is needed for APP_TIMEZONE
RUN apt-get update \
    && apt-get install -y --no-install-recommends tzdata \
    && rm -rf /var/lib/apt/lists/* \
    && pip install --no-cache-dir uv

# Dependencies first, so they are cached until pyproject.toml or uv.lock change
COPY pyproject.toml uv.lock .python-version README.md ./
RUN uv sync --frozen --no-dev --no-install-project

COPY . .

# Run as a normal user; uploaded files live on the /data/attachments volume
RUN useradd --system --uid 1000 --home-dir /app app \
    && mkdir -p /data/attachments \
    && chown -R app:app /data
USER app

EXPOSE 8000

# Apply the migrations, then start the API (behind Nginx, which sets the client IP)
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn main:app --host 0.0.0.0 --port 8000 --proxy-headers --forwarded-allow-ips='*'"]
