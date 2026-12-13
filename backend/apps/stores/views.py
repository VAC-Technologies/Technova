
from django.conf import settings as django_settings
from django.core.cache import cache
from django.db import IntegrityError, transaction
import logging
from django.db.models import Sum, F, Q, ProtectedError

logger = logging.getLogger('apps.stores')
from django.utils import timezone
from datetime import timedelta
from django.utils.text import slugify

from rest_framework import viewsets
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from config.pagination import paginated_or_list_response
from .cache_utils import invalidate_store_cache, public_product_cache_key, public_store_cache_key
from .models import Store, Membership, Category, Product, Order
from .serializers import StoreSerializer, StoreAssetSerializer, CategorySerializer, ProductSerializer, PublicProductSerializer


def store_for(user, slug, write=False):
    qs = Store.objects.filter(
        slug=slug,
        memberships__user=user
    )

    if write:
        qs = qs.filter(
            memberships__role__in=['owner', 'admin', 'editor']
        )

    return qs.first()


class StoreViewSet(viewsets.ModelViewSet):
    serializer_class = StoreSerializer
    lookup_value_regex = r'\d+'

    def get_queryset(self):
        return Store.objects.filter(
            memberships__user=self.request.user
        ).distinct().order_by('pk')

    def perform_create(self, serializer):
        requested_slug = serializer.validated_data.get('slug')
        base = slugify(requested_slug or serializer.validated_data['name'])[:70] or 'store'
        for suffix in range(1, 10000):
            candidate = base if suffix == 1 else f'{base[:70-len(str(suffix))-1]}-{suffix}'
            try:
                with transaction.atomic():
                    store = serializer.save(owner=self.request.user, slug=candidate)
                    Membership.objects.create(store=store, user=self.request.user, role='owner')
                return
            except IntegrityError:
                if Store.objects.filter(slug=candidate).exists():
                    continue
                raise
        raise IntegrityError('Could not allocate a unique store URL slug.')


@extend_schema(request=StoreAssetSerializer, responses={200: StoreSerializer, 400: OpenApiTypes.OBJECT, 404: OpenApiTypes.OBJECT})
@api_view(['PATCH', 'POST'])
def store_assets(request, pk):
    store = Store.objects.filter(
        pk=pk,
        memberships__user=request.user,
        memberships__role__in=['owner', 'admin', 'editor'],
    ).distinct().first()
    if not store:
        return Response({'detail': 'Store not found or access denied.'}, status=404)
    if not request.FILES:
        return Response({'detail': 'Upload a logo_image or banner_image file.'}, status=400)
    serializer = StoreAssetSerializer(store, data=request.data, partial=True)
    serializer.is_valid(raise_exception=True)
    try:
        serializer.save()
    except Exception as exc:
        logger.warning('Store asset upload failed (%s).', type(exc).__name__)
        return Response(
            {'detail': 'Could not store uploaded image. Check media storage configuration and retry.'},
            status=502,
        )
    return Response(StoreSerializer(store, context={'request': request}).data)


@extend_schema(
    methods=['GET'],
    parameters=[
        OpenApiParameter('page', OpenApiTypes.INT, OpenApiParameter.QUERY, required=False),
        OpenApiParameter('page_size', OpenApiTypes.INT, OpenApiParameter.QUERY, required=False),
    ],
    responses={200: CategorySerializer(many=True), 404: OpenApiTypes.OBJECT},
)
@extend_schema(methods=['POST'], request=CategorySerializer, responses={201: CategorySerializer, 400: OpenApiTypes.OBJECT, 404: OpenApiTypes.OBJECT})
@api_view(['GET', 'POST'])
def categories(request, slug):
    store = store_for(
        request.user,
        slug,
        write=request.method == 'POST'
    )

    if not store:
        return Response(
            {'detail': 'Store not found or access denied.'},
            status=404
        )

    if request.method == 'GET':
        return paginated_or_list_response(
            request,
            store.categories.order_by('pk'),
            CategorySerializer,
        )

    serializer = CategorySerializer(data=request.data, context={'store': store})
    serializer.is_valid(raise_exception=True)
    try:
        serializer.save(store=store)
    except IntegrityError:
        msg = 'A category with this name already exists in this store.'
        return Response({'detail': msg, 'name': msg}, status=400)

    return Response(serializer.data, status=201)


