# accounts/serializers.py
from rest_framework import serializers
from django.contrib.auth import get_user_model, authenticate
from .models import Profile, SellerApplication, Vendor
import re

User = get_user_model()

class UserRegistrationSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=8)
    password2 = serializers.CharField(write_only=True, min_length=8)

    class Meta:
        model = User
        fields = [
            'id', 'username', 'email', 'phone', 'password', 'password2',
            'user_type', 'matric_number', 'nin', 'verification_type', 'hostel', 'school'
        ]
        extra_kwargs = {
            'email': {'required': True},
            'username': {'required': True},
            'matric_number': {'required': False, 'allow_blank': True, 'allow_null': True},
            'nin': {'required': False, 'allow_blank': True, 'allow_null': True},
            'verification_type': {'required': False, 'allow_blank': True, 'allow_null': True},
        }

    # ✅ USERNAME VALIDATION (ADDED PROPERLY)
    def validate_username(self, value):
        value = value.strip()

        if " " in value:
            raise serializers.ValidationError("Username cannot contain spaces")

        if not re.match(r'^[a-zA-Z0-9_]+$', value):
            raise serializers.ValidationError("Only letters, numbers, and underscores allowed")

        if len(value) < 3:
            raise serializers.ValidationError("Username must be at least 3 characters")

        if len(value) > 30:
            raise serializers.ValidationError("Username cannot exceed 30 characters")

        if User.objects.filter(username__iexact=value).exists():
            raise serializers.ValidationError("Username already taken")

        return value

    # ✅ EMAIL VALIDATION
    def validate_email(self, value):
        value = value.lower().strip()

        allowed_domains = ('@pau.edu.ng', '@futo.edu.ng', '@imsu.edu.ng', '@gmail.com')
        if not any(value.endswith(d) for d in allowed_domains):
            raise serializers.ValidationError(
                "Use your @pau.edu.ng, @futo.edu.ng, @imsu.edu.ng, or Gmail address"
            )

        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError("Email already exists")

        return value

    # ✅ PHONE VALIDATION (IMPROVED)
    def validate_phone(self, value):
        if not value:
            raise serializers.ValidationError("Phone number is required")

        phone = value.replace(' ', '').replace('-', '')

        if not phone.isdigit():
            raise serializers.ValidationError("Phone number must be numeric")

        if len(phone) != 11:
            raise serializers.ValidationError("Phone number must be exactly 11 digits")

        if not phone.startswith("0"):
            raise serializers.ValidationError("Phone number must start with 0")

        return phone

    # ✅ PASSWORD VALIDATION (UPGRADED)
    def validate_password(self, value):
        if len(value) < 8:
            raise serializers.ValidationError("Password must be at least 8 characters")

        if not re.search(r'[A-Z]', value):
            raise serializers.ValidationError("Password must contain at least one uppercase letter")

        if not re.search(r'[a-z]', value):
            raise serializers.ValidationError("Password must contain at least one lowercase letter")

        if not re.search(r'\d', value):
            raise serializers.ValidationError("Password must contain at least one number")

        return value

    # ✅ MATCH PASSWORDS + school-specific identity fields
    def validate(self, data):
        if data['password'] != data['password2']:
            raise serializers.ValidationError({"password": "Passwords do not match"})

        school = (data.get('school') or '').lower()
        is_non_student = bool(data.get('nin'))

        if is_non_student:
            pass  # NIN field-level validator already enforces format and uniqueness
        elif school == 'futo':
            matric = data.get('matric_number', '')
            if not matric or not re.match(r'^\d{11}$', matric):
                raise serializers.ValidationError({"matric_number": "FUTO matric number must be exactly 11 digits."})
        elif school == 'imsu':
            matric = (data.get('matric_number') or '').strip().upper()
            if not matric:
                raise serializers.ValidationError({"matric_number": "Matric number or JAMB reg number is required for IMSU students."})
            # IMSU matric: IMSU/YYYY/NNNN  |  JAMB reg: 12 digits + 2 letters (e.g. 202441088345RC)
            valid_imsu = bool(re.match(r'^IMSU/\d{4}/\d{3,6}$', matric))
            valid_jamb = bool(re.match(r'^\d{12}[A-Z]{2}$', matric))
            if not (valid_imsu or valid_jamb):
                raise serializers.ValidationError({
                    "matric_number": "Enter a valid IMSU matric (IMSU/2024/0987) or JAMB reg number (202441088345RC)."
                })
            # Normalise to uppercase before saving
            data['matric_number'] = matric

        return data

    def validate_matric_number(self, value):
        if value:
            if User.objects.filter(matric_number__iexact=value).exists():
                raise serializers.ValidationError("This matric/JAMB number is already registered")
        return value

    def validate_nin(self, value):
        if value:
            import re
            if not re.match(r'^\d{11}$', value):
                raise serializers.ValidationError("NIN must be exactly 11 digits")
            # NIN is encrypted at rest so we can't use a DB filter — compare decrypted values.
            from accounts.fields import decrypt_field
            instance_pk = getattr(self.instance, 'pk', None)
            qs = User.objects.filter(nin__isnull=False).exclude(nin='')
            if instance_pk:
                qs = qs.exclude(pk=instance_pk)
            for user in qs:
                if decrypt_field(user.nin) == value:
                    raise serializers.ValidationError("This NIN is already registered")
        return value

    def create(self, validated_data):
        validated_data.pop('password2')
        password = validated_data.pop('password')

        # Auto-set verification_type if not explicitly provided
        if not validated_data.get('verification_type'):
            if validated_data.get('matric_number'):
                validated_data['verification_type'] = 'matric'
            elif validated_data.get('nin'):
                validated_data['verification_type'] = 'nin'

        user = User.objects.create_user(**validated_data)
        user.set_password(password)
        user.save()

        Profile.objects.get_or_create(user=user)

        return user


