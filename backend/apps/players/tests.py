from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase


class PlayerProfileApiTests(APITestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(username='rider', password='long-safe-password-123')
        self.url = '/api/v1/player/profile/'

    def test_profile_requires_authentication(self):
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, 403)

    def test_get_creates_profile_for_authenticated_user(self):
        self.client.force_authenticate(self.user)
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['username'], 'rider')
        self.assertEqual(response.data['camera_mode'], 'follow')

    def test_patch_validates_and_persists_preferences(self):
        self.client.force_authenticate(self.user)
        response = self.client.patch(self.url, {'display_name': 'Lake Rider', 'camera_mode': 'first'}, format='json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['display_name'], 'Lake Rider')
        self.assertEqual(response.data['camera_mode'], 'first')

    def test_patch_rejects_unknown_camera_mode(self):
        self.client.force_authenticate(self.user)
        response = self.client.patch(self.url, {'camera_mode': 'drone'}, format='json')
        self.assertEqual(response.status_code, 400)
