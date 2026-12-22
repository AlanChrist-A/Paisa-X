#!/bin/sh
# WHAT: the cloud run itself, inside the Paisa-X container: chaos drills, then live traffic, then the money audit.
# USED BY: infra/aws/user_data.sh. Exits 1 if any step failed, but always tries every step.
failed=0
step() { # step <name> <command...>
  name=$1; shift
  echo "=== $name"
  "$@" || { echo "FAILED: $name"; failed=1; }
}

step "chaos drills" paisa chaos
step "empty Kafka" python -c "from paisa.adapters import kafka; kafka.reset_topics()" # Leftover drill events would mix into the history.
step "start the stack" paisa up
step "load test" python load/run.py

settled=1
for _ in $(seq 60); do # Up to 10 minutes for the Recovery Worker to finish every payment.
  paisa audit > docs/results/cloud-audit.json
  if grep -q '"unresolved": 0' docs/results/cloud-audit.json && grep -q '"pending_reversals": 0' docs/results/cloud-audit.json; then settled=0; break; fi
  sleep 10
done
step "every payment finished" test "$settled" = 0
step "money audit" paisa audit
step "Kafka has every event" paisa event-check
timeout 90 paisa sink # Runs forever by design, so stop it once Kafka is copied to Parquet. `lake` proves nothing is missing.
step "data lake checks" paisa lake
paisa status
exit $failed
