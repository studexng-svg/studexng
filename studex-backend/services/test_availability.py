# services/test_availability.py
"""
Test suite for services/availability.py — the single centralized
availability contract (Phase 1 — Food Commerce Engine, Step 3) that every
checkout-time (and cart-time) availability check goes through: moderation
(Listing.is_available), hidden/archived/scheduling (MenuItem), and inventory
(Listing.track_inventory/stock_quantity).
"""
from datetime import time, datetime
from decimal import Decimal
from unittest.mock import patch

from django.test import TestCase

from accounts.models import User
from services.models import Category, Listing, MenuItem, AddonGroup, Addon
from services.availability import (
    check_menu_item_availability, check_addon_availability, check_vendor_open, next_vendor_opening,
)


class PlainListingAvailabilityTests(TestCase):
    """A listing with no MenuItem row only ever hits moderation/inventory — unchanged behavior."""

    def setUp(self):
        self.vendor = User.objects.create_user(username='v1', email='v1@pau.edu.ng', password='pass123')
        self.category = Category.objects.create(title='Retail', slug='retail')

    def test_available_plain_listing_passes(self):
        listing = Listing.objects.create(
            title='Shirt', description='x', price=Decimal('2000'),
            vendor=self.vendor, category=self.category, is_available=True,
        )
        result = check_menu_item_availability(listing)
        self.assertTrue(result.available)

    def test_moderation_gate_blocks_plain_listing(self):
        listing = Listing.objects.create(
            title='Shirt', description='x', price=Decimal('2000'),
            vendor=self.vendor, category=self.category, is_available=False,
        )
        result = check_menu_item_availability(listing)
        self.assertFalse(result.available)
        self.assertEqual(result.reason, 'moderation')

    def test_inventory_gate_blocks_plain_listing_out_of_stock(self):
        listing = Listing.objects.create(
            title='Shirt', description='x', price=Decimal('2000'),
            vendor=self.vendor, category=self.category, is_available=True,
            track_inventory=True, stock_quantity=0,
        )
        result = check_menu_item_availability(listing)
        self.assertFalse(result.available)
        self.assertEqual(result.reason, 'inventory')

    def test_inventory_gate_blocks_insufficient_quantity(self):
        listing = Listing.objects.create(
            title='Shirt', description='x', price=Decimal('2000'),
            vendor=self.vendor, category=self.category, is_available=True,
            track_inventory=True, stock_quantity=2,
        )
        result = check_menu_item_availability(listing, quantity=3)
        self.assertFalse(result.available)
        self.assertEqual(result.reason, 'inventory')

    def test_inventory_gate_allows_exact_stock_match(self):
        listing = Listing.objects.create(
            title='Shirt', description='x', price=Decimal('2000'),
            vendor=self.vendor, category=self.category, is_available=True,
            track_inventory=True, stock_quantity=3,
        )
        result = check_menu_item_availability(listing, quantity=3)
        self.assertTrue(result.available)

    def test_non_tracked_inventory_ignored(self):
        listing = Listing.objects.create(
            title='Shirt', description='x', price=Decimal('2000'),
            vendor=self.vendor, category=self.category, is_available=True,
            track_inventory=False, stock_quantity=0,
        )
        result = check_menu_item_availability(listing, quantity=100)
        self.assertTrue(result.available)


