"""Consistent REST exception formatting for the Technova API."""

from rest_framework.views import exception_handler


def _first_detail_message(data):
    """Extract a concise human-readable error message from DRF error payloads."""
    if isinstance(data, dict):
        if isinstance(data.get('detail'), str):
            return data['detail']
        for key, value in data.items():
            msg = _first_detail_message(value)
            if msg:
                if key in ('detail', 'non_field_errors'):
                    return msg
                return f'{key}: {msg}'
    elif isinstance(data, list) and data:
        return _first_detail_message(data[0])
    elif data is not None:
        return str(data)
    return 'Request failed.'


def api_exception_handler(exc, context):
    """Wrap DRF exceptions so every error includes 'detail', 'status_code', and 'code'."""
    response = exception_handler(exc, context)
    if response is None:
        return None

    raw = response.data
    code = getattr(exc, 'default_code', 'error')

    if isinstance(raw, dict):
        payload = dict(raw)
        payload.setdefault('detail', _first_detail_message(raw))
    elif isinstance(raw, list):
        payload = {
            'detail': _first_detail_message(raw),
            'errors': raw,
        }
    else:
        payload = {'detail': str(raw)}

    payload['status_code'] = response.status_code
    payload.setdefault('code', str(code))
    response.data = payload
    return response
