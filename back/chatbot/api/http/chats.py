"""Чаты: список, архив, заголовок."""

import ipaddress

from django.db.models import Count
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from ..models import Chat
from ..serializers import ChatSerializer
from .request_data import mutable_request_post_data


def generate_chat_title(messages):
    """Генерирует заголовок чата через LLM."""
    if not messages:
        return "Пустой чат"

    try:
        from ..services.rag_service import rag_service

        bot = rag_service.get_bot()
        if bot.config is None:
            return "Новый чат"

        conversation = []
        for msg in messages[:10]:
            role = "Клиент" if msg.is_user else "Бот"
            conversation.append(f"{role}: {msg.content[:200]}")

        dialog_text = "\n".join(conversation)

        prompt = f"""Проанализируй диалог и придумай короткий заголовок (2-4 слова), отражающий тему разговора.
Заголовок должен быть на русском языке.
Примеры хороших заголовков: "Характеристики Turbo-Flow", "Выбор расходомера", "Монтаж счётчика".

Диалог:
{dialog_text}

Ответь ТОЛЬКО заголовком, без пояснений:"""

        response = bot.llm._call_llm(prompt)

        title = response.strip().strip('"').strip("'")
        if len(title) > 50:
            title = title[:47] + "..."

        return title if title else "Консультация"

    except Exception as e:
        print(f"[ERROR] Error generating title: {e}")
        return "Консультация"


class ChatViewSet(viewsets.ModelViewSet):
    queryset = Chat.objects.all()
    serializer_class = ChatSerializer

    def get_queryset(self):
        queryset = Chat.objects.prefetch_related("messages").annotate(
            _message_count=Count("messages")
        )

        is_archived = self.request.query_params.get("archived", None)
        if is_archived is not None:
            queryset = queryset.filter(is_archived=is_archived.lower() == "true")

        exclude_empty = self.request.query_params.get("exclude_empty", "false")
        if exclude_empty.lower() == "true":
            queryset = queryset.filter(_message_count__gt=0)

        return queryset.order_by("-created_at")

    def create(self, request):
        ip_address = self.get_client_ip(request)
        data = mutable_request_post_data(request)
        data["ip_address"] = ip_address
        serializer = self.get_serializer(data=data)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    def get_client_ip(self, request):
        x_forwarded_for = request.META.get("HTTP_X_FORWARDED_FOR")
        if x_forwarded_for:
            ip = x_forwarded_for.split(",")[0].strip()
        else:
            ip = (request.META.get("REMOTE_ADDR") or "").strip()
        if not ip or ip.lower() in ("unknown", "null", "-"):
            return "0.0.0.0"
        try:
            ipaddress.ip_address(ip)
            return ip
        except ValueError:
            return "0.0.0.0"

    @action(detail=True, methods=["post"])
    def generate_title(self, request, pk=None):
        """Генерирует заголовок чата через LLM."""
        chat = self.get_object()
        messages = chat.messages.all().order_by("created_at")

        if not messages.exists():
            chat.delete()
            return Response({"deleted": True, "reason": "empty_chat"})

        title = generate_chat_title(messages)
        chat.title = title
        chat.save()

        return Response(
            {
                "id": chat.id,
                "title": title,
                "message_count": messages.count(),
            }
        )

    @action(detail=True, methods=["post"])
    def archive(self, request, pk=None):
        """Архивирует чат."""
        chat = self.get_object()
        chat.is_archived = True
        chat.save()
        return Response({"id": chat.id, "is_archived": True})

    @action(detail=True, methods=["post"])
    def unarchive(self, request, pk=None):
        """Извлекает чат из архива."""
        chat = self.get_object()
        chat.is_archived = False
        chat.save()
        return Response({"id": chat.id, "is_archived": False})

    @action(detail=False, methods=["post"])
    def archive_old(self, request):
        """Архивирует все чаты старше 10 дней."""
        count = Chat.archive_old_chats()
        return Response({"archived_count": count})

    @action(detail=False, methods=["post"])
    def cleanup_empty(self, request):
        """Удаляет все пустые чаты."""
        count = Chat.delete_empty_chats()
        return Response({"deleted_count": count})

    @action(detail=True, methods=["post"])
    def finalize(self, request, pk=None):
        """Завершает чат: генерирует заголовок или удаляет если пустой."""
        chat = self.get_object()
        messages = chat.messages.all().order_by("created_at")

        if not messages.exists():
            chat_id = chat.id
            chat.delete()
            return Response(
                {
                    "action": "deleted",
                    "id": chat_id,
                    "reason": "empty_chat",
                }
            )

        title = generate_chat_title(messages)
        chat.title = title
        chat.save()

        if chat.should_be_archived:
            chat.is_archived = True
            chat.save()

        return Response(
            {
                "action": "finalized",
                "id": chat.id,
                "title": title,
                "is_archived": chat.is_archived,
                "message_count": messages.count(),
            }
        )