class MenuItemAvailabilityTests(TestCase):
    def setUp(self):
        self.vendor = User.objects.create_user(username='v2', email='v2@pau.edu.ng', password='pass123')
        self.category = Category.objects.create(title='Food', slug='food')
        self.listing = Listing.objects.create(
            title='Jollof Rice', description='x', price=Decimal('1500'),
            vendor=self.vendor, category=self.category, is_available=True,
        )

    def test_menu_item_with_no_special_flags_available(self):
        MenuItem.objects.create(listing=self.listing)
        result = check_menu_item_availability(self.listing)
        self.assertTrue(result.available)

    def test_moderation_gate_still_applies_first(self):
        self.listing.is_available = False
        self.listing.save(update_fields=['is_available'])
        MenuItem.objects.create(listing=self.listing, is_hidden=False)
        result = check_menu_item_availability(self.listing)
        self.assertFalse(result.available)
        self.assertEqual(result.reason, 'moderation')

    def test_hidden_menu_item_blocked(self):
        MenuItem.objects.create(listing=self.listing, is_hidden=True)
        result = check_menu_item_availability(self.listing)
        self.assertFalse(result.available)
        self.assertEqual(result.reason, 'hidden')

    def test_archived_menu_item_blocked(self):
        MenuItem.objects.create(listing=self.listing, is_archived=True)
        result = check_menu_item_availability(self.listing)
        self.assertFalse(result.available)
        self.assertEqual(result.reason, 'archived')

    def test_archived_takes_precedence_over_hidden(self):
        MenuItem.objects.create(listing=self.listing, is_archived=True, is_hidden=True)
        result = check_menu_item_availability(self.listing)
        self.assertEqual(result.reason, 'archived')

    @patch('services.availability.timezone.localtime')
    def test_scheduling_window_blocks_outside_hours(self, mock_localtime):
        mock_localtime.return_value.time.return_value = time(6, 0)
        MenuItem.objects.create(
            listing=self.listing,
            availability_window_start=time(11, 0), availability_window_end=time(21, 0),
        )
        result = check_menu_item_availability(self.listing)
        self.assertFalse(result.available)
        self.assertEqual(result.reason, 'scheduling')

    @patch('services.availability.timezone.localtime')
    def test_scheduling_window_allows_inside_hours(self, mock_localtime):
        mock_localtime.return_value.time.return_value = time(14, 0)
        MenuItem.objects.create(
            listing=self.listing,
            availability_window_start=time(11, 0), availability_window_end=time(21, 0),
        )
        result = check_menu_item_availability(self.listing)
        self.assertTrue(result.available)

    @patch('services.availability.timezone.localtime')
    def test_overnight_window_wraps_past_midnight(self, mock_localtime):
        # 22:00-02:00 window; 23:30 and 01:00 are both inside, 12:00 is outside.
        MenuItem.objects.create(
            listing=self.listing,
            availability_window_start=time(22, 0), availability_window_end=time(2, 0),
        )
        mock_localtime.return_value.time.return_value = time(23, 30)
        self.assertTrue(check_menu_item_availability(self.listing).available)

        mock_localtime.return_value.time.return_value = time(1, 0)
        self.assertTrue(check_menu_item_availability(self.listing).available)

        mock_localtime.return_value.time.return_value = time(12, 0)
        self.assertFalse(check_menu_item_availability(self.listing).available)

    def test_no_window_set_means_always_available(self):
        MenuItem.objects.create(listing=self.listing)
        result = check_menu_item_availability(self.listing)
        self.assertTrue(result.available)

    def test_inventory_still_applies_to_menu_items(self):
        MenuItem.objects.create(listing=self.listing)
        self.listing.track_inventory = True
        self.listing.stock_quantity = 0
        self.listing.save(update_fields=['track_inventory', 'stock_quantity'])
        result = check_menu_item_availability(self.listing)
        self.assertFalse(result.available)
        self.assertEqual(result.reason, 'inventory')


