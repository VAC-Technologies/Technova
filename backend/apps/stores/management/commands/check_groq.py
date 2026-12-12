from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
import httpx

GROQ_MODELS_URL = 'https://api.groq.com/openai/v1/models'


class Command(BaseCommand):
    help = 'Check that the configured Groq model is available to the configured API key.'

    def handle(self, *args, **options):
        if not settings.GROQ_API_KEY or not settings.GROQ_MODEL:
            raise CommandError('GROQ_API_KEY or GROQ_MODEL is not configured.')
        try:
            response = httpx.get(
                GROQ_MODELS_URL,
                headers={'Authorization': f'Bearer {settings.GROQ_API_KEY}'},
                timeout=15.0,
            )
            response.raise_for_status()
            payload = response.json()
            models = payload.get('data') or []
            available = any(
                isinstance(model, dict) and model.get('id') == settings.GROQ_MODEL
                for model in models
            )
            if not available:
                raise CommandError('Configured Groq model is not listed for this API key.')
            self.stdout.write(self.style.SUCCESS('Configured Groq model is available for chat completions.'))
        except CommandError:
            raise
        except Exception as exc:
            raise CommandError(f'Groq model check failed ({type(exc).__name__}); credentials were not displayed.') from None
