# WHAT: one image with all of Paisa-X (API, simulator, workers and drills) for the AWS run.
# WHY: the server only needs Docker; everything else is inside.
# CAREFUL: it includes the Docker command, because the drills stop and restart Kafka.
FROM ghcr.io/astral-sh/uv:0.12.17 AS uv
FROM docker:29-cli AS docker

FROM python:3.12-slim
COPY --from=uv /uv /usr/local/bin/uv
COPY --from=docker /usr/local/bin/docker /usr/local/bin/docker
COPY --from=docker /usr/local/libexec/docker/cli-plugins/docker-compose /usr/local/libexec/docker/cli-plugins/docker-compose
WORKDIR /app
COPY pyproject.toml uv.lock ./
# Packages first, so a code change does not download them again.
RUN uv sync --locked --no-dev --no-install-project --no-cache
COPY . .
RUN uv sync --locked --no-dev --no-cache
ENV PATH="/app/.venv/bin:$PATH" PYTHONUNBUFFERED=1
CMD ["paisa", "status"]
