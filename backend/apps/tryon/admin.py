from django.contrib import admin

from .models import TryOn


@admin.register(TryOn)
class TryOnAdmin(admin.ModelAdmin):
    list_display = ("id", "user", "status", "error_code", "created_at", "finished_at")
    list_filter = ("status", "error_code")
    readonly_fields = [field.name for field in TryOn._meta.fields]
