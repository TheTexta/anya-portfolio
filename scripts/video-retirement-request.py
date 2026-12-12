"""Approved-host template only. No redirects, response logging, or automatic retry."""
import http.client
import json
import os
from pathlib import Path
import re
import ssl
import sys

HOST = "anya-portfolio-liard.vercel.app"
PATH = "/api/internal/video-retirements"
MAX_RESPONSE_BYTES = 2048
FAILURE = "Video retirement request failed; response and error details redacted."


def request_retirement(secret):
    if not re.fullmatch(r"[a-f0-9]{64}", secret):
        raise ValueError("Invalid credential")
    connection = http.client.HTTPSConnection(HOST, timeout=35, context=ssl.create_default_context())
    try:
        connection.request("POST", PATH, body=b"", headers={
            "Authorization": f"Bearer {secret}", "Accept": "application/json",
        })
        response = connection.getresponse()
        # http.client never follows a redirect. Reject before reading its body.
        if response.status != 200:
            raise ValueError("Unexpected status")
        if response.getheader("Content-Type", "").split(";")[0].strip().lower() != "application/json":
            raise ValueError("Unexpected response type")
        body = response.read(MAX_RESPONSE_BYTES + 1)
        if len(body) > MAX_RESPONSE_BYTES:
            raise ValueError("Unexpected response size")
        result = json.loads(body)
        if not isinstance(result, dict) or set(result) != {"attempted", "retired", "failed", "mediaCleanupPending"}:
            raise ValueError("Unexpected response shape")
        if any(type(result[key]) is not int or not 0 <= result[key] <= 6 for key in ("attempted", "retired", "failed")):
            raise ValueError("Unexpected counts")
        if type(result["mediaCleanupPending"]) is not bool or result["failed"] != 0 or result["retired"] != result["attempted"]:
            raise ValueError("Unsuccessful batch")
        return result
    finally:
        connection.close()


def main():
    try:
        secret = (Path(os.environ["CREDENTIALS_DIRECTORY"]) / "token").read_text(encoding="ascii").strip()
        result = request_retirement(secret)
    except Exception:
        print(FAILURE, file=sys.stderr)
        return 1
    # Re-serialize the validated aggregate, never print an arbitrary response.
    print(json.dumps(result, separators=(",", ":")))
    return 0


if __name__ == "__main__":
    sys.exit(main())
