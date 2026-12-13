"""Store-scoped public cache keys and invalidation helpers."""

import hashlib
from django.core.cache import cache
from django.db import transaction


def store_version_key(slug: str) -> str:
    return f'public_store_v:{slug}'


def get_store_cache_version(slug: str) -> int:
    key = store_version_key(slug)
    version = cache.get(key)
    if version is None:
        cache.add(key, 1, timeout=None)
        version = cache.get(key)
    return int(version or 1)


def _bump_version_now(slug: str) -> None:
    if not slug:
        return
    key = store_version_key(slug)
    try:
        cache.incr(key)
    except ValueError:
        cache.set(key, 2, timeout=None)


def invalidate_store_cache(slug: str) -> None:
    """Immediately advance a store's public cache version, plus on DB commit."""
    if not slug:
        return
    _bump_version_now(slug)
    conn = transaction.get_connection()
    if conn.in_atomic_block:
        transaction.on_commit(lambda s=slug: _bump_version_now(s))


def public_store_cache_key(slug: str, request) -> str:
    origin = f'{request.scheme}://{request.get_host()}'
    origin_hash = hashlib.sha256(origin.encode('utf-8')).hexdigest()[:12]
    version = get_store_cache_version(slug)
    return f'pub_store:{slug}:v{version}:{origin_hash}'


def public_product_cache_key(slug: str, pk: int) -> str:
    version = get_store_cache_version(slug)
    return f'pub_prod:{slug}:v{version}:p{pk}'
