# payments/test_store_discount.py
"""
Store (food vendor) discounts: Listing.discount_percent on menu items, set per
dish or store-wide from the vendor's Menu page.

Money rules under test (same as a marketplace vendor's own discount,
payments.pricing.apply_vendor_discount):
  - the % comes off the dish's base PAYOUT, so the vendor funds it;
  - the platform fee is recomputed on the smaller payout;
  - add-ons are never discounted;
  - cart, add-on preview and checkout all agree to the kobo.

Worked example at an 8% fee: ₦3,000 payout, 20% off -> ₦2,400 payout ->
buyer pays calculate_final_price(2400) = ₦2,592; vendor gets ₦2,400.
"""
from decimal import Decimal

from django.core.cache import cache
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import User, Vendor, VendorType
from cart.models import CartItem, CartItemAddon
from cart.serializers import CartItemSerializer
from payments.cart_checkout import (
    price_cart_item, price_vendor_cart, create_order_from_priced_lines, menu_base_payout,
)
from payments.models import PricingSettings
from payments.pricing import calculate_final_price, split_settlement
from services.models import Category, Listing, MenuItem, AddonGroup, Addon, MenuItemAddonGroup


class StoreDiscountTestBase(TestCase):
    def setUp(self):
        cache.clear()
        PricingSettings.objects.update_or_create(pk=1, defaults={'service_fee_percent': Decimal('8.00')})
        self.food_type = VendorType.objects.create(
            name='food-sd', display_name='Food (sd)', supports_menu_ordering=True,
        )
        self.vendor = User.objects.create_user(
            username='sd_vendor', email='sd_vendor@pau.edu.ng', password='pass12345',
            user_type='vendor', business_name='Buka SD', is_verified_vendor=True,
        )
        Vendor.objects.create(user=self.vendor, vendor_type=self.food_type)
        self.buyer = User.objects.create_user(username='sd_buyer', email='sd_buyer@pau.edu.ng', password='pass123')
        self.category = Category.objects.create(title='FoodSD', slug='food-sd')
        self.rice = self._dish('Jollof Rice', '3000')
        self.beans = self._dish('Beans', '1500')
        group = AddonGroup.objects.create(vendor=self.vendor, name='Protein', max_selections=2)
        MenuItemAddonGroup.objects.create(menu_item=self.rice.menu_item, addon_group=group)
        self.chicken = Addon.objects.create(group=group, name='Chicken', price_delta=Decimal('1000'))

    def _dish(self, title, payout):
        listing = Listing.objects.create(
            title=title, description='x', payout_amount=Decimal(payout),
            price=calculate_final_price(Decimal(payout)),
            vendor=self.vendor, category=self.category, is_available=True,
        )
        MenuItem.objects.create(listing=listing)
        return listing

    def _discount(self, listing, pct):
        listing.discount_percent = pct
        listing.save(update_fields=['discount_percent'])


