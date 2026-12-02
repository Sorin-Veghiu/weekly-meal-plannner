# 1) build the PWA
FROM node:22.11-alpine AS web
WORKDIR /src
COPY shared ./shared
COPY frontend/package.json frontend/package-lock.json ./frontend/
RUN cd frontend && npm ci
COPY frontend ./frontend
RUN cd frontend && npm run build

# 2) API + static files in one small image
FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 \
    WMP_DATABASE_URL=sqlite:////data/weekly-meal-planner.db \
    WMP_SEED_DIR=/app/shared/seed WMP_STATIC_DIR=/app/static
WORKDIR /app/backend
RUN pip install --no-cache-dir uv==0.5.11
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --frozen --no-dev
COPY backend/app ./app
COPY shared /app/shared
COPY --from=web /src/frontend/dist /app/static
RUN useradd -r -u 10001 app && mkdir -p /data && chown app /data
USER app
VOLUME /data
EXPOSE 8000
CMD [".venv/bin/uvicorn", "app.main:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000"]