@extend_schema(
    request={'application/json': {'type': 'object', 'properties': {'categories': {'type': 'array', 'items': {'type': 'object', 'properties': {'name': {'type': 'string'}}}}}}},
    responses={201: OpenApiTypes.OBJECT, 400: OpenApiTypes.OBJECT, 404: OpenApiTypes.OBJECT},
)
@api_view(['POST'])
def bulk_categories(request, slug):
    """Create multiple categories for a store in one request."""
    store = store_for(request.user, slug, write=True)

    if not store:
        return Response(
            {'detail': 'Store not found or access denied.'},
            status=404
        )

    items = request.data.get('categories')

    if not isinstance(items, list) or not items:
        msg = 'Provide a non-empty list of categories.'
        return Response({'detail': msg, 'categories': [msg]}, status=400)

    # Validate every category before writing anything.
    names = [str(item.get('name', '')).strip().casefold() for item in items if isinstance(item, dict)]
    if len(names) != len(items):
        msg = 'Each category must be an object with a name.'
        return Response({'detail': msg, 'categories': msg}, status=400)
    if len(names) != len(set(names)):
        msg = 'Category names must be unique within the request.'
        return Response({'detail': msg, 'categories': msg}, status=400)
    existing = {name.casefold() for name in store.categories.values_list('name', flat=True)}
    if any(name in existing for name in names):
        msg = 'One or more categories already exist in this store.'
        return Response({'detail': msg, 'categories': msg}, status=400)
    serializer = CategorySerializer(data=items, many=True, context={'store': store})
    serializer.is_valid(raise_exception=True)

    try:
        with transaction.atomic():
            created = serializer.save(store=store)
    except IntegrityError:
        msg = 'A category with this name already exists in this store.'
        return Response({'detail': msg, 'categories': msg}, status=400)

    return Response(
        {
            'created': len(created),
            'categories': CategorySerializer(
                created,
                many=True
            ).data
        },
        status=201
    )


@extend_schema(
    methods=['GET'],
    operation_id='store_products_list',
    parameters=[
        OpenApiParameter('page', OpenApiTypes.INT, OpenApiParameter.QUERY, required=False),
        OpenApiParameter('page_size', OpenApiTypes.INT, OpenApiParameter.QUERY, required=False),
    ],
    responses={200: ProductSerializer(many=True), 404: OpenApiTypes.OBJECT},
)
@extend_schema(methods=['POST'], request=ProductSerializer, responses={201: ProductSerializer, 400: OpenApiTypes.OBJECT, 404: OpenApiTypes.OBJECT})
@api_view(['GET', 'POST'])
def products(request, slug):
    store = store_for(
        request.user,
        slug,
        write=request.method == 'POST'
    )

    if not store:
        return Response(
            {'detail': 'Store not found or access denied.'},
            status=404
        )

    if request.method == 'GET':
        return paginated_or_list_response(
            request,
            store.products.order_by('pk'),
            ProductSerializer,
            context={'store': store},
        )

    serializer = ProductSerializer(
        data=request.data,
        context={'store': store}
    )
    serializer.is_valid(raise_exception=True)
    try:
        serializer.save(store=store)
    except IntegrityError:
        msg = 'A product with this SKU already exists in this store.'
        return Response({'detail': msg, 'sku': msg}, status=400)

    return Response(serializer.data, status=201)


