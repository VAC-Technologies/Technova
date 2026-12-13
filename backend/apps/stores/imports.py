import csv
import io
import re
from decimal import Decimal, InvalidOperation

from openpyxl import load_workbook
from rest_framework.exceptions import ValidationError

from .models import Category
from .serializers import ProductSerializer

MAX_UPLOAD_BYTES = 10 * 1024 * 1024
REQUIRED_FIELDS = ('name', 'price', 'stock', 'category')
OPTIONAL_FIELDS = ('sku', 'description', 'image_url')
ALL_IMPORT_FIELDS = REQUIRED_FIELDS + OPTIONAL_FIELDS

FIELD_ALIASES = {
    'name': {'name', 'product', 'product_name', 'item', 'item_name', 'title', 'product_title', 'sweet_name', 'goods'},
    'price': {'price', 'unit_price', 'selling_price', 'sale_price', 'rate', 'rate_inr', 'mrp', 'amount', 'cost'},
    'stock': {'stock', 'qty', 'quantity', 'available', 'available_stock', 'inventory', 'units', 'count', 'stock_qty'},
    'category': {'category', 'category_name', 'cat', 'type', 'product_type', 'group', 'department', 'section'},
    'sku': {'sku', 'item_code', 'product_code', 'code', 'barcode'},
    'description': {'description', 'desc', 'details', 'summary', 'notes', 'product_description'},
    'image_url': {'image_url', 'image', 'img', 'img_url', 'photo', 'photo_url', 'picture', 'picture_url'},
}

FIELD_KEYWORDS = {
    'price': ('price', 'rate', 'mrp', 'cost', 'amount'),
    'stock': ('stock', 'qty', 'quantity', 'inventory', 'units'),
    'category': ('category', 'group', 'type', 'department'),
    'sku': ('sku', 'barcode', 'code'),
    'image_url': ('image', 'photo', 'picture', 'img'),
    'description': ('desc', 'detail', 'note', 'summary'),
    'name': ('name', 'title', 'product', 'item'),
}


def _normalize_header(value):
    text = str(value or '').strip().lower()
    text = re.sub(r'[^a-z0-9]+', '_', text).strip('_')
    return text


def suggest_column_mapping(headers, explicit_mapping=None):
    mapping = {field: '' for field in ALL_IMPORT_FIELDS}
    used_headers = set()

    if isinstance(explicit_mapping, dict):
        header_lookup = {h: h for h in headers}
        header_lower = {h.lower(): h for h in headers}
        for field in ALL_IMPORT_FIELDS:
            raw_choice = str(explicit_mapping.get(field) or '').strip()
            if not raw_choice:
                continue
            matched = header_lookup.get(raw_choice) or header_lower.get(raw_choice.lower())
            if matched:
                mapping[field] = matched
                used_headers.add(matched)
        return mapping

    normalized = [(header, _normalize_header(header)) for header in headers]

    # Pass 1: exact alias matches
    for field in ALL_IMPORT_FIELDS:
        aliases = FIELD_ALIASES[field]
        for header, norm in normalized:
            if header in used_headers:
                continue
            if norm in aliases:
                mapping[field] = header
                used_headers.add(header)
                break

    # Pass 2: keyword substring fallback for remaining unmapped fields
    for field in ALL_IMPORT_FIELDS:
        if mapping[field]:
            continue
        keywords = FIELD_KEYWORDS[field]
        for header, norm in normalized:
            if header in used_headers:
                continue
            if any(kw in norm for kw in keywords):
                mapping[field] = header
                used_headers.add(header)
                break

    return mapping


def _plain_serializer_error(field, messages):
    joined = '; '.join(str(m) for m in messages)
    if field == 'image_url':
        return 'The image link must start with https:// or http:// (or leave it blank).'
    if field == 'name':
        return 'Product name must be 1 to 180 characters long.'
    if field == 'price':
        return 'The price must be a number greater than 0.'
    if field == 'stock':
        return 'The stock count must be a whole number of 0 or more.'
    return f'{field}: {joined}'


def read_rows(upload):
    if upload.size > MAX_UPLOAD_BYTES:
        raise ValidationError({'file': 'File must be 10 MB or smaller.'})
    name = upload.name.lower()
    if name.endswith('.csv'):
        try:
            return list(csv.reader(io.StringIO(upload.read().decode('utf-8-sig'))))
        except (UnicodeDecodeError, csv.Error):
            raise ValidationError({'file': 'CSV must be valid UTF-8.'})
    if name.endswith('.xlsx'):
        try:
            workbook = load_workbook(upload, read_only=True, data_only=True, keep_links=False)
            try:
                return [list(row) for row in workbook.active.iter_rows(values_only=True)]
            finally:
                workbook.close()
        except Exception:
            raise ValidationError({'file': 'Could not read this XLSX workbook.'})
    raise ValidationError({'file': 'Only CSV and XLSX files are supported. XLSM is not accepted.'})


