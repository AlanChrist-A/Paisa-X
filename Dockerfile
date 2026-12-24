# WHAT: one image with all of Paisa-X (API, simulator, workers and drills) for the AWS run.
# WHY: the server only needs Docker; everything else is inside.
# CAREFUL: it includes the Docker command, because the drills stop and restart Kafka.
# uv installs Python packages.
FROM ghcr.io/astral-sh/uv:0.12.17 AS uv
# The Docker command.
FROM docker:29-cli AS docker

# The real image starts here: Linux with Python.
FROM python:3.12-slim
# Copy uv from the first image.
COPY --from=uv /uv /usr/local/bin/uv
# Copy the Docker command,
COPY --from=docker /usr/local/bin/docker /usr/local/bin/docker
# and its compose part.
COPY --from=docker /usr/local/libexec/docker/cli-plugins/docker-compose /usr/local/libexec/docker/cli-plugins/docker-compose
# All following commands run in this folder.
WORKDIR /app
# The lists of packages.
COPY pyproject.toml uv.lock ./
# Packages first, so a code change does not download them again.
RUN uv sync --locked --no-dev --no-install-project --no-cache
# Now our own code. .dockerignore says what stays outside.
COPY . .
# Install Paisa-X itself.
RUN uv sync --locked --no-dev --no-cache
# Find the installed programs, and show output at once.
ENV PATH="/app/.venv/bin:$PATH" PYTHONUNBUFFERED=1
# What runs if nothing else is asked for.
CMD ["paisa", "status"]