class UserLoginSerializer(serializers.Serializer):
    email = serializers.EmailField(required=True)
    password = serializers.CharField(write_only=True, required=True)

    def validate(self, data):
        email = data.get('email').lower()
        password = data.get('password')

        try:
            user = User.objects.get(email__iexact=email)
        except User.DoesNotExist:
            raise serializers.ValidationError("Invalid email or password.")

        user = authenticate(username=user.username, password=password)

        if not user:
            raise serializers.ValidationError("Invalid email or password.")
        if not user.is_active:
            raise serializers.ValidationError("User account is disabled.")

        data['user'] = user
        return data


class UserProfileSerializer(serializers.ModelSerializer):
    profile = serializers.SerializerMethodField()
    profile_image = serializers.SerializerMethodField()
    is_admin = serializers.SerializerMethodField()
    whatsapp = serializers.CharField(write_only=True, required=False, allow_blank=True, allow_null=True)
    instagram = serializers.CharField(write_only=True, required=False, allow_blank=True, allow_null=True)
    available_days = serializers.ListField(child=serializers.CharField(), write_only=True, required=False, allow_null=True)
    opening_time = serializers.TimeField(write_only=True, required=False, allow_null=True)
    closing_time = serializers.TimeField(write_only=True, required=False, allow_null=True)
    date_of_birth = serializers.DateField(write_only=True, required=False, allow_null=True)
    gender = serializers.CharField(write_only=True, required=False, allow_blank=True, allow_null=True)
    department = serializers.CharField(write_only=True, required=False, allow_blank=True, allow_null=True)
    level = serializers.CharField(write_only=True, required=False, allow_blank=True, allow_null=True)
    disclaimer_accepted = serializers.BooleanField(required=False)
    disclaimer_accepted_at = serializers.SerializerMethodField()
    vendor_application_pending = serializers.SerializerMethodField()
    is_menu_vendor = serializers.SerializerMethodField()
    catalog_label = serializers.SerializerMethodField()
    catalog_item_label = serializers.SerializerMethodField()
    catalog_route_slug = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            'id', 'username', 'email', 'phone', 'user_type',
            'matric_number', 'nin', 'verification_type', 'hostel', 'school',
            'business_name', 'is_verified_vendor',
            'bio', 'profile_image', 'wallet_balance', 'created_at', 'profile',
            'is_staff', 'is_superuser', 'is_admin',
            'whatsapp', 'instagram', 'available_days', 'opening_time', 'closing_time',
            'date_of_birth', 'gender', 'department', 'level',
            'disclaimer_accepted', 'disclaimer_accepted_at',
            'vendor_application_pending', 'is_menu_vendor',
            'catalog_label', 'catalog_item_label', 'catalog_route_slug',
        ]
        read_only_fields = ['wallet_balance', 'is_verified_vendor', 'created_at', 'is_staff', 'is_superuser', 'is_admin']

    def get_is_admin(self, obj):
        from studex.permissions import is_platform_admin
        return is_platform_admin(obj)

    def get_is_menu_vendor(self, obj):
        # Same signal renderVendorCard/VendorListSerializer use everywhere
        # else — lets a logged-in vendor's own dashboard share/copy-link
        # buttons point at /store/ vs /vendor/ correctly.
        from payments.settlement import get_vendor_type
        vt = get_vendor_type(obj)
        return bool(vt and vt.supports_menu_ordering)

    def get_catalog_label(self, obj):
        from payments.settlement import get_vendor_type
        vt = get_vendor_type(obj)
        return vt.catalog_label if vt else "Menu"

    def get_catalog_item_label(self, obj):
        from payments.settlement import get_vendor_type
        vt = get_vendor_type(obj)
        return vt.catalog_item_label if vt else "Item"

    def get_catalog_route_slug(self, obj):
        from payments.settlement import get_vendor_type
        vt = get_vendor_type(obj)
        return vt.catalog_route_slug if vt else "catalog"

    def get_disclaimer_accepted_at(self, obj):
        try:
            return obj.profile.disclaimer_accepted_at
        except Exception:
            return None

    def get_vendor_application_pending(self, obj):
        try:
            return obj.seller_application.status == 'pending'
        except Exception:
            return False

    def get_profile_image(self, obj):
        """Always return an absolute URL — works with Cloudinary, S3, and local storage."""
        if not obj.profile_image:
            return None
        # Raw field value — could be a full CDN URL (direct Cloudinary upload path)
        name = getattr(obj.profile_image, 'name', None)
        if not name or name == 'profiles/default.jpg':
            return None
        if name.startswith('http'):
            return name
        try:
            url = obj.profile_image.url
            if url and url.startswith('http'):
                return url
            request = self.context.get('request')
            if request:
                return request.build_absolute_uri(url)
            return url
        except Exception:
            return None

    def get_profile(self, obj):
        try:
            profile = obj.profile
            return {
                'whatsapp': profile.whatsapp,
                'instagram': profile.instagram,
                'total_orders': profile.total_orders,
                'total_sales': profile.total_sales,
                'rating': str(profile.rating),
                'total_reviews': profile.total_reviews,
                'profile_bonus_eligible': profile.profile_bonus_eligible,
                'profile_bonus_used': profile.profile_bonus_used,
                'vendor_badge': profile.vendor_badge,
                'available_days': profile.available_days or [],
                'opening_time': profile.opening_time.strftime('%H:%M') if profile.opening_time else None,
                'closing_time': profile.closing_time.strftime('%H:%M') if profile.closing_time else None,
                'date_of_birth': profile.date_of_birth.isoformat() if profile.date_of_birth else None,
                'gender': profile.gender or '',
                'department': profile.department or '',
                'level': profile.level or '',
                'disclaimer_accepted': profile.disclaimer_accepted,
                'email_notifications': profile.email_notifications,
            }
        except Profile.DoesNotExist:
            return None

    def to_representation(self, instance):
        data = super().to_representation(instance)
        # Hide verification fields for PAU (verified by email); keep for FUTO and non-students
        school = (instance.school or '').lower()
        if school and school != 'futo':
            data.pop('nin', None)
            data.pop('verification_type', None)
        return data

    def update(self, instance, validated_data):
        whatsapp = validated_data.pop('whatsapp', None)
        instagram = validated_data.pop('instagram', None)
        available_days = validated_data.pop('available_days', None)
        opening_time = validated_data.pop('opening_time', None)
        closing_time = validated_data.pop('closing_time', None)
        date_of_birth = validated_data.pop('date_of_birth', None)
        gender = validated_data.pop('gender', None)
        department = validated_data.pop('department', None)
        level = validated_data.pop('level', None)
        validated_data.pop('disclaimer_accepted', None)  # handled in view against Profile
        email_notifications = validated_data.pop('email_notifications', None)

        for attr, value in validated_data.items():
            setattr(instance, attr, value)
        instance.save()

        try:
            profile = instance.profile
            if whatsapp is not None:
                profile.whatsapp = whatsapp
            if instagram is not None:
                profile.instagram = instagram
            if available_days is not None:
                profile.available_days = available_days
            if opening_time is not None:
                profile.opening_time = opening_time
            if closing_time is not None:
                profile.closing_time = closing_time
            if date_of_birth is not None:
                profile.date_of_birth = date_of_birth
            if gender is not None:
                profile.gender = gender
            if department is not None:
                profile.department = department
            if level is not None:
                profile.level = level
            if email_notifications is not None:
                profile.email_notifications = email_notifications
            profile.save()
        except Profile.DoesNotExist:
            Profile.objects.create(
                user=instance,
                whatsapp=whatsapp or '',
                instagram=instagram or '',
                available_days=available_days or [],
                opening_time=opening_time,
                closing_time=closing_time,
                date_of_birth=date_of_birth,
                gender=gender or '',
                department=department or '',
                level=level or '',
            )

        return instance


