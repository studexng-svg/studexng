# notifications/models.py
from django.db import models
from django.conf import settings


class Notification(models.Model):
    TYPE_CHOICES = (
        ('vendor_application', 'New Vendor Application'),
        ('new_listing', 'New Listing Needs Approval'),
        ('listing_approved', 'Listing Approved by Admin'),
        ('vendor_approved', 'Vendor Account Approved'),
        ('vendor_revoked', 'Vendor Account Deactivated'),
        ('new_booking_request', 'New Booking Request'),
        ('booking_paid', 'Booking Paid'),
        ('order_confirmed', 'Order Confirmed by Buyer'),
        ('booking_reminder_5min', 'Booking Starting in 5 Minutes'),
        ('booking_time_now', 'Booking Time Now'),
        ('booking_confirmed', 'Booking Confirmed by Vendor'),
        ('booking_cancelled', 'Booking Cancelled'),
        ('payment_received', 'Payment Received'),
        ('order_completed', 'Order Completed'),
        ('seller_approved', 'Seller Application Approved'),
        ('seller_rejected', 'Seller Application Rejected'),
        ('seller_revoked', 'Seller Status Revoked'),
        ('message', 'New Message'),
        ('admin_message', 'Message from Admin'),
        ('bank_account_added', 'Bank Account Added'),
        ('ai_tip', 'AI Tip / Engagement Message'),
        ('rate_vendor', 'Rate Your Vendor'),
        ('order_auto_released', 'Order Auto-Released'),
        ('order_timeout_warning', 'Vendor Fulfillment Timeout Warning'),
        ('order_auto_refunded', 'Order Auto-Refunded — Vendor Timeout'),
        ('new_order', 'New Order Received'),
        ('order_placed', 'Order Placed'),
        ('order_cancelled', 'Order Cancelled'),
        ('payout_failed', 'Payout Failed'),
        ('vendor_of_month', 'Vendor of the Month'),
        ('badge_upgrade', 'Vendor Badge Upgrade'),
        ('welcome', 'Welcome'),
        ('admin_new_order', 'New Paid Order (Admin)'),
    )

    recipient = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='notifications',
        null=True, blank=True,
    )
    is_admin_notification = models.BooleanField(default=False)
    notification_type = models.CharField(max_length=30, choices=TYPE_CHOICES)
    title = models.CharField(max_length=200)
    message = models.TextField()
    is_read = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    action_url = models.CharField(max_length=500, blank=True, null=True)

    def __str__(self):
        target = self.recipient.username if self.recipient else "Admin"
        return f"[{self.get_notification_type_display()}] → {target}"

    class Meta:
        indexes = [
            models.Index(fields=['recipient', 'is_read']),
            models.Index(fields=['recipient', '-created_at']),
        ]
        ordering = ['-created_at']
        verbose_name = "Notification"
        verbose_name_plural = "Notifications"


class PlatformSettings(models.Model):
    """Singleton settings row — always pk=1. Use PlatformSettings.get()."""
    grok_notifications_enabled = models.BooleanField(
        default=True,
        help_text="When off, the scheduled Groq AI broadcasts are silently skipped.",
    )
    christmas_theme_enabled = models.BooleanField(
        default=False,
        help_text="Festive storefront: Santa hat on the logo, gentle snowfall and a season's "
                  "greetings ribbon. Off by default; switch on/off from the admin dashboard.",
    )
    easter_theme_enabled = models.BooleanField(
        default=False,
        help_text="Easter storefront: bunny ears on the logo, drifting spring petals and an "
                  "Easter greetings ribbon. Only one season can be on; enabling it turns "
                  "Christmas off.",
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Platform Settings"
        verbose_name_plural = "Platform Settings"

    def __str__(self):
        status = "ON" if self.grok_notifications_enabled else "OFF"
        return f"Platform Settings (AI broadcasts: {status})"

    @classmethod
    def get(cls):
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj

    # Public, unauthenticated read (every page load asks for it), so it is
    # cached; save() drops the cache so an admin toggle shows up immediately.
    SITE_CONFIG_CACHE_KEY = 'public_site_config_v1'

    def save(self, *args, **kwargs):
        super().save(*args, **kwargs)
        from django.core.cache import cache
        cache.delete(self.SITE_CONFIG_CACHE_KEY)

    @classmethod
    def public_config(cls) -> dict:
        from django.core.cache import cache
        data = cache.get(cls.SITE_CONFIG_CACHE_KEY)
        if data is None:
            obj = cls.get()
            data = {
                'christmas_theme_enabled': obj.christmas_theme_enabled,
                'easter_theme_enabled': obj.easter_theme_enabled,
            }
            cache.set(cls.SITE_CONFIG_CACHE_KEY, data, 300)
        return data


class GrokNotificationLog(models.Model):
    AUDIENCE_CHOICES = (
        ('students', 'Students'),
        ('vendors', 'Vendors'),
        ('all', 'All Users'),
    )
    audience = models.CharField(max_length=20, choices=AUDIENCE_CHOICES)
    school = models.CharField(max_length=20, blank=True, default='')
    title = models.CharField(max_length=200)
    message = models.TextField()
    sent_count = models.IntegerField(default=0)
    triggered_by = models.CharField(max_length=20, default='scheduler')
    grok_model = models.CharField(max_length=50, default='grok-3-mini')
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"[{self.audience}] {self.title} → {self.sent_count} sent"

    class Meta:
        ordering = ['-created_at']
        verbose_name = "Grok Notification Log"


class FCMToken(models.Model):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='fcm_tokens',
    )
    token = models.CharField(max_length=500, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.user.username} FCM token"