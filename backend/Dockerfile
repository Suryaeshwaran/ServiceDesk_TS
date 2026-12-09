FROM python:3.13-slim

# Package index. Default is pypi.org; set PYPI_INDEX_URL in .env to use a mirror
# when pypi.org downloads are slow. Hashes from uv.lock are still checked.
ARG PYPI_INDEX_URL=https://pypi.org/simple

ENV PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    UV_HTTP_TIMEOUT=300 \
    UV_DEFAULT_INDEX=$PYPI_INDEX_URL \
    PIP_INDEX_URL=$PYPI_INDEX_URL \
    PIP_DEFAULT_TIMEOUT=120 \
    PIP_RETRIES=10 \
    PATH="/app/.venv/bin:$PATH"

WORKDIR /app

# tzdata is needed for APP_TIMEZONE
RUN apt-get update \
    && apt-get install -y --no-install-recommends tzdata \
    && rm -rf /var/lib/apt/lists/* \
    && pip install --no-cache-dir uv

# Dependencies first, so they are cached until pyproject.toml or uv.lock change.
# The exact versions and hashes come from uv.lock.
COPY pyproject.toml uv.lock .python-version README.md ./
RUN uv venv .venv \
    && uv export --frozen --no-dev --no-emit-project -o requirements.txt \
    && uv pip install --require-hashes --no-cache -r requirements.txt

COPY . .

# Run as a normal user; uploaded files live on the /data/attachments volume
RUN useradd --system --uid 1000 --home-dir /app app \
    && mkdir -p /data/attachments \
    && chown -R app:app /data
USER app

EXPOSE 8000

# Apply the migrations, then start the API (behind Nginx, which sets the client IP)
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn main:app --host 0.0.0.0 --port 8000 --proxy-headers --forwarded-allow-ips='*'"]
