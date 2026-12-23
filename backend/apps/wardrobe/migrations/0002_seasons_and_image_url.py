from django.db import migrations, models


def add_seasons(apps, schema_editor):
    """The tagging worker assigns seasons by name, so the rows have to exist."""
    Season = apps.get_model("wardrobe", "Season")
    for name in ("spring", "summer", "fall", "winter"):
        Season.objects.get_or_create(name=name)


class Migration(migrations.Migration):
    dependencies = [("wardrobe", "0001_initial")]

    operations = [
        migrations.AlterField(
            model_name="wardrobeitem",
            name="image_url",
            field=models.URLField(blank=True, max_length=1000),
        ),
        migrations.RunPython(add_seasons, migrations.RunPython.noop),
    ]
