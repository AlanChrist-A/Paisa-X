#!/bin/sh
# WHAT: the cloud run itself, inside the Paisa-X container: chaos drills, then live traffic, then the money audit.
# USED BY: infra/aws/user_data.sh. Exits 1 if any step failed, but always tries every step.
failed=0 # 0 = no step has failed.
step() { # step <name> <command...>
  name=$1; shift # Take the name away. The rest is the command.
  echo "=== $name" # Show what runs now.
  "$@" || { echo "FAILED: $name"; failed=1; } # Run it. || = only if it failed.
}

step "chaos drills" paisa chaos # Every failure drill.
step "empty Kafka" python -c "from paisa.adapters import kafka; kafka.reset_topics()" # Leftover drill events would mix into the history.
step "start the stack" paisa up # All programs.
step "load test" python load/run.py # Rising traffic.

settled=1 # 1 = not finished yet.
for _ in $(seq 60); do # Up to 10 minutes for the Recovery Worker to finish every payment.
  paisa audit > docs/results/cloud-audit.json # Check the money.
  # Nothing open any more?
  if grep -q '"unresolved": 0' docs/results/cloud-audit.json && grep -q '"pending_reversals": 0' docs/results/cloud-audit.json; then settled=0; break; fi
  sleep 10 # Look again in ten seconds.
done
step "every payment finished" test "$settled" = 0 # Did we get there in time?
step "money audit" paisa audit # Every paisa.
step "Kafka has every event" paisa event-check # Compare database and Kafka.
timeout 90 paisa sink # Runs forever by design, so stop it once Kafka is copied to Parquet. `lake` proves nothing is missing.
step "data lake checks" paisa lake # Check the saved history.
paisa status # What is still running.
exit $failed # 0 = everything passed.
