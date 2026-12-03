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
        self.assertEqual(res.json(), {'christmas_theme_enabled': False})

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
        self.assertEqual(res.json(), {'grok_notifications_enabled': False, 'christmas_theme_enabled': True})
        obj = PlatformSettings.get()
        self.assertTrue(obj.christmas_theme_enabled)
        self.assertFalse(obj.grok_notifications_enabled)

    def test_get_returns_both_toggles(self):
        self.client.force_authenticate(self.admin)
        self.assertEqual(
            self.client.get('/api/admin/platform-settings/').json(),
            {'grok_notifications_enabled': True, 'christmas_theme_enabled': False},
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
