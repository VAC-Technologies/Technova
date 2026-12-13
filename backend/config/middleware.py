"""Stateless middleware identifying which application replica handled a response."""

import os
import socket
from django.conf import settings


class ReplicaHeaderMiddleware:
    """Attach X-Replica-Id on every response for load-balancer verification."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        replica_id = getattr(settings, 'REPLICA_ID', '') or os.getenv('REPLICA_ID', '').strip() or socket.gethostname()
        response['X-Replica-Id'] = replica_id
        return response