class ProfileSerializer(serializers.ModelSerializer):
    user = serializers.StringRelatedField(read_only=True)

    class Meta:
        model = Profile
        fields = '__all__'
        read_only_fields = ['total_orders', 'total_sales', 'rating', 'total_reviews']


class UserSerializer(serializers.ModelSerializer):
    """Serializer for admin user management endpoints"""
    profile = serializers.SerializerMethodField()
    profile_picture = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ['id', 'username', 'email', 'phone', 'user_type',
                  'is_active', 'is_staff', 'is_superuser', 'date_joined', 'last_login', 'last_seen',
                  'matric_number', 'nin', 'verification_type', 'hostel', 'business_name', 'school',
                  'is_verified_vendor', 'wallet_balance', 'profile', 'profile_picture']
        read_only_fields = ['date_joined', 'last_login', 'last_seen', 'wallet_balance']

    def get_profile_picture(self, obj):
        if not obj.profile_image:
            return None
        name = getattr(obj.profile_image, 'name', None)
        if not name or name == 'profiles/default.jpg':
            return None
        if name.startswith('http'):
            return name
        try:
            url = obj.profile_image.url
            if url and url.startswith('http'):
                return url
            request = self.context.get('request')
            if request:
                return request.build_absolute_uri(url)
        except Exception:
            pass
        return None

    def get_profile(self, obj):
        try:
            p = obj.profile
        except Profile.DoesNotExist:
            return None
        return {
            'is_verified_vendor': obj.is_verified_vendor,
            'matric_number': obj.matric_number,
            'business_name': obj.business_name,
            'hostel': obj.hostel,
            'whatsapp': getattr(p, 'whatsapp', None) or '',
            'instagram': getattr(p, 'instagram', None) or '',
            'rating': str(getattr(p, 'rating', None) or ''),
            'total_orders': getattr(p, 'total_orders', None) or 0,
            'total_reviews': getattr(p, 'total_reviews', None) or 0,
            'on_platform_sales': str(getattr(p, 'on_platform_sales', None) or '0'),
            'vendor_badge': getattr(p, 'vendor_badge', None) or '',
        }


