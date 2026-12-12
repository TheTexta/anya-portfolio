import contextlib
import importlib.util
import io
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("retirement_request", Path(__file__).parent.parent / "scripts/video-retirement-request.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
SECRET = "1a" * 32
GOOD = {"attempted": 6, "retired": 6, "failed": 0, "mediaCleanupPending": True}


class Response:
    status = 200
    body = json.dumps(GOOD).encode()
    content_type = "application/json"
    reads = 0

    def getheader(self, key, default):
        return self.content_type

    def read(self, limit):
        self.reads += 1
        return self.body[:limit]


class RequestTests(unittest.TestCase):
    def invoke(self, response=None, error=None):
        response = response or Response()
        preferred = Path(tempfile.gettempdir()) / "opencode"
        with tempfile.TemporaryDirectory(prefix="anya-retirement-", dir=preferred if preferred.is_dir() else None) as directory:
            Path(directory, "token").write_text(SECRET)
            with patch.dict(os.environ, {"CREDENTIALS_DIRECTORY": directory}), \
                    patch.object(module.http.client, "HTTPSConnection") as connection:
                connection.return_value.getresponse.return_value = response
                if error:
                    connection.return_value.getresponse.side_effect = error
                output, diagnostics = io.StringIO(), io.StringIO()
                with contextlib.redirect_stdout(output), contextlib.redirect_stderr(diagnostics):
                    status = module.main()
                connection.return_value.request.assert_called_once_with("POST", module.PATH, body=b"", headers={
                    "Authorization": f"Bearer {SECRET}", "Accept": "application/json",
                })
                connection.return_value.close.assert_called_once()
                return status, output.getvalue(), diagnostics.getvalue()

    def test_only_200_and_expected_aggregate_succeeds(self):
        status, output, diagnostics = self.invoke()
        self.assertEqual(status, 0)
        self.assertEqual(json.loads(output), GOOD)
        self.assertEqual(diagnostics, "")

    def test_redirects_and_errors_are_not_followed_read_or_printed(self):
        for code in [301, 302, 303, 307, 308, 401, 503]:
            response = Response()
            response.status, response.body = code, b"private signed URL and token"
            status, output, diagnostics = self.invoke(response)
            self.assertEqual(status, 1)
            self.assertEqual(response.reads, 0)
            self.assertEqual(output, "")
            self.assertEqual(diagnostics, module.FAILURE + "\n")
        self.assertEqual(self.invoke(error=OSError("private token and hostname")), (1, "", module.FAILURE + "\n"))

    def test_malformed_oversized_or_unexpected_json_is_redacted(self):
        for body in [
            b"not json: private token", b"x" * 2049, b"[]",
            json.dumps({**GOOD, "private": "signed URL"}).encode(),
            json.dumps({**GOOD, "attempted": True}).encode(),
            json.dumps({**GOOD, "retired": 5}).encode(),
            json.dumps({**GOOD, "attempted": 7, "retired": 7}).encode(),
            json.dumps({**GOOD, "mediaCleanupPending": "private value"}).encode(),
            json.dumps({**GOOD, "retired": 5, "failed": 1}).encode(),
        ]:
            response = Response()
            response.body = body
            self.assertEqual(self.invoke(response), (1, "", module.FAILURE + "\n"))
        response = Response()
        response.content_type = "text/html"
        self.assertEqual(self.invoke(response), (1, "", module.FAILURE + "\n"))


if __name__ == "__main__":
    unittest.main()