class VendorHoursAvailabilityTests(TestCase):
    """
    check_vendor_open — accounts.models.Profile.opening_time/closing_time/
    available_days, the vendor-level (whole-storefront) counterpart to
    MenuItem's per-item availability_window. Ugo's ask: "Buka 9" should show
    closed outside its own active hours.
    """

    def setUp(self):
        self.vendor = User.objects.create_user(username='hours_vendor', email='hours_vendor@pau.edu.ng', password='pass123')
        self.category = Category.objects.create(title='Food Hours', slug='food-hours')
        self.listing = Listing.objects.create(
            title='Jollof Rice', description='x', price=Decimal('1500'),
            vendor=self.vendor, category=self.category, is_available=True,
        )
        MenuItem.objects.create(listing=self.listing)

    def test_no_hours_configured_is_always_open(self):
        """The overwhelming majority of vendors — opt-in, not a new default gate."""
        result = check_vendor_open(self.vendor)
        self.assertTrue(result.available)

    def test_only_opening_time_set_is_still_always_open(self):
        """Both times are required to engage the gate at all — one alone is ambiguous."""
        self.vendor.profile.opening_time = time(9, 0)
        self.vendor.profile.save(update_fields=['opening_time'])
        self.assertTrue(check_vendor_open(self.vendor).available)

    def test_inside_hours_is_open(self):
        self.vendor.profile.opening_time = time(9, 0)
        self.vendor.profile.closing_time = time(21, 0)
        self.vendor.profile.save(update_fields=['opening_time', 'closing_time'])
        result = check_vendor_open(self.vendor, now=datetime(2024, 1, 1, 14, 0))  # Monday
        self.assertTrue(result.available)

    def test_outside_hours_is_closed(self):
        self.vendor.profile.opening_time = time(9, 0)
        self.vendor.profile.closing_time = time(21, 0)
        self.vendor.profile.save(update_fields=['opening_time', 'closing_time'])
        result = check_vendor_open(self.vendor, now=datetime(2024, 1, 1, 23, 0))  # Monday
        self.assertFalse(result.available)
        self.assertEqual(result.reason, 'vendor_hours')
        self.assertIn('closed', result.message.lower())

    def test_overnight_window_wraps_past_midnight(self):
        self.vendor.profile.opening_time = time(22, 0)
        self.vendor.profile.closing_time = time(2, 0)
        self.vendor.profile.save(update_fields=['opening_time', 'closing_time'])
        self.assertTrue(check_vendor_open(self.vendor, now=datetime(2024, 1, 1, 23, 30)).available)
        self.assertTrue(check_vendor_open(self.vendor, now=datetime(2024, 1, 2, 1, 0)).available)
        self.assertFalse(check_vendor_open(self.vendor, now=datetime(2024, 1, 1, 12, 0)).available)

    def test_available_days_blocks_a_day_not_listed(self):
        self.vendor.profile.opening_time = time(9, 0)
        self.vendor.profile.closing_time = time(21, 0)
        self.vendor.profile.available_days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']
        self.vendor.profile.save(update_fields=['opening_time', 'closing_time', 'available_days'])
        saturday_afternoon = datetime(2024, 1, 6, 14, 0)  # a Saturday
        result = check_vendor_open(self.vendor, now=saturday_afternoon)
        self.assertFalse(result.available)
        self.assertEqual(result.reason, 'vendor_hours')

    def test_available_days_allows_a_listed_day(self):
        self.vendor.profile.opening_time = time(9, 0)
        self.vendor.profile.closing_time = time(21, 0)
        self.vendor.profile.available_days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']
        self.vendor.profile.save(update_fields=['opening_time', 'closing_time', 'available_days'])
        monday_afternoon = datetime(2024, 1, 1, 14, 0)  # a Monday
        result = check_vendor_open(self.vendor, now=monday_afternoon)
        self.assertTrue(result.available)

    def test_empty_available_days_is_not_gated_by_day(self):
        """Hours configured but available_days left untouched (default []) — every day, not zero days."""
        self.vendor.profile.opening_time = time(9, 0)
        self.vendor.profile.closing_time = time(21, 0)
        self.vendor.profile.save(update_fields=['opening_time', 'closing_time'])
        result = check_vendor_open(self.vendor, now=datetime(2024, 1, 6, 14, 0))  # a Saturday
        self.assertTrue(result.available)

    @patch('services.availability.timezone.localtime')
    def test_integrates_with_check_menu_item_availability(self, mock_localtime):
        mock_localtime.return_value = datetime(2024, 1, 1, 23, 0)  # Monday, outside hours
        self.vendor.profile.opening_time = time(9, 0)
        self.vendor.profile.closing_time = time(21, 0)
        self.vendor.profile.save(update_fields=['opening_time', 'closing_time'])
        result = check_menu_item_availability(self.listing)
        self.assertFalse(result.available)
        self.assertEqual(result.reason, 'vendor_hours')

    def test_moderation_still_takes_priority_over_vendor_hours(self):
        self.listing.is_available = False
        self.listing.save(update_fields=['is_available'])
        self.vendor.profile.opening_time = time(9, 0)
        self.vendor.profile.closing_time = time(21, 0)
        self.vendor.profile.save(update_fields=['opening_time', 'closing_time'])
        result = check_menu_item_availability(self.listing)
        self.assertFalse(result.available)
        self.assertEqual(result.reason, 'moderation')

    @patch('services.availability.timezone.localtime')
    def test_vendor_hours_takes_priority_over_hidden_item(self, mock_localtime):
        mock_localtime.return_value = datetime(2024, 1, 1, 23, 0)  # outside hours
        self.listing.menu_item.is_hidden = True
        self.listing.menu_item.save(update_fields=['is_hidden'])
        self.vendor.profile.opening_time = time(9, 0)
        self.vendor.profile.closing_time = time(21, 0)
        self.vendor.profile.save(update_fields=['opening_time', 'closing_time'])
        result = check_menu_item_availability(self.listing)
        self.assertEqual(result.reason, 'vendor_hours')