class SellerApplicationSerializer(serializers.ModelSerializer):
    id_front = serializers.FileField(required=False, allow_null=True)
    id_back = serializers.FileField(required=False, allow_null=True)
    admission_letter = serializers.FileField(required=False, allow_null=True)
    nin_document = serializers.FileField(required=False, allow_null=True)

    id_front_url = serializers.SerializerMethodField()
    id_back_url = serializers.SerializerMethodField()
    admission_letter_url = serializers.SerializerMethodField()
    nin_document_url = serializers.SerializerMethodField()

    applicant_name = serializers.SerializerMethodField()
    applicant_email = serializers.SerializerMethodField()
    applicant_matric = serializers.SerializerMethodField()
    applicant_phone = serializers.SerializerMethodField()
    applicant_business_name = serializers.SerializerMethodField()
    applicant_hostel = serializers.SerializerMethodField()
    applicant_whatsapp = serializers.SerializerMethodField()
    applicant_instagram = serializers.SerializerMethodField()
    applicant_user_id = serializers.SerializerMethodField()

    class Meta:
        model = SellerApplication
        fields = [
            'id',
            'id_front',
            'id_back',
            'admission_letter',
            'nin_document',
            'id_front_url',
            'id_back_url',
            'admission_letter_url',
            'nin_document_url',
            'business_age_confirmed',
            'status',
            'submitted_at',
            'notes',
            'applicant_user_id',
            'applicant_name',
            'applicant_email',
            'applicant_matric',
            'applicant_phone',
            'applicant_business_name',
            'applicant_hostel',
            'applicant_whatsapp',
            'applicant_instagram',
        ]
        read_only_fields = ['status', 'submitted_at', 'notes']

    def _abs_url(self, file_field):
        if not file_field:
            return None
        try:
            url = file_field.url
            request = self.context.get('request')
            if request and url.startswith('/'):
                return request.build_absolute_uri(url)
            return url
        except Exception:
            return None

    def get_id_front_url(self, obj):
        return self._abs_url(obj.id_front)

    def get_id_back_url(self, obj):
        return self._abs_url(obj.id_back)

    def get_admission_letter_url(self, obj):
        return self._abs_url(obj.admission_letter)

    def get_nin_document_url(self, obj):
        return self._abs_url(obj.nin_document)

    def get_applicant_name(self, obj):
        return obj.user.get_full_name() or obj.user.username

    def get_applicant_email(self, obj):
        return obj.user.email

    def get_applicant_matric(self, obj):
        return obj.user.matric_number or ''

    def get_applicant_phone(self, obj):
        return obj.user.phone or ''

    def get_applicant_business_name(self, obj):
        return obj.user.business_name or ''

    def get_applicant_hostel(self, obj):
        return obj.user.hostel or ''

    def get_applicant_whatsapp(self, obj):
        try:
            return obj.user.profile.whatsapp or ''
        except Exception:
            return ''

    def get_applicant_instagram(self, obj):
        try:
            return obj.user.profile.instagram or ''
        except Exception:
            return ''

    def get_applicant_user_id(self, obj):
        return obj.user.id

    def validate(self, data):
        import logging
        logger = logging.getLogger(__name__)
        request = self.context.get('request')
        user_id = getattr(getattr(request, 'user', None), 'pk', 'anonymous')

        for field in ('id_front', 'id_back', 'admission_letter', 'nin_document'):
            f = data.get(field)
            if f:
                logger.info(
                    "[audit] seller_doc_upload: field=%s user=%s name=%s size=%d",
                    field, user_id, f.name, f.size,
                )

        has_id_card = data.get('id_front') and data.get('id_back')
        has_letter = bool(data.get('admission_letter'))
        has_nin = bool(data.get('nin_document'))
        if not has_id_card and not has_letter and not has_nin:
            raise serializers.ValidationError(
                "Upload either both sides of your ID card, an admission letter, or your NIN document."
            )
        return data

    def create(self, validated_data):
        user = validated_data.pop('user', None) or self.context['request'].user
        SellerApplication.objects.filter(user=user).delete()
        return SellerApplication.objects.create(user=user, **validated_data)


