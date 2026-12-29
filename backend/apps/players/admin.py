from django.contrib import admin
from .models import PlayerProfile


@admin.register(PlayerProfile)
class PlayerProfileAdmin(admin.ModelAdmin):
    list_display = ('user', 'display_name', 'selected_vehicle', 'updated_at')
    search_fields = ('user__username', 'display_name')