class NextVendorOpeningTests(TestCase):
    """
    next_vendor_opening: drives the storefront's "Closed · Opens Mon 9:00 AM"
    label. Ugo's example: a Mon-Fri 9-6 store viewed on Saturday must name
    Monday, not a bare "Opens 9:00 AM" that reads like later today.
    2024-01-01 is a Monday, so 2024-01-06 is Saturday, 2024-01-08 next Monday.
    """

    def setUp(self):
        self.vendor = User.objects.create_user(username='next_open', email='next_open@pau.edu.ng', password='pass123')
        self.profile = self.vendor.profile

    def _hours(self, opening, closing, days=None):
        self.profile.opening_time = opening
        self.profile.closing_time = closing
        self.profile.available_days = days or []
        self.profile.save(update_fields=['opening_time', 'closing_time', 'available_days'])

    def test_no_hours_configured_returns_none(self):
        self.assertIsNone(next_vendor_opening(self.vendor, now=datetime(2024, 1, 6, 14, 0)))

    def test_open_now_returns_none(self):
        self._hours(time(9), time(18), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'])
        self.assertIsNone(next_vendor_opening(self.vendor, now=datetime(2024, 1, 1, 12, 0)))

    def test_saturday_on_weekday_store_points_to_monday(self):
        """The exact bug report: Mon-Fri 9-6 store, viewed Saturday afternoon."""
        self._hours(time(9), time(18), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'])
        self.assertEqual(
            next_vendor_opening(self.vendor, now=datetime(2024, 1, 6, 14, 0)),
            datetime(2024, 1, 8, 9, 0),
        )

    def test_friday_evening_skips_whole_weekend(self):
        self._hours(time(9), time(18), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'])
        self.assertEqual(
            next_vendor_opening(self.vendor, now=datetime(2024, 1, 5, 19, 0)),
            datetime(2024, 1, 8, 9, 0),
        )

    def test_weekday_evening_points_to_tomorrow(self):
        self._hours(time(9), time(18), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'])
        self.assertEqual(
            next_vendor_opening(self.vendor, now=datetime(2024, 1, 1, 20, 0)),
            datetime(2024, 1, 2, 9, 0),
        )

    def test_early_morning_points_to_later_today(self):
        self._hours(time(9), time(18), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'])
        self.assertEqual(
            next_vendor_opening(self.vendor, now=datetime(2024, 1, 2, 7, 30)),
            datetime(2024, 1, 2, 9, 0),
        )

    def test_every_day_store_closed_at_night_points_to_tomorrow(self):
        self._hours(time(9), time(18))
        self.assertEqual(
            next_vendor_opening(self.vendor, now=datetime(2024, 1, 6, 22, 0)),
            datetime(2024, 1, 7, 9, 0),
        )

    def test_full_day_names_and_mixed_case_are_understood(self):
        """available_days predates format validation; vendors typed it freely."""
        self._hours(time(10), time(16), ['monday', 'WEDNESDAY'])
        self.assertEqual(
            next_vendor_opening(self.vendor, now=datetime(2024, 1, 1, 17, 0)),  # Mon after close
            datetime(2024, 1, 3, 10, 0),
        )

    def test_single_day_store_wraps_a_full_week(self):
        self._hours(time(9), time(18), ['Mon'])
        self.assertEqual(
            next_vendor_opening(self.vendor, now=datetime(2024, 1, 1, 19, 0)),  # Mon after close
            datetime(2024, 1, 8, 9, 0),
        )

    def test_overnight_window_opens_at_opening_time(self):
        self._hours(time(22), time(2))
        self.assertEqual(
            next_vendor_opening(self.vendor, now=datetime(2024, 1, 1, 12, 0)),
            datetime(2024, 1, 1, 22, 0),
        )

    def test_overnight_window_with_days_matches_gate_exactly(self):
        """
        check_vendor_open treats an allowed day as open from 00:00 to the
        overnight close, so the next opening for a Mon-only 22:00-02:00 store
        seen on Tuesday is Monday 00:00, which the gate really does accept.
        """
        self._hours(time(22), time(2), ['Mon'])
        nxt = next_vendor_opening(self.vendor, now=datetime(2024, 1, 2, 12, 0))
        self.assertEqual(nxt, datetime(2024, 1, 8, 0, 0))
        self.assertTrue(check_vendor_open(self.vendor, now=nxt).available)

    def test_unrecognised_days_returns_none(self):
        """Garbage day names would never open; no label beats a false promise."""
        self._hours(time(9), time(18), ['someday'])
        self.assertIsNone(next_vendor_opening(self.vendor, now=datetime(2024, 1, 1, 12, 0)))

    def test_result_is_always_accepted_by_check_vendor_open(self):
        """Property check over a full week at 30-minute steps for a weekday store."""
        from datetime import timedelta
        self._hours(time(9), time(18), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'])
        t = datetime(2024, 1, 1, 0, 0)
        while t < datetime(2024, 1, 8, 0, 0):
            nxt = next_vendor_opening(self.vendor, now=t)
            if check_vendor_open(self.vendor, now=t).available:
                self.assertIsNone(nxt, t)
            else:
                self.assertIsNotNone(nxt, t)
                self.assertGreater(nxt, t)
                self.assertTrue(check_vendor_open(self.vendor, now=nxt).available, (t, nxt))
            t += timedelta(minutes=30)

    def test_timezone_aware_now_returns_aware_lagos_datetime(self):
        from zoneinfo import ZoneInfo
        lagos = ZoneInfo('Africa/Lagos')
        self._hours(time(9), time(18), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'])
        nxt = next_vendor_opening(self.vendor, now=datetime(2024, 1, 6, 14, 0, tzinfo=lagos))
        self.assertEqual(nxt, datetime(2024, 1, 8, 9, 0, tzinfo=lagos))
        self.assertEqual(nxt.isoformat(), '2024-01-08T09:00:00+01:00')

    @patch('services.availability.timezone.localtime')
    def test_serializers_expose_next_opening_at(self, mock_localtime):
        from zoneinfo import ZoneInfo
        from accounts.serializers import VendorListSerializer
        from services.serializers import ListingVendorSerializer
        mock_localtime.return_value = datetime(2024, 1, 6, 14, 0, tzinfo=ZoneInfo('Africa/Lagos'))
        self._hours(time(9), time(18), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'])
        for ser in (VendorListSerializer, ListingVendorSerializer):
            data = ser(self.vendor).data
            self.assertFalse(data['is_open_now'], ser.__name__)
            self.assertEqual(data['next_opening_at'], '2024-01-08T09:00:00+01:00', ser.__name__)


class AddonAvailabilityTests(TestCase):
    def setUp(self):
        self.vendor = User.objects.create_user(username='v3', email='v3@pau.edu.ng', password='pass123')
        self.category = Category.objects.create(title='Food3', slug='food3')
        self.listing = Listing.objects.create(
            title='Jollof Rice', description='x', price=Decimal('1500'),
            vendor=self.vendor, category=self.category, is_available=True,
        )
        self.menu_item = MenuItem.objects.create(listing=self.listing)
        self.group = AddonGroup.objects.create(vendor=self.vendor, name='Protein')

    def test_available_addon_passes(self):
        addon = Addon.objects.create(group=self.group, name='Chicken', price_delta=Decimal('300'), is_available=True)
        self.assertTrue(check_addon_availability(addon).available)

    def test_unavailable_addon_blocked(self):
        addon = Addon.objects.create(group=self.group, name='Chicken', price_delta=Decimal('300'), is_available=False)
        result = check_addon_availability(addon)
        self.assertFalse(result.available)
        self.assertEqual(result.reason, 'unavailable')