@extend_schema(methods=['GET'], operation_id='store_products_detail', responses={200: ProductSerializer, 404: OpenApiTypes.OBJECT})
@extend_schema(methods=['PATCH'], request=ProductSerializer, responses={200: ProductSerializer, 400: OpenApiTypes.OBJECT, 404: OpenApiTypes.OBJECT})
@extend_schema(methods=['DELETE'], responses={204: None, 404: OpenApiTypes.OBJECT, 409: OpenApiTypes.OBJECT})
@api_view(['GET', 'PATCH', 'DELETE'])
def product_detail(request, slug, pk):
    store = store_for(
        request.user,
        slug,
        write=request.method != 'GET'
    )

    product = (
        Product.objects.filter(store=store, pk=pk).first()
        if store else None
    )

    if not product:
        return Response(
            {'detail': 'Product not found.'},
            status=404
        )

    if request.method == 'GET':
        return Response(
            ProductSerializer(
                product,
                context={'store': store}
            ).data
        )

    if request.method == 'DELETE':
        try:
            product.delete()
            logger.info("Product '%s' (ID %s) deleted from store '%s'.", product.name, product.id, store.slug)
            return Response(status=204)
        except ProtectedError:
            logger.warning(
                "Attempted deletion of product '%s' (ID %s) blocked: product is referenced in historical orders.",
                product.name,
                product.id
            )
            return Response(
                {
                    'detail': 'Cannot delete product because it is referenced in existing orders. Consider deactivating it instead.'
                },
                status=409
            )

    serializer = ProductSerializer(
        product,
        data=request.data,
        partial=True,
        context={'store': store}
    )
    serializer.is_valid(raise_exception=True)
    try:
        serializer.save()
    except IntegrityError:
        msg = 'A product with this SKU already exists in this store.'
        return Response({'detail': msg, 'sku': msg}, status=400)

    return Response(serializer.data)


@extend_schema(methods=['GET'], responses={200: OpenApiTypes.OBJECT, 404: OpenApiTypes.OBJECT})
@extend_schema(methods=['PATCH'], request=OpenApiTypes.OBJECT, responses={200: OpenApiTypes.OBJECT, 400: OpenApiTypes.OBJECT, 404: OpenApiTypes.OBJECT})
@api_view(['GET', 'PATCH'])
def theme(request, slug):
    store = store_for(
        request.user,
        slug,
        write=request.method == 'PATCH'
    )

    if not store:
        return Response(
            {'detail': 'Store not found or access denied.'},
            status=404
        )

    themes = [
        value
        for value, _ in Store._meta.get_field('theme').choices
    ]

    if request.method == 'GET':
        return Response({
            'themes': themes,
            'selected': store.theme,
            'settings': store.theme_settings
        })

    selected_theme = request.data.get('theme', store.theme)
    settings = request.data.get(
        'theme_settings',
        store.theme_settings
    )

    if selected_theme not in themes or not isinstance(settings, dict):
        return Response(
            {'detail': 'Invalid theme or settings.'},
            status=400
        )

    store.theme = selected_theme
    store.theme_settings = settings
    store.save()

    return Response({
        'theme': selected_theme,
        'theme_settings': settings
    })


@extend_schema(methods=['POST'], request=OpenApiTypes.OBJECT, responses={200: OpenApiTypes.OBJECT, 400: OpenApiTypes.OBJECT, 404: OpenApiTypes.OBJECT})
@extend_schema(methods=['DELETE'], responses={200: OpenApiTypes.OBJECT, 404: OpenApiTypes.OBJECT})
@api_view(['POST', 'DELETE'])
def publish(request, slug):
    store = store_for(request.user, slug, write=True)

    if not store:
        return Response(
            {'detail': 'Store not found or access denied.'},
            status=404
        )

    if request.method == 'DELETE':
        target_published = False
    elif 'is_published' in request.data:
        raw_val = request.data.get('is_published')
        if not isinstance(raw_val, bool):
            return Response({'detail': 'is_published must be true or false.'}, status=400)
        target_published = raw_val
    else:
        target_published = True

    store.is_published = target_published
    store.save(update_fields=['is_published', 'updated_at'])
    invalidate_store_cache(store.slug)

    return Response({
        'slug': store.slug,
        'url_path': '/store/' + store.slug,
        'is_published': target_published
    })