class MenuPricingTests(StoreDiscountTestBase):
    def test_no_discount_is_unchanged(self):
        self.assertEqual(menu_base_payout(self.rice), Decimal('3000'))
        line = price_cart_item(CartItem.objects.create(user=self.buyer, listing=self.rice), None)
        self.assertEqual(line['unit_price'], Decimal('3240.00'))

    def test_discount_comes_off_payout_and_fee_recomputed(self):
        self._discount(self.rice, 20)
        self.assertEqual(menu_base_payout(self.rice), Decimal('2400.00'))
        line = price_cart_item(CartItem.objects.create(user=self.buyer, listing=self.rice), None)
        self.assertEqual(line['combined_payout_per_unit'], Decimal('2400.00'))
        self.assertEqual(line['unit_price'], calculate_final_price(Decimal('2400')))
        self.assertEqual(line['unit_price'], Decimal('2592.00'))

    def test_addons_stay_full_price(self):
        self._discount(self.rice, 20)
        ci = CartItem.objects.create(user=self.buyer, listing=self.rice)
        CartItemAddon.objects.create(cart_item=ci, addon=self.chicken, price_delta_at_add_time=self.chicken.price_delta)
        line = price_cart_item(ci, None)
        self.assertEqual(line['combined_payout_per_unit'], Decimal('3400.00'))  # 2400 + full 1000
        self.assertEqual(line['unit_price'], calculate_final_price(Decimal('3400')))

    def test_settlement_vendor_funds_discount(self):
        self._discount(self.rice, 20)
        CartItem.objects.create(user=self.buyer, listing=self.rice, quantity=2)
        lines, total, _ = price_vendor_cart(self.buyer, self.vendor.id)
        self.assertEqual(total, Decimal('5184.00'))  # 2 x 2592
        order, payout = create_order_from_priced_lines(self.buyer, lines, 'SD-REF-1', total)
        self.assertEqual(payout, Decimal('4800.00'))  # 2 x 2400
        vendor_amount, platform_amount = split_settlement(total, payout)
        self.assertEqual(vendor_amount, Decimal('4800.00'))
        self.assertEqual(platform_amount, Decimal('384.00'))
        self.assertEqual(order.items.get().unit_price_at_order_time, Decimal('2592.00'))

    def test_100_percent_is_free_not_negative(self):
        self._discount(self.beans, 100)
        self.assertEqual(menu_base_payout(self.beans), Decimal('0'))

    def test_pre_backfill_listing_without_payout_discounts_price(self):
        legacy = Listing.objects.create(
            title='Legacy', description='x', price=Decimal('2000'),
            vendor=self.vendor, category=self.category, is_available=True, discount_percent=10,
        )
        legacy.payout_amount = None
        legacy.save(update_fields=['payout_amount'])
        self.assertEqual(menu_base_payout(legacy), Decimal('1800.00'))


class CartAgreesWithCheckoutTests(StoreDiscountTestBase):
    """The cart total the buyer sees must equal what initialize-cart charges."""

    def _cart_row(self, ci):
        return CartItemSerializer(ci).data

    def test_plain_discounted_dish(self):
        self._discount(self.rice, 20)
        ci = CartItem.objects.create(user=self.buyer, listing=self.rice)
        row = self._cart_row(ci)
        self.assertEqual(Decimal(str(row['effective_price'])), price_cart_item(ci, self.food_type)['unit_price'])
        self.assertEqual(Decimal(str(row['original_price'])), Decimal('3240'))
        self.assertEqual(row['deal_discount_percent'], 20)

    def test_discounted_dish_with_addon(self):
        self._discount(self.rice, 20)
        ci = CartItem.objects.create(user=self.buyer, listing=self.rice)
        CartItemAddon.objects.create(cart_item=ci, addon=self.chicken, price_delta_at_add_time=self.chicken.price_delta)
        row = self._cart_row(ci)
        self.assertEqual(Decimal(str(row['effective_price'])), price_cart_item(ci, self.food_type)['unit_price'])
        self.assertEqual(Decimal(str(row['original_price'])), calculate_final_price(Decimal('4000')))

    def test_admin_deal_on_menu_item_is_not_shown_as_charged(self):
        """
        Menu checkout never applies admin Deals. The cart used to show the
        deal price anyway, so initialize-cart rejected the total.
        """
        from services.models import Deal
        Deal.objects.create(listing=self.rice, discount_percent=50, is_active=True)
        ci = CartItem.objects.create(user=self.buyer, listing=self.rice)
        row = self._cart_row(ci)
        self.assertEqual(Decimal(str(row['effective_price'])), price_cart_item(ci, self.food_type)['unit_price'])
        self.assertEqual(row['deal_discount_percent'], 0)

    def test_initialize_cart_accepts_cart_total(self):
        self._discount(self.rice, 15)
        ci = CartItem.objects.create(user=self.buyer, listing=self.rice, quantity=3)
        cart_total = Decimal(str(self._cart_row(ci)['effective_price'])) * 3
        client = APIClient()
        client.force_authenticate(self.buyer)
        res = client.post('/api/payments/initialize-cart/', {
            'vendor_id': self.vendor.id, 'cart_amount': str(cart_total),
        }, format='json')
        self.assertNotIn('does not match', str(res.content))

    def test_addon_preview_matches_checkout(self):
        self._discount(self.rice, 20)
        res = APIClient().post('/api/payments/preview-addon-price/', {
            'listing_id': self.rice.id, 'quantity': 2, 'addons': [{'id': self.chicken.id, 'quantity': 1}],
        }, format='json')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(Decimal(res.json()['unit_price']), calculate_final_price(Decimal('3400')))

    def test_listing_sale_price_matches_menu_price(self):
        from services.serializers import ListingSerializer
        self._discount(self.rice, 20)
        ci = CartItem.objects.create(user=self.buyer, listing=self.rice)
        self.assertEqual(
            Decimal(str(ListingSerializer(self.rice).data['sale_price'])),
            price_cart_item(ci, self.food_type)['unit_price'],
        )


