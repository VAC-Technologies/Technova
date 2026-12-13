"""Invalidate a store's public storefront cache whenever store/catalog models mutate."""

from django.db.models.signals import post_delete, post_save, pre_save
from django.dispatch import receiver

from .cache_utils import invalidate_store_cache
from .models import Category, Product, Store


@receiver(pre_save, sender=Store)
def capture_previous_store_slug(sender, instance, **kwargs):
    if instance.pk:
        instance._previous_slug = (
            Store.objects.filter(pk=instance.pk).values_list('slug', flat=True).first()
        )
    else:
        instance._previous_slug = None


@receiver(post_save, sender=Store)
@receiver(post_delete, sender=Store)
def invalidate_on_store_change(sender, instance, **kwargs):
    prev = getattr(instance, '_previous_slug', None)
    if prev and prev != instance.slug:
        invalidate_store_cache(prev)
    invalidate_store_cache(instance.slug)


@receiver(post_save, sender=Category)
@receiver(post_delete, sender=Category)
def invalidate_on_category_change(sender, instance, **kwargs):
    slug = Store.objects.filter(pk=instance.store_id).values_list('slug', flat=True).first()
    if slug:
        invalidate_store_cache(slug)


@receiver(post_save, sender=Product)
@receiver(post_delete, sender=Product)
def invalidate_on_product_change(sender, instance, **kwargs):
    slug = Store.objects.filter(pk=instance.store_id).values_list('slug', flat=True).first()
    if slug:
        invalidate_store_cache(slug)
