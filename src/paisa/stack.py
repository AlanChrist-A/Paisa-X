"""
WHAT: one command to start or stop the whole local stack.
      uv run paisa up       Postgres, Docker (Kafka, Redis, Prometheus, Grafana), simulator, API and workers
      uv run paisa status   what is running
      uv run paisa down     stops everything and frees RAM
WHY: a stranger should be able to run Paisa-X from the README without knowing every part.
USES: the Postgres adapter, Docker Compose and the Kafka adapter.
LOGS: each process writes JSON lines to .local/logs/<name>.log.
SAFE TO CHANGE: add a process with one entry in apps().
PORTS: the API uses 8000 and the Control Room 8088. If another program has one, the next free port + 100 is used.
"""

import json  # Saves process IDs.
import os  # Environment variables and Windows paths.
import secrets  # Creates the local webhook secret.
import signal  # Stops processes on Linux and macOS.
import socket  # Checks whether a port is answering.
import subprocess  # Starts processes and Docker.
import sys  # Path to this Python.
import time  # Waiting loops.
from pathlib import Path  # File paths.

from paisa.adapters import kafka, postgres  # Local database and Kafka helpers.

LOCAL = postgres.LOCAL  # Private, git-ignored machine data.
LOGS, PIDS, SECRET = LOCAL / "logs", LOCAL / "pids.json", LOCAL / "webhook_secret"  # Logs, running processes, secret.
WAIT_S = 90  # CHANGE ME: seconds to wait for Docker, Kafka or a port before giving up.
DOCKER_DESKTOP = Path(os.getenv("LOCALAPPDATA", "")) / "Programs" / "DockerDesktop" / "Docker Desktop.exe"  # Windows user install.


def free_port(port):  # This port, or a nearby one if another program already uses it.
    while port_open(port):  # Somebody is there.
        port += 100  # Try the next one.
    return port  # This one is free.


def apps(secret, api=8000, control=8088):  # Process name -> (command, extra settings, port to wait for).
    py = sys.executable  # The project's Python, so every process uses the same packages.
    web = lambda target, port: [py, "-m", "uvicorn", *target, "--host", "127.0.0.1", "--port", str(port), "--no-access-log"]  # noqa: E731  The API logs requests itself.
    return {  # All six programs.
        # The outside world: gateways and customers.
        "simulator": (web(["simulator.app:app"], 9000), {"SIM_WEBHOOK_URL": f"http://127.0.0.1:{api}/v1/webhooks/{{gateway}}", "SIM_WEBHOOK_SECRET": secret}, 9000),
        # The payment API.
        "api": (web(["--factory", "paisa.api.app:create_app"], api), {"PAISA_WEBHOOK_SECRET": secret, "PAISA_REDIS_URL": "redis://127.0.0.1:6379/0"}, api),
        "recovery": ([py, "-m", "paisa.cli", "worker"], {}, 8001),  # Serves /metrics on 8001.
        "relay": ([py, "-m", "paisa.cli", "relay"], {}, 8002),  # Serves /metrics on 8002.
        "features": ([py, "-m", "paisa.cli", "features"], {}, 8003),  # Serves /metrics on 8003.
        "control": (web(["--factory", "paisa.api.control:create_app"], control), {"PAISA_API_URL": f"http://127.0.0.1:{api}"}, control),  # The Control Room.
    }


def wait_for(check, what):  # Repeats a check until it passes, or fails loudly.
    for _ in range(WAIT_S):  # Once a second.
        if check():  # It is ready.
            return  # Done.
        time.sleep(1)  # Wait a second.
    raise SystemExit(f"Timed out waiting for {what}. See .local/logs.")  # Too long: stop and say why.


def port_open(port):  # Is something listening on this local port?
    with socket.socket() as s:  # A line to a program.
        s.settimeout(0.5)  # Wait half a second at most.
        return s.connect_ex(("127.0.0.1", port)) == 0  # 0 = somebody answered.


