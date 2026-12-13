import logging

import httpx
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework.decorators import api_view, throttle_classes
from rest_framework.response import Response
from config.throttling import TrustedProxyScopedRateThrottle
from django.conf import settings
from .models import Store
from .assistant_service import GroqAPIError, inventory_facts, answer_inventory_question

logger = logging.getLogger(__name__)


@extend_schema(
    request={'application/json': {'type': 'object', 'properties': {'store_slug': {'type': 'string'}, 'question': {'type': 'string'}}, 'required': ['store_slug', 'question']}},
    responses={200: OpenApiTypes.OBJECT, 400: OpenApiTypes.OBJECT, 404: OpenApiTypes.OBJECT, 429: OpenApiTypes.OBJECT, 503: OpenApiTypes.OBJECT},
)
@api_view(['POST'])
@throttle_classes([TrustedProxyScopedRateThrottle])
def ai_chat(request):
    question = request.data.get('question')
    slug = request.data.get('store_slug')
    if not isinstance(question, str) or not question.strip() or len(question) > 500:
        return Response({'detail': 'Question must contain 1 to 500 characters.'}, status=400)
    if not isinstance(slug, str) or len(slug) > 80:
        return Response({'detail': 'A valid store_slug is required.'}, status=400)
    store = Store.objects.filter(
        slug=slug, memberships__user=request.user
    ).distinct().first()
    if not store:
        return Response({'detail': 'Store not found or access denied.'}, status=404)
    if not settings.GROQ_API_KEY or not settings.GROQ_MODEL:
        return Response({'detail': 'AI assistant is not configured.'}, status=503)
    facts = inventory_facts(store)
    try:
        answer = answer_inventory_question(question.strip(), facts)
    except RuntimeError as exc:
        reason = str(exc)
        if reason == 'assistant_not_configured':
            return Response({'detail': 'AI assistant is not configured.'}, status=503)
        if reason == 'assistant_prompt_too_large':
            return Response(
                {'detail': 'Store summary exceeds the AI model token limit. Ask a more specific question.'},
                status=413,
            )
        if reason in ('assistant_empty_response', 'assistant_truncated_empty'):
            return Response(
                {'detail': 'AI service returned an empty answer. Retry or ask a shorter question.'},
                status=502,
            )
        return Response({'detail': 'AI service returned no usable answer.'}, status=502)
    except GroqAPIError as exc:
        code = exc.status_code
        logger.warning('Groq API request failed (status=%s).', code)
        if code == 429:
            return Response({'detail': 'AI service is rate limited. Retry shortly.'}, status=429)
        if code == 504:
            return Response(
                {'detail': 'Groq accepted the request but exceeded its response deadline. Retry shortly.'},
                status=504,
            )
        if code in (401, 403, 404):
            return Response({'detail': 'Configured AI model or credentials are unavailable.'}, status=503)
        if code in (400, 413):
            return Response({'detail': 'AI service rejected the request size or format.'}, status=502)
        return Response({'detail': 'AI service is temporarily unavailable.'}, status=502)
    except httpx.TimeoutException as exc:
        logger.warning('Groq API request timed out (%s).', type(exc).__name__)
        return Response({'detail': 'Groq did not respond before the 15 second timeout. Retry shortly.'}, status=504)
    except httpx.ConnectError as exc:
        logger.warning('Groq API connection failed (%s).', type(exc).__name__)
        return Response(
            {'detail': 'The Django server could not connect to Groq. Check outbound network access and proxy/firewall settings.'},
            status=502,
        )
    except Exception as exc:
        # Log only the exception class. Provider exception text can include request
        # details, so never write it (or prompt/store data) to server logs.
        logger.error('Unexpected Groq assistant failure (%s).', type(exc).__name__)
        return Response({'detail': 'AI service is temporarily unavailable.'}, status=502)
    return Response({'answer': answer, 'store_slug': store.slug, 'evidence': facts})


ai_chat.throttle_scope = 'ai_chat'
if hasattr(ai_chat, 'cls'):
    ai_chat.cls.throttle_scope = 'ai_chat'