class VendorListSerializer(serializers.ModelSerializer):
    profile_picture = serializers.SerializerMethodField()
    vendor_badge = serializers.SerializerMethodField()
    rating = serializers.SerializerMethodField()
    total_reviews = serializers.SerializerMethodField()
    completion_rate = serializers.SerializerMethodField()
    total_listings = serializers.SerializerMethodField()
    is_online = serializers.SerializerMethodField()
    completed_order_count = serializers.IntegerField(default=0)
    available_days = serializers.SerializerMethodField()
    opening_time = serializers.SerializerMethodField()
    closing_time = serializers.SerializerMethodField()
    is_open_now = serializers.SerializerMethodField()
    next_opening_at = serializers.SerializerMethodField()
    is_menu_vendor = serializers.SerializerMethodField()
    has_vendor_type = serializers.SerializerMethodField()
    catalog_label = serializers.SerializerMethodField()
    catalog_item_label = serializers.SerializerMethodField()
    catalog_route_slug = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            'id', 'username', 'business_name', 'profile_picture',
            'bio', 'vendor_badge', 'rating', 'total_reviews',
            'completion_rate', 'total_listings', 'hostel', 'is_online', 'school',
            'completed_order_count', 'available_days', 'opening_time', 'closing_time', 'is_open_now',
            'next_opening_at',
            'avg_response_minutes', 'is_menu_vendor', 'has_vendor_type',
            'catalog_label', 'catalog_item_label', 'catalog_route_slug',
        ]

    def get_is_menu_vendor(self, obj):
        from payments.settlement import get_vendor_type
        vt = get_vendor_type(obj)
        return bool(vt and vt.supports_menu_ordering)

    def get_has_vendor_type(self, obj):
        # Distinct from is_menu_vendor: any vendor with a VendorType assigned
        # (retail, beauty, laundry, food — every category, not just menu-
        # ordering ones) feeds the home page's "Stores" strip. A vendor with
        # no VendorType at all (never categorized) is excluded from it.
        from payments.settlement import get_vendor_type
        return get_vendor_type(obj) is not None

    def get_catalog_label(self, obj):
        from payments.settlement import get_vendor_type
        vt = get_vendor_type(obj)
        return vt.catalog_label if vt else "Menu"

    def get_catalog_item_label(self, obj):
        from payments.settlement import get_vendor_type
        vt = get_vendor_type(obj)
        return vt.catalog_item_label if vt else "Item"

    def get_catalog_route_slug(self, obj):
        from payments.settlement import get_vendor_type
        vt = get_vendor_type(obj)
        return vt.catalog_route_slug if vt else "catalog"

    def get_is_online(self, obj):
        from django.utils import timezone
        from datetime import timedelta
        if obj.last_seen is None:
            return False
        return timezone.now() - obj.last_seen < timedelta(minutes=3)

    def get_profile_picture(self, obj):
        if not obj.profile_image:
            return None
        name = getattr(obj.profile_image, 'name', None)
        if not name or name == 'profiles/default.jpg':
            return None
        if name.startswith('http'):
            return name
        try:
            url = obj.profile_image.url
            if url and url.startswith('http'):
                return url
            request = self.context.get('request')
            if request:
                return request.build_absolute_uri(url)
            return url
        except Exception:
            return None

    def get_vendor_badge(self, obj):
        try:
            return obj.profile.vendor_badge
        except Profile.DoesNotExist:
            return 'none'

    def get_available_days(self, obj):
        try:
            return obj.profile.available_days or []
        except Profile.DoesNotExist:
            return []

    def get_opening_time(self, obj):
        try:
            t = obj.profile.opening_time
            return t.strftime('%H:%M') if t else None
        except Profile.DoesNotExist:
            return None

    def get_closing_time(self, obj):
        try:
            t = obj.profile.closing_time
            return t.strftime('%H:%M') if t else None
        except Profile.DoesNotExist:
            return None

    def get_is_open_now(self, obj):
        # Single source of truth with the checkout-time gate (services.
        # availability.check_vendor_open, used by check_menu_item_availability
        # in payments.cart_checkout) — the storefront must never show
        # "open" while checkout would actually reject the order, or vice
        # versa.
        from services.availability import check_vendor_open
        return check_vendor_open(obj).available

    def get_next_opening_at(self, obj):
        # Same function, same module as get_is_open_now above, so the
        # "Opens ..." label always names a moment checkout will accept.
        from services.availability import next_vendor_opening
        nxt = next_vendor_opening(obj)
        return nxt.isoformat() if nxt else None

    def get_rating(self, obj):
        try:
            return float(obj.profile.rating)
        except Profile.DoesNotExist:
            return 0.0

    def get_total_reviews(self, obj):
        try:
            return obj.profile.total_reviews
        except Profile.DoesNotExist:
            return 0

    def get_completion_rate(self, obj):
        try:
            return float(obj.profile.completion_rate)
        except Profile.DoesNotExist:
            return 0.0

    def get_total_listings(self, obj):
        # is_available alone isn't enough for a menu vendor: "Hide from
        # buyers" on the Kitchen/Menu page sets MenuItem.is_hidden (and
        # "Archive" sets MenuItem.is_archived), never Listing.is_available —
        # so a vendor who hid every dish still showed their old count here
        # while the actual store page correctly showed zero. A plain
        # marketplace listing has no linked MenuItem at all, so it's
        # unaffected either way.
        from django.db.models import Q
        return obj.listings.filter(is_available=True).filter(
            Q(menu_item__isnull=True) | Q(menu_item__is_hidden=False, menu_item__is_archived=False)
        ).count()

    avg_response_minutes = serializers.SerializerMethodField()

    def get_avg_response_minutes(self, obj):
        try:
            from orders.models import Booking
            from django.db.models import Avg, ExpressionWrapper, F, DurationField
            result = Booking.objects.filter(
                listing__vendor=obj,
                confirmed_at__isnull=False,
            ).aggregate(
                avg_time=Avg(ExpressionWrapper(
                    F('confirmed_at') - F('created_at'),
                    output_field=DurationField(),
                ))
            )
            if result['avg_time']:
                return round(result['avg_time'].total_seconds() / 60)
        except Exception:
            pass
        return None


class VendorSerializer(serializers.ModelSerializer):
    username = serializers.CharField(source='user.username', read_only=True)
    email = serializers.CharField(source='user.email', read_only=True)
    business_name = serializers.CharField(source='user.business_name', read_only=True)
    verified_by_username = serializers.CharField(source='verified_by.username', read_only=True, allow_null=True, default=None)
    unverified_by_username = serializers.CharField(source='unverified_by.username', read_only=True, allow_null=True, default=None)

    class Meta:
        model = Vendor
        fields = [
            'id', 'user_id', 'username', 'email', 'business_name',
            'is_verified', 'verified_at', 'verified_by_username',
            'unverified_at', 'unverified_by_username', 'unverification_reason',
            'created_at',
        ]
        read_only_fields = [
            'user_id', 'verified_at', 'verified_by_username',
            'unverified_at', 'unverified_by_username', 'created_at',
        ]