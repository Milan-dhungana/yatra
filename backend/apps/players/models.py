from django.conf import settings
from django.db import models


class PlayerProfile(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='player_profile')
    display_name = models.CharField(max_length=48, blank=True)
    selected_vehicle = models.CharField(max_length=64, default='classic-150')
    camera_mode = models.CharField(max_length=16, default='follow')
    audio_enabled = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return self.display_name or self.user.get_username()
