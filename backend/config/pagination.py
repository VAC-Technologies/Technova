"""Opt-in pagination helpers that preserve unpaginated array responses for existing clients."""

from rest_framework.exceptions import ValidationError
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response


class OptionalPageNumberPagination(PageNumberPagination):
    """Page-number pagination supporting caller-controlled page_size up to 100."""

    page_size = 25
    page_size_query_param = 'page_size'
    max_page_size = 100

    def get_page_size(self, request):
        if self.page_size_query_param and self.page_size_query_param in request.query_params:
            raw = request.query_params[self.page_size_query_param]
            try:
                size = int(raw)
            except (TypeError, ValueError):
                raise ValidationError({'page_size': ['page_size must be a positive integer.']})
            if size < 1:
                raise ValidationError({'page_size': ['page_size must be a positive integer.']})
            return min(size, self.max_page_size)
        return self.page_size


def paginated_or_list_response(request, queryset, serializer_class, *, context=None):
    """Return DRF paginated JSON when ?page or ?page_size is supplied, else a flat array."""
    ser_context = context or {}
    if 'page' in request.query_params or 'page_size' in request.query_params:
        paginator = OptionalPageNumberPagination()
        page = paginator.paginate_queryset(queryset, request)
        serializer = serializer_class(page, many=True, context=ser_context)
        return paginator.get_paginated_response(serializer.data)
    serializer = serializer_class(queryset, many=True, context=ser_context)
    return Response(serializer.data)
