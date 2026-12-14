from django.contrib.auth.forms import AuthenticationForm


class SignIn(AuthenticationForm):
    def __init__(self, *args, **kw):
        super().__init__(*args, **kw)
        self.fields["username"].label = "Email or staff username"

    def clean_username(self):
        u = self.cleaned_data["username"]
        return u.lower() if "@" in u else u
