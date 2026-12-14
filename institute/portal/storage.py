from django.core.files.base import ContentFile
from django.core.files.storage import Storage
from .models import PrivateDocument


class DatabaseStorage(Storage):
    def _open(self, name, mode="rb"):
        return ContentFile(
            bytes(PrivateDocument.objects.get(pk=name).payload), name=name
        )

    def _save(self, name, content):
        PrivateDocument.objects.create(name=name, payload=content.read())
        return name

    def exists(self, name):
        return PrivateDocument.objects.filter(pk=name).exists()

    def delete(self, name):
        PrivateDocument.objects.filter(pk=name).delete()

    def size(self, name):
        return self._open(name).size

    def url(self, name):
        raise ValueError("Private files require an authenticated download")
