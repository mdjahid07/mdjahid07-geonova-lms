import base64, json, os
from urllib.request import urlopen, Request
from urllib.parse import urlencode
from django.core.mail.backends.base import BaseEmailBackend


class Gmail(BaseEmailBackend):
    def send_messages(self, email_messages):
        if not email_messages:
            return 0
        payload = urlencode(
            dict(
                client_id=os.environ["GMAIL_CLIENT_ID"],
                client_secret=os.environ["GMAIL_CLIENT_SECRET"],
                refresh_token=os.environ["GMAIL_REFRESH_TOKEN"],
                grant_type="refresh_token",
            )
        ).encode()
        with urlopen(
            "https://oauth2.googleapis.com/token", data=payload, timeout=10
        ) as response:
            token = json.load(response)["access_token"]
        for msg in email_messages:
            raw = base64.urlsafe_b64encode(msg.message().as_bytes()).decode()
            req = Request(
                "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
                data=json.dumps({"raw": raw}).encode(),
                headers={
                    "Authorization": "Bearer " + token,
                    "Content-Type": "application/json",
                },
            )
            with urlopen(req, timeout=12) as response:
                if not json.load(response).get("id"):
                    raise RuntimeError("Gmail delivery not accepted")
        return len(email_messages)
