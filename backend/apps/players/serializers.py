from rest_framework import serializers
from .models import PlayerProfile


class PlayerProfileSerializer(serializers.ModelSerializer):
    username = serializers.CharField(source='user.get_username', read_only=True)

    class Meta:
        model = PlayerProfile
        fields = ['username', 'display_name', 'selected_vehicle', 'camera_mode', 'audio_enabled', 'updated_at']
        read_only_fields = ['username', 'updated_at']

    def validate_camera_mode(self, value):
        if value not in {'follow', 'first', 'free'}:
            raise serializers.ValidationError('Choose follow, first, or free.')
        return value
