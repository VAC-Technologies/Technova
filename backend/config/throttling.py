"""Stateless, cache-backed DRF throttling with trusted-proxy client IP extraction."""

import ipaddress
from django.conf import settings
from rest_framework.throttling import ScopedRateThrottle


def _parse_networks(cidrs):
    networks = []
    for raw in cidrs or ():
        text = str(raw).strip()
        if not text:
            continue
        try:
            networks.append(ipaddress.ip_network(text, strict=False))
        except ValueError:
            continue
    return networks


def extract_client_ip(request) -> str:
    """Resolve real client IP without trusting spoofable headers from untrusted peers."""
    remote_addr = (request.META.get('REMOTE_ADDR') or '').strip()
    try:
        remote_ip = ipaddress.ip_address(remote_addr)
    except ValueError:
        remote_ip = None

    trusted_nets = _parse_networks(getattr(settings, 'TRUSTED_PROXY_CIDRS', ()))
    is_trusted_proxy = remote_ip is not None and any(remote_ip in net for net in trusted_nets)

    if not is_trusted_proxy:
        return remote_addr or 'unknown'

    proxy_count = max(1, int(getattr(settings, 'TRUSTED_PROXY_COUNT', 1)))
    xff = request.META.get('HTTP_X_FORWARDED_FOR', '')
    if xff:
        parts = [part.strip() for part in xff.split(',') if part.strip()]
        if parts:
            idx = max(0, len(parts) - proxy_count)
            candidate = parts[idx]
            try:
                return str(ipaddress.ip_address(candidate))
            except ValueError:
                pass

    return remote_addr or 'unknown'


class TrustedProxyScopedRateThrottle(ScopedRateThrottle):
    """Scoped rate limiter using Django's shared cache and spoof-resistant client IPs."""

    def get_ident(self, request):
        return extract_client_ip(request)