class StoreDiscountEndpointTests(StoreDiscountTestBase):
    URL = '/api/services/menu-items/store-discount/'

    def setUp(self):
        super().setUp()
        self.client = APIClient()
        self.client.force_authenticate(self.vendor)

    def test_apply_to_all_dishes(self):
        res = self.client.post(self.URL, {'discount_percent': 25}, format='json')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json(), {'discount_percent': 25, 'item_count': 2})
        for listing in (self.rice, self.beans):
            listing.refresh_from_db()
            self.assertEqual(listing.discount_percent, 25)

    def test_get_reports_common_value_or_null_when_mixed(self):
        self.assertEqual(self.client.get(self.URL).json(), {'discount_percent': 0, 'item_count': 2})
        self.client.post(self.URL, {'discount_percent': 10}, format='json')
        self.assertEqual(self.client.get(self.URL).json()['discount_percent'], 10)
        self._discount(self.beans, 30)
        self.assertIsNone(self.client.get(self.URL).json()['discount_percent'])

    def test_zero_clears(self):
        self.client.post(self.URL, {'discount_percent': 10}, format='json')
        self.client.post(self.URL, {'discount_percent': 0}, format='json')
        self.rice.refresh_from_db()
        self.assertEqual(self.rice.discount_percent, 0)

    def test_rejects_bad_values(self):
        for bad in (-1, 101, 'ten', 12.5, True, None):
            res = self.client.post(self.URL, {'discount_percent': bad}, format='json')
            self.assertEqual(res.status_code, 400, bad)
        self.rice.refresh_from_db()
        self.assertEqual(self.rice.discount_percent, 0)

    def test_only_touches_own_menu_items(self):
        other = User.objects.create_user(
            username='sd_other', email='sd_other@pau.edu.ng', password='pass12345',
            user_type='vendor', business_name='Other', is_verified_vendor=True,
        )
        Vendor.objects.create(user=other, vendor_type=self.food_type)
        theirs = Listing.objects.create(
            title='Their Rice', description='x', payout_amount=Decimal('1000'), price=Decimal('1080'),
            vendor=other, category=self.category, is_available=True,
        )
        MenuItem.objects.create(listing=theirs)
        plain = Listing.objects.create(
            title='My Plain Listing', description='x', payout_amount=Decimal('1000'), price=Decimal('1080'),
            vendor=self.vendor, category=self.category, is_available=True,
        )
        self.client.post(self.URL, {'discount_percent': 40}, format='json')
        theirs.refresh_from_db()
        plain.refresh_from_db()
        self.assertEqual(theirs.discount_percent, 0)
        self.assertEqual(plain.discount_percent, 0)

    def test_non_menu_vendor_forbidden(self):
        student = User.objects.create_user(username='sd_student', email='sd_student@pau.edu.ng', password='pass123')
        self.client.force_authenticate(student)
        self.assertEqual(self.client.post(self.URL, {'discount_percent': 10}, format='json').status_code, 403)