@extend_schema(responses={200: OpenApiTypes.OBJECT, 404: OpenApiTypes.OBJECT})
@api_view(['GET'])
def analytics(request, slug):
    store = store_for(request.user, slug)

    if not store:
        return Response(
            {'detail': 'Store not found or access denied.'},
            status=404
        )

    recent = store.orders.filter(
        is_demo=False,
        created_at__gte=timezone.now() - timedelta(days=30)
    )

    return Response({
        'period_days': 30,
        'revenue': str(
            recent.exclude(status='cancelled')
            .aggregate(value=Sum('total'))['value'] or 0
        ),
        'orders': recent.count(),
        'pending_orders': recent.filter(status=Order.Status.PLACED).count(),
        'low_stock': list(
            store.products.filter(
                is_demo=False,
                stock__lte=F('low_stock_threshold')
            ).values('id', 'name', 'stock')
        )
    })


@extend_schema(responses={200: OpenApiTypes.OBJECT, 404: OpenApiTypes.OBJECT})
@api_view(['GET'])
@authentication_classes([])
@permission_classes([AllowAny])
def public_store(request, slug):
    cache_key = public_store_cache_key(slug, request)
    cached = cache.get(cache_key)
    if cached is not None:
        return Response(cached, headers={'X-Cache': 'HIT', 'Cache-Control': 'no-cache'})

    store = Store.objects.filter(
        slug=slug,
        is_published=True
    ).first()

    if not store:
        return Response(
            {'detail': 'Store not found.'},
            status=404
        )

    payload = {
        'name': store.name,
        'slug': store.slug,
        'logo': store.logo,
        'banner_url': store.banner_url,
        'contact_email': store.contact_email,
        'phone': store.phone,
        'business_info': store.business_info,
        'theme': store.theme,
        'theme_settings': store.theme_settings,
        'logo_image': request.build_absolute_uri(store.logo_image.url) if store.logo_image else '',
        'banner_image': request.build_absolute_uri(store.banner_image.url) if store.banner_image else '',
        'categories': CategorySerializer(store.categories.filter(is_demo=False).order_by('pk'), many=True).data,
        'products': PublicProductSerializer(
            store.products.filter(is_active=True, is_demo=False).filter(
                Q(category__isnull=True) | Q(category__is_demo=False)
            ).order_by('pk'),
            many=True,
            context={'store': store}
        ).data
    }
    cache.set(cache_key, payload, timeout=django_settings.PUBLIC_CACHE_TTL)
    return Response(payload, headers={'X-Cache': 'MISS', 'Cache-Control': 'no-cache'})


@extend_schema(responses={200: PublicProductSerializer, 404: OpenApiTypes.OBJECT})
@api_view(['GET'])
@authentication_classes([])
@permission_classes([AllowAny])
def public_product(request, slug, pk):
    cache_key = public_product_cache_key(slug, pk)
    cached = cache.get(cache_key)
    if cached is not None:
        return Response(cached, headers={'X-Cache': 'HIT', 'Cache-Control': 'no-cache'})

    store = Store.objects.filter(slug=slug, is_published=True).first()
    product = Product.objects.filter(store=store, pk=pk, is_active=True, is_demo=False).first() if store else None
    if not product:
        return Response({'detail': 'Product not found.'}, status=404)
    if product.category_id and product.category.is_demo:
        return Response({'detail': 'Product not found.'}, status=404)
    payload = PublicProductSerializer(product, context={'store': store}).data
    cache.set(cache_key, payload, timeout=django_settings.PUBLIC_CACHE_TTL)
    return Response(payload, headers={'X-Cache': 'MISS', 'Cache-Control': 'no-cache'})
