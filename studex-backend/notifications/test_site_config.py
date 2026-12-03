# notifications/test_site_config.py
"""
Christmas season switch: PlatformSettings.christmas_theme_enabled, read by
every storefront page through the public GET /api/site-config/ and flipped
by admins through PATCH /api/admin/platform-settings/.
"""
from django.core.cache import cache
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import User
from notifications.models import PlatformSettings


class SiteConfigTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.admin = User.objects.create_user(
            username='xmas_admin', email='xmas_admin@pau.edu.ng', password='pass123', is_staff=True,
        )
        self.student = User.objects.create_user(
            username='xmas_student', email='xmas_student@pau.edu.ng', password='pass123',
        )

    def test_public_endpoint_defaults_to_off_and_needs_no_login(self):
        res = self.client.get('/api/site-config/')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json(), {'christmas_theme_enabled': False, 'easter_theme_enabled': False})

    def test_versioned_path_also_works(self):
        self.assertEqual(self.client.get('/api/v1/site-config/').status_code, 200)

    def test_admin_toggle_shows_up_immediately_despite_cache(self):
        self.client.get('/api/site-config/')  # warm the cache with "off"
        self.client.force_authenticate(self.admin)
        res = self.client.patch('/api/admin/platform-settings/', {'christmas_theme_enabled': True}, format='json')
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.json()['christmas_theme_enabled'])
        self.client.force_authenticate(None)
        self.assertTrue(self.client.get('/api/site-config/').json()['christmas_theme_enabled'])

        self.client.force_authenticate(self.admin)
        self.client.patch('/api/admin/platform-settings/', {'christmas_theme_enabled': False}, format='json')
        self.client.force_authenticate(None)
        self.assertFalse(self.client.get('/api/site-config/').json()['christmas_theme_enabled'])

    def test_toggles_do_not_overwrite_each_other(self):
        """The AI-broadcast switch (admin/messages) sends only its own key."""
        self.client.force_authenticate(self.admin)
        self.client.patch('/api/admin/platform-settings/', {'christmas_theme_enabled': True}, format='json')
        res = self.client.patch('/api/admin/platform-settings/', {'grok_notifications_enabled': False}, format='json')
        self.assertEqual(
            res.json(),
            {'grok_notifications_enabled': False, 'christmas_theme_enabled': True, 'easter_theme_enabled': False},
        )
        obj = PlatformSettings.get()
        self.assertTrue(obj.christmas_theme_enabled)
        self.assertFalse(obj.grok_notifications_enabled)

    def test_get_returns_both_toggles(self):
        self.client.force_authenticate(self.admin)
        self.assertEqual(
            self.client.get('/api/admin/platform-settings/').json(),
            {'grok_notifications_enabled': True, 'christmas_theme_enabled': False, 'easter_theme_enabled': False},
        )

    def test_rejects_non_boolean_and_empty_body(self):
        self.client.force_authenticate(self.admin)
        self.assertEqual(
            self.client.patch('/api/admin/platform-settings/', {'christmas_theme_enabled': 'yes'}, format='json').status_code, 400,
        )
        self.assertEqual(self.client.patch('/api/admin/platform-settings/', {}, format='json').status_code, 400)
        self.assertFalse(PlatformSettings.get().christmas_theme_enabled)

    def test_non_admin_cannot_toggle(self):
        self.client.force_authenticate(self.student)
        res = self.client.patch('/api/admin/platform-settings/', {'christmas_theme_enabled': True}, format='json')
        self.assertIn(res.status_code, (401, 403))
        self.assertFalse(PlatformSettings.get().christmas_theme_enabled)


class EasterSeasonTests(TestCase):
    """Easter theme, and the one-season-at-a-time rule."""

    URL = '/api/admin/platform-settings/'

    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.admin = User.objects.create_user(
            username='easter_admin', email='easter_admin@pau.edu.ng', password='pass123', is_staff=True,
        )
        self.client.force_authenticate(self.admin)

    def _public(self):
        self.client.force_authenticate(None)
        data = self.client.get('/api/site-config/').json()
        self.client.force_authenticate(self.admin)
        return data

    def test_easter_toggle_reaches_public_config(self):
        self._public()  # warm cache
        res = self.client.patch(self.URL, {'easter_theme_enabled': True}, format='json')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(self._public(), {'christmas_theme_enabled': False, 'easter_theme_enabled': True})

    def test_turning_easter_on_turns_christmas_off(self):
        self.client.patch(self.URL, {'christmas_theme_enabled': True}, format='json')
        res = self.client.patch(self.URL, {'easter_theme_enabled': True}, format='json')
        self.assertFalse(res.json()['christmas_theme_enabled'])
        self.assertTrue(res.json()['easter_theme_enabled'])
        obj = PlatformSettings.get()
        self.assertFalse(obj.christmas_theme_enabled)
        self.assertTrue(obj.easter_theme_enabled)

    def test_turning_christmas_on_turns_easter_off(self):
        self.client.patch(self.URL, {'easter_theme_enabled': True}, format='json')
        res = self.client.patch(self.URL, {'christmas_theme_enabled': True}, format='json')
        self.assertTrue(res.json()['christmas_theme_enabled'])
        self.assertFalse(res.json()['easter_theme_enabled'])

    def test_both_on_in_one_request_is_rejected(self):
        res = self.client.patch(
            self.URL, {'christmas_theme_enabled': True, 'easter_theme_enabled': True}, format='json',
        )
        self.assertEqual(res.status_code, 400)
        obj = PlatformSettings.get()
        self.assertFalse(obj.christmas_theme_enabled)
        self.assertFalse(obj.easter_theme_enabled)

    def test_turning_a_season_off_leaves_the_other_alone(self):
        self.client.patch(self.URL, {'easter_theme_enabled': True}, format='json')
        self.client.patch(self.URL, {'christmas_theme_enabled': False}, format='json')
        self.assertTrue(PlatformSettings.get().easter_theme_enabled)

    def test_season_toggle_does_not_touch_ai_broadcasts(self):
        self.client.patch(self.URL, {'grok_notifications_enabled': False}, format='json')
        self.client.patch(self.URL, {'easter_theme_enabled': True}, format='json')
        self.assertFalse(PlatformSettings.get().grok_notifications_enabled)