def docker_ready():  # Does the Docker engine answer?
    # 0 = the command worked.
    return subprocess.run(["docker", "info"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0


def kafka_ready():  # Can we create or see the topics?
    try:  # This fails while Kafka is starting.
        kafka.ensure_topics()  # Topics are the named lists in Kafka.
        return True  # It answers.
    except Exception:  # Not up yet.
        return False  # Ask again later.


def running():  # Saved processes that are still alive.
    saved = json.loads(PIDS.read_text()) if PIDS.exists() else {}  # What we started last time.
    return {name: pid for name, pid in saved.items() if alive(pid)}  # Keep only the ones that still run.


def alive(pid):  # Is this process still running?
    if os.name == "nt":  # Windows has no signal 0, so ask tasklist.
        # Ask Windows for this process.
        out = subprocess.run(["tasklist", "/FI", f"PID eq {pid}", "/NH"], capture_output=True, text=True).stdout
        return str(pid) in out  # Is it in the answer?
    try:  # Linux and macOS.
        os.kill(pid, 0)  # Signal 0 only checks.
        return True  # It exists.
    except OSError:  # No such process.
        return False  # It is gone.


def kill(pid):  # Stops a process and its children.
    if os.name == "nt":  # Windows.
        # /T = its children too, /F = by force.
        subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    else:  # Linux and macOS.
        os.kill(pid, signal.SIGTERM)  # Ask it to stop.


def stop_apps():  # Stops simulator, API and workers, but leaves Postgres and Docker running.
    for name, pid in running().items():  # Every program that runs.
        kill(pid)  # Stop it.
        print(f"stopped {name}")  # Say so.
    PIDS.unlink(missing_ok=True)  # Forget the list.


def up():  # `paisa up`
    if running():  # Do not start twice.
        raise SystemExit("Already running. Use `uv run paisa status`, or `uv run paisa down` first.")  # Explain what to do.
    LOGS.mkdir(parents=True, exist_ok=True)  # Make the folder for the logs.
    if not docker_ready():  # Start Docker Desktop on Windows if it is installed.
        if DOCKER_DESKTOP.exists():  # Is it installed here?
            subprocess.Popen([DOCKER_DESKTOP])  # Start it.
        print("waiting for Docker...")  # This can take a minute.
        wait_for(docker_ready, "Docker (start Docker Desktop)")  # Until it answers.
    subprocess.run(["docker", "compose", "up", "-d"], cwd=postgres.ROOT, check=True)  # Kafka, Redis, Prometheus, Grafana.
    postgres.start()  # Portable Postgres (no-op if running).
    postgres.migrate()  # Tables up to date.
    print("waiting for Kafka...")  # Kafka is the slowest one.
    wait_for(kafka_ready, "Kafka")  # Until it answers.
    if not SECRET.exists():  # One local secret shared by simulator and API.
        SECRET.write_text(secrets.token_hex(24))  # 48 random letters and digits.
    api, control = free_port(8000), free_port(8088)  # Another project may be using the usual ports.
    pids, flags = {}, subprocess.CREATE_NEW_PROCESS_GROUP if os.name == "nt" else 0  # Own group, so Ctrl+C here does not stop them.
    for name, (command, extra, port) in apps(SECRET.read_text().strip(), api, control).items():  # Every program with its command, settings and port.
        log = open(LOGS / f"{name}.log", "a")  # Append, so earlier runs stay readable.
        # Start it in the background and write its output into the log.
        pids[name] = subprocess.Popen(command, cwd=postgres.ROOT, env={**os.environ, **extra}, stdout=log, stderr=subprocess.STDOUT, creationflags=flags).pid
        PIDS.write_text(json.dumps(pids))  # Save as we go, so `down` can clean up a half start.
        if port:  # Does it answer on a port?
            wait_for(lambda: port_open(port), f"{name} on port {port}")  # Wait for it.
        print(f"started {name}")  # Say so.
    if api != 8000:  # Prometheus and the load test look for the API on 8000 only.
        print(f"NOTE: another program uses port 8000, so the API is on {api}. Grafana and load/run.py will not see it.")
    # The addresses to open.
    print(f"\nPaisa-X is up.\n  Control Room http://127.0.0.1:{control}\n  API        http://127.0.0.1:{api}/docs\n  Grafana    http://127.0.0.1:3000\n  Prometheus http://127.0.0.1:9090\n  Logs       .local/logs\n"
          "Create a merchant key with: uv run paisa create-merchant")


def status():  # `paisa status`
    alive_now = running()  # What runs now.
    for name in apps(""):  # Every program we know.
        # One line for each.
        print(f"{name:10} {'running (pid ' + str(alive_now[name]) + ')' if name in alive_now else 'stopped'}")
    print(f"{'postgres':10} {'running' if postgres.running() else 'stopped'}")  # The database.
    # And the containers.
    print(subprocess.run(["docker", "compose", "ps", "--format", "{{.Name}}\t{{.Status}}"], cwd=postgres.ROOT, capture_output=True, text=True).stdout)


def down():  # `paisa down`
    stop_apps()  # The six programs.
    if docker_ready():  # If Docker runs:
        subprocess.run(["docker", "compose", "stop"], cwd=postgres.ROOT, check=True)  # Keeps data, frees RAM.
    postgres.stop()  # The database.
    print("Paisa-X is down.")  # Say so.