def validate_import(upload, store, *, explicit_mapping=None, create_missing_categories=False):
    rows = read_rows(upload)
    if not rows or not any(str(value or '').strip() for value in rows[0]):
        return {
            'valid': [],
            'errors': [{'row': 1, 'sku': '', 'errors': ['The uploaded file is empty; include a header row in row 1.']}],
            'preview': [],
            'headers': [],
            'column_mapping': {field: '' for field in ALL_IMPORT_FIELDS},
            'missing_categories': [],
        }

    headers = [str(value or '').strip() for value in rows[0]]
    non_empty_headers = [h for h in headers if h]
    header_issues = []
    if len(non_empty_headers) != len(set(h.lower() for h in non_empty_headers)):
        header_issues.append('Column headers in row 1 must have unique names.')

    column_mapping = suggest_column_mapping(non_empty_headers, explicit_mapping=explicit_mapping)
    chosen_headers = [col for col in column_mapping.values() if col]
    if len(chosen_headers) != len(set(chosen_headers)):
        header_issues.append('Each target field must be matched to a different column.')

    missing_fields = [field for field in REQUIRED_FIELDS if not column_mapping.get(field)]
    if missing_fields:
        header_issues.append(
            f'Please match all required columns ({", ".join(missing_fields)}) to columns in your file.'
        )

    if header_issues:
        return {
            'valid': [],
            'errors': [{'row': 1, 'sku': '', 'errors': header_issues}],
            'preview': [],
            'headers': non_empty_headers,
            'column_mapping': column_mapping,
            'missing_categories': [],
        }

    header_index = {header: idx for idx, header in enumerate(headers) if header}
    indexes = {
        field: header_index[col_name]
        for field, col_name in column_mapping.items()
        if col_name and col_name in header_index
    }

    if not any(any(value not in (None, '') for value in row) for row in rows[1:]):
        return {
            'valid': [],
            'errors': [{'row': 1, 'sku': '', 'errors': ['No product data rows were found below the header row.']}],
            'preview': [],
            'headers': non_empty_headers,
            'column_mapping': column_mapping,
            'missing_categories': [],
        }

    valid, errors, preview = [], [], []
    categories = {category.name.casefold(): category for category in Category.objects.filter(store=store)}
    missing_categories_map = {}
    existing_skus = {sku.casefold() for sku in store.products.exclude(sku__isnull=True).exclude(sku='').values_list('sku', flat=True)}
    seen_skus = set()

    for row_number, row in enumerate(rows[1:], start=2):
        if not any(value not in (None, '') for value in row):
            continue
        raw = {field: (row[index] if index < len(row) else None) for field, index in indexes.items()}
        name = str(raw.get('name') or '').strip()
        sku = str(raw.get('sku') or '').strip()
        issues = []
        if not name:
            issues.append('Product name is missing.')
        elif len(name) > 180:
            issues.append('Product name must be 180 characters or fewer.')
        try:
            raw_price = str(raw.get('price') if raw.get('price') is not None else '').strip()
            if raw_price.startswith('₹') or raw_price.startswith('$'):
                raw_price = raw_price[1:].strip()
            raw_price = raw_price.replace(',', '')
            price = Decimal(raw_price)
            if not price.is_finite() or price <= 0:
                raise InvalidOperation
        except (InvalidOperation, ValueError):
            price = None
            issues.append('The price must be a number greater than 0.')
        try:
            stock_value = Decimal(str(raw.get('stock') if raw.get('stock') is not None else '').strip())
            if not stock_value.is_finite() or stock_value < 0 or stock_value != stock_value.to_integral_value():
                raise InvalidOperation
            stock = int(stock_value)
        except (InvalidOperation, ValueError):
            stock = None
            issues.append('The stock count must be a whole number of 0 or more.')
        if sku and (sku.casefold() in existing_skus or sku.casefold() in seen_skus):
            issues.append('This SKU already exists in your store or earlier in this file.')

        category_name = str(raw.get('category') or '').strip()
        category = categories.get(category_name.casefold()) if category_name else None
        if not category_name:
            issues.append('The category name is missing for this row.')
        elif not category:
            missing_categories_map.setdefault(category_name.casefold(), category_name)
            if not create_missing_categories:
                issues.append(f'The category "{category_name}" does not exist in this store yet.')

        image_url = str(raw.get('image_url') or '').strip()
        item = {
            'name': name,
            'sku': sku or None,
            'description': str(raw.get('description') or '').strip()[:5000],
            'price': price,
            'stock': stock,
            'category': category.pk if category else None,
            'category_name': category.name if category else category_name,
            'image_url': image_url,
        }
        if not issues:
            serializer_item = {k: v for k, v in item.items() if k != 'category_name'}
            serializer = ProductSerializer(data=serializer_item, context={'store': store})
            if not serializer.is_valid():
                issues.extend(_plain_serializer_error(field, messages) for field, messages in serializer.errors.items())
        if issues:
            errors.append({'row': row_number, 'sku': sku, 'errors': issues})
            continue
        if sku:
            seen_skus.add(sku.casefold())
        valid.append(item)
        if len(preview) < 20:
            preview.append({
                'name': item['name'],
                'sku': item['sku'],
                'description': item['description'],
                'price': str(price),
                'stock': item['stock'],
                'category': item['category'],
                'category_name': item['category_name'],
                'image_url': item['image_url'],
            })
    return {
        'valid': valid,
        'errors': errors,
        'preview': preview,
        'headers': non_empty_headers,
        'column_mapping': column_mapping,
        'missing_categories': list(missing_categories_map.values()),
    }
