#!/bin/bash
# WHAT: runs once when the server boots: starts Paisa-X, saves the results to S3, then deletes the server.
# NOTE: Terraform fills in the dollar-brace values. Plain $NAME values belong to this script.
shutdown -h +${max_minutes} # CAREFUL: first line on purpose. Even a stuck run ends, and shutdown means terminate.
exec > /var/log/paisa.log 2>&1 # All output goes into this file.
set -euxo pipefail # Stop at the first error, and show each command.
IMAGE=${image} # The Paisa-X image.
S3=s3://${bucket}/$(date -u +%Y%m%d-%H%M%S) # A new folder for each run.

finish() { # Always runs, also after an error.
  set +e # From here on, errors are allowed.
  aws s3 cp /var/log/paisa.log "$S3/server.log" # The log of this script.
  aws s3 cp --recursive /app/docs/results "$S3/results" # The reports.
  aws s3 cp --recursive /app/.local/logs "$S3/logs" # The logs of all programs.
  shutdown -h now # Stops the billing.
}
trap finish EXIT # Call it when the script ends.

mkdir -p /app/docs/results /app/data /app/.local/logs # Folders for the results.
dnf install -y docker # Install Docker.
systemctl start docker # Start it.
# Log Docker in to our registry.
aws ecr get-login-password --region ${region} | docker login --username AWS --password-stdin "$${IMAGE%%/*}"
docker pull -q "$IMAGE" # Download the image.

# The runner starts other containers, and Docker reads their files from the server, so both need the same paths.
docker create --name copy "$IMAGE" # A container that never runs, only to copy from.
docker cp copy:/app/load /app/load # The load test.
docker cp copy:/app/infra /app/infra # The settings.
docker rm copy # Remove it.

set +x # Keep the password out of the log.
PASSWORD=$(openssl rand -hex 24) # A random password.
# Start the database.
docker run -d --name paisa-postgres -p 127.0.0.1:55432:5432 -e POSTGRES_USER=paisa -e POSTGRES_PASSWORD="$PASSWORD" -e POSTGRES_DB=paisa postgres:16-alpine
# CAREFUL: the Docker socket gives this container full control of the server. Fine here: one disposable server, our own image.
status=0 # 0 = fine so far.
# Run everything. The lines below share folders and settings with the container.
docker run --name paisa-run --init --network host \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v /app/load:/app/load -v /app/infra:/app/infra:ro \
  -v /app/docs/results:/app/docs/results -v /app/data:/app/data -v /app/.local/logs:/app/.local/logs \
  -e "PAISA_PG_URL=postgresql://paisa:$PASSWORD@127.0.0.1:55432/{database}" \
  --log-driver awslogs --log-opt awslogs-region=${region} --log-opt awslogs-group=${log_group} \
  "$IMAGE" sh infra/aws/cloud_run.sh || status=$?
set -x # Show commands again.
echo "{\"exit_code\": $status}" > /app/docs/results/cloud-run.json # Save the exit code.

aws s3 cp --recursive /app/data "$S3/data" # Save the event history.
# Read it back from S3 as a last check.
docker run --rm --network host "$IMAGE" python infra/aws/query_s3.py "$S3/data" ${region} > /app/docs/results/s3-query.txt
