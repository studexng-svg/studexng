# accounts/test_admin_order_images.py
"""
Admin order pages show a photo of what was ordered (a fan, a plate of food).
The UI reads listing.image (single-listing orders) and items[].image
(multi-item menu orders); this pins that contract on both admin endpoints.
"""
from decimal import Decimal

from django.core.cache import cache
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import User
from orders.models import Order, OrderItem
from services.models import Category, Listing

FAN_IMG = 'https://res.cloudinary.com/demo/image/upload/fan.jpg'
RICE_IMG = 'https://res.cloudinary.com/demo/image/upload/jollof.jpg'


class AdminOrderImageTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        admin = User.objects.create_user(username='img_admin', email='img_admin@pau.edu.ng', password='pass123', is_staff=True)
        self.client.force_authenticate(admin)
        vendor = User.objects.create_user(username='img_vendor', email='img_vendor@pau.edu.ng', password='pass123')
        buyer = User.objects.create_user(username='img_buyer', email='img_buyer@pau.edu.ng', password='pass123')
        cat = Category.objects.create(title='Img Cat', slug='img-cat')
        self.fan = Listing.objects.create(
            title='Standing Fan', description='x', price=Decimal('15000'), vendor=vendor, category=cat, image=FAN_IMG,
        )
        self.rice = Listing.objects.create(
            title='Jollof Rice', description='x', price=Decimal('1500'), vendor=vendor, category=cat, image=RICE_IMG,
        )
        self.single = Order.objects.create(reference='IMG-1', buyer=buyer, listing=self.fan, amount=Decimal('15000'))
        self.menu = Order.objects.create(reference='IMG-2', buyer=buyer, listing=self.rice, amount=Decimal('3000'))
        OrderItem.objects.create(
            order=self.menu, listing=self.rice, quantity=2,
            unit_price_at_order_time=Decimal('1500'), line_total=Decimal('3000'),
        )

    def test_detail_single_listing_order_has_listing_image(self):
        data = self.client.get(f'/api/admin/orders/{self.single.id}/').json()
        self.assertEqual(data['listing']['image'], FAN_IMG)

    def test_detail_menu_order_has_item_images(self):
        data = self.client.get(f'/api/admin/orders/{self.menu.id}/').json()
        self.assertEqual([i['image'] for i in data['items']], [RICE_IMG])

    def test_list_rows_carry_an_image(self):
        res = self.client.get('/api/admin/orders/')
        rows = res.json()['results'] if isinstance(res.json(), dict) else res.json()
        by_id = {r['id']: r for r in rows}
        self.assertEqual(by_id[self.single.id]['listing']['image'], FAN_IMG)
        self.assertEqual(by_id[self.menu.id]['items'][0]['image'], RICE_IMG)
