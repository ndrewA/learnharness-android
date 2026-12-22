"""Exercise the actual Android server archive under host Node, with a temporary profile."""
from pathlib import Path
import http.client
import json
import os
import secrets
import socket
import subprocess
import tempfile
import time
import zipfile


def probe(port, route, token=None):
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=15)
    try:
        headers = {"Cookie": "lh_android=" + token} if token else {}
        connection.request("GET", route, headers=headers)
        response = connection.getresponse()
        data = response.read()
        return response.status, data
    finally:
        connection.close()


def main():
    archive = Path(__file__).parent / "app/src/main/assets/server.zip"
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        server = root / "server"
        home = root / "profile"
        home.mkdir()
        with zipfile.ZipFile(archive) as package:
            package.extractall(server)
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        token = secrets.token_hex(32)
        env = dict(PATH=os.environ["PATH"], HOME=str(home), LH_AUTH_FILE=str(home / "auth.json"),
                   LH_DATA_DIR=str(home / "data"), PORT=str(port), HOSTNAME="127.0.0.1",
                   NEXT_TELEMETRY_DISABLED="1", LH_ANDROID_TOKEN=token, LH_ANDROID_VAULT="1")
        proc = subprocess.Popen(["node", "entry.cjs"], cwd=server, env=env, stdin=subprocess.PIPE)
        try:
            proc.stdin.write(secrets.token_bytes(32))
            proc.stdin.close()
            deadline = time.monotonic() + 60
            while time.monotonic() < deadline:
                if proc.poll() is not None:
                    raise RuntimeError("Android server stopped at startup")
                try:
                    status, _ = probe(port, "/api/settings")
                except ConnectionRefusedError:
                    time.sleep(0.25)
                    continue
                if status != 403:
                    raise RuntimeError(f"Unexpected unauthenticated status {status}")
                break
            else:
                raise TimeoutError("Android server did not start")
            for route in ["/api/settings", "/"]:
                status, body = probe(port, route, token)
                if status != 200 or not body:
                    raise RuntimeError(f"{route} failed: HTTP {status}")
                if route == "/api/settings":
                    json.loads(body)
                print(f"Android payload served {route}: {status}")
            subprocess.run(["node", str(Path(__file__).with_name("smoke-mobile.mjs"))],
                           env={**os.environ, "LH_TEST_PORT": str(port), "LH_TEST_COOKIE": token},
                           check=True, timeout=110)
        finally:
            proc.terminate()
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()


if __name__ == "__main__":
    main()
