from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from .models import PlayerProfile
from .serializers import PlayerProfileSerializer


class PlayerProfileView(APIView):
    permission_classes = [IsAuthenticated]

    def get_profile(self, user):
        profile, _ = PlayerProfile.objects.get_or_create(user=user)
        return profile

    def get(self, request):
        return Response(PlayerProfileSerializer(self.get_profile(request.user)).data)

    def patch(self, request):
        profile = self.get_profile(request.user)
        serializer = PlayerProfileSerializer(profile, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)
