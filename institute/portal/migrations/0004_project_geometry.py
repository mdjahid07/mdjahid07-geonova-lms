from django.db import migrations


def forward(apps, editor):
    if editor.connection.vendor == "postgresql":
        with editor.connection.cursor() as cur:
            cur.execute(
                "SELECT EXISTS(SELECT 1 FROM pg_extension WHERE extname='postgis')"
            )
            if cur.fetchone()[0]:
                cur.execute("""CREATE VIEW public_project_points AS SELECT id,title,
      ST_SetSRID(ST_MakePoint(longitude::double precision,latitude::double precision),4326) AS geom
      FROM portal_entry WHERE section='Projects' AND published AND date <= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date
      AND longitude IS NOT NULL AND latitude IS NOT NULL""")


def reverse(apps, editor):
    if editor.connection.vendor == "postgresql":
        editor.execute("DROP VIEW IF EXISTS public_project_points")


class Migration(migrations.Migration):
    dependencies = [("portal", "0003_entry_latitude_entry_longitude")]
    operations = [migrations.RunPython(forward, reverse)]
