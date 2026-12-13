from io import BytesIO
import json
from django.db import IntegrityError, transaction
from django.http import HttpResponse
from openpyxl import Workbook
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.decorators import api_view, parser_classes
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.response import Response

from .imports import validate_import
from .models import Category, Product, Store
from .serializers import CategorySerializer, ProductSerializer


class ProductImportWriteError(Exception):
    def __init__(self, row):
        self.row = row


@extend_schema(
    request={'multipart/form-data': {'type': 'object', 'properties': {'file': {'type': 'string', 'format': 'binary'}, 'commit': {'type': 'boolean'}, 'column_mapping': {'type': 'string'}, 'create_missing_categories': {'type': 'boolean'}}}},
    responses={200: OpenApiTypes.OBJECT, 207: OpenApiTypes.OBJECT, 400: OpenApiTypes.OBJECT, 404: OpenApiTypes.OBJECT, 409: OpenApiTypes.OBJECT},
)
@api_view(['POST'])
@parser_classes([MultiPartParser, FormParser])
def import_products(request, slug):
    # Resolve the slug only through a writable membership for the authenticated user.
    store = Store.objects.filter(
        slug=slug,
        memberships__user=request.user,
        memberships__role__in=['owner', 'admin', 'editor'],
    ).distinct().first()
    if not store:
        return Response({'detail': 'Store not found or access denied.'}, status=404)

    upload = request.FILES.get('file')
    if not upload:
        msg = 'Upload a CSV or XLSX file.'
        return Response({'detail': msg, 'file': msg}, status=400)

    raw_mapping = request.data.get('column_mapping')
    explicit_mapping = None
    if raw_mapping not in (None, ''):
        try:
            explicit_mapping = json.loads(raw_mapping) if isinstance(raw_mapping, str) else raw_mapping
            if not isinstance(explicit_mapping, dict):
                raise ValueError
        except (ValueError, TypeError):
            return Response({'detail': 'column_mapping must be a valid JSON object.'}, status=400)

    create_missing = str(request.data.get('create_missing_categories', 'false')).lower() in ('true', '1', 'yes')
    commit = str(request.data.get('commit', 'false')).lower() in ('true', '1', 'yes')

    try:
        parsed = validate_import(
            upload,
            store,
            explicit_mapping=explicit_mapping,
            create_missing_categories=create_missing,
        )
    except serializers.ValidationError as exc:
        return Response({'detail': exc.detail}, status=400)
    except Exception:
        return Response({'detail': 'Could not validate the uploaded file.'}, status=400)

    valid = parsed['valid']
    errors = parsed['errors']
    preview = parsed['preview']
    headers = parsed['headers']
    column_mapping = parsed['column_mapping']
    missing_categories = parsed['missing_categories']

    created = []
    created_categories = []
    if commit and valid:
        try:
            # Treat the accepted rows (and any confirmed missing categories) as one unit.
            # A write/constraint failure rolls everything back, leaving the store unchanged.
            with transaction.atomic():
                category_map = {c.name.casefold(): c for c in Category.objects.filter(store=store)}
                if create_missing:
                    for cat_name in missing_categories:
                        key = cat_name.casefold()
                        if key not in category_map:
                            cat = Category.objects.create(store=store, name=cat_name)
                            category_map[key] = cat
                            created_categories.append(cat)

                for row_number, values in enumerate(valid, start=2):
                    try:
                        cat_id = values.get('category')
                        if not cat_id:
                            cat_obj = category_map.get(str(values.get('category_name') or '').casefold())
                            cat_id = cat_obj.pk if cat_obj else None
                        payload = {k: v for k, v in values.items() if k != 'category_name'}
                        payload['category'] = cat_id
                        serializer = ProductSerializer(data=payload, context={'store': store})
                        serializer.is_valid(raise_exception=True)
                        created.append(serializer.save(store=store))
                    except (IntegrityError, serializers.ValidationError) as exc:
                        raise ProductImportWriteError(row_number) from exc
        except ProductImportWriteError as exc:
            return Response({
                'detail': 'No products were imported because a row failed during database save.',
                'successful_rows': 0,
                'errors': [{'row': exc.row, 'sku': valid[exc.row - 2].get('sku'), 'errors': ['A duplicate or invalid product prevented saving this row.']}],
            }, status=409)

    return Response({
        'preview_only': not commit,
        'total_validated': len(valid) + len(errors),
        'successful_rows': len(created),
        'valid_rows': len(valid),
        'failed_rows': len(errors),
        'errors': errors,
        'preview': preview,
        'headers': headers,
        'column_mapping': column_mapping,
        'missing_categories': missing_categories,
        'created_categories': CategorySerializer(created_categories, many=True).data if commit else [],
        'products': ProductSerializer(created, many=True, context={'store': store}).data if commit else [],
    }, status=200 if not errors else 207)


@extend_schema(responses={(200, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'): OpenApiTypes.BINARY, 404: OpenApiTypes.OBJECT})
@api_view(['GET'])
def product_import_template(request, slug):
    store = Store.objects.filter(
        slug=slug,
        memberships__user=request.user,
        memberships__role__in=['owner', 'admin', 'editor'],
    ).distinct().first()
    if not store:
        return Response({'detail': 'Store not found or access denied.'}, status=404)

    category = store.categories.order_by('name').values_list('name', flat=True).first() or 'REPLACE_WITH_EXISTING_CATEGORY'
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = 'Products'
    sheet.append(['name', 'price', 'stock', 'category', 'sku', 'description', 'image_url'])
    sheet.append(['Sample Green Tea', 199.00, 10, category, '', 'Loose leaf green tea', ''])
    sheet.append(['Sample Herbal Tea', 149.00, 8, category, '', 'Caffeine-free herbal blend', ''])
    sheet.freeze_panes = 'A2'
    sheet.auto_filter.ref = sheet.dimensions
    for column, width in {'A': 28, 'B': 12, 'C': 12, 'D': 24, 'E': 18, 'F': 34, 'G': 40}.items():
        sheet.column_dimensions[column].width = width
    output = BytesIO()
    workbook.save(output)
    response = HttpResponse(
        output.getvalue(),
        content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    )
    response['Content-Disposition'] = 'attachment; filename="smartstore-products-template.xlsx"'
    return response
