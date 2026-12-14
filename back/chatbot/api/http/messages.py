"""Список и создание сообщений. Сценарий ответа в message_application."""

from rest_framework import status, viewsets
from rest_framework.response import Response

from ..models import Message
from ..serializers import MessageSerializer
from ..services.message_application import handle_new_message


class MessageViewSet(viewsets.ModelViewSet):
    serializer_class = MessageSerializer

    def get_queryset(self):
        chat_id = self.kwargs["chat_id"]
        return Message.objects.filter(chat_id=chat_id)

    def get_serializer_context(self):
        """Добавляем request в контекст для построения URL изображений."""
        context = super().get_serializer_context()
        context["request"] = self.request
        return context

    def list(self, request, chat_id=None):
        queryset = self.get_queryset()
        messages = list(queryset)
        serializer = self.get_serializer(messages, many=True)
        return Response(serializer.data)

    def create(self, request, chat_id=None):
        if chat_id is None:
            chat_id = self.kwargs["chat_id"]
        return Response(
            handle_new_message(chat_id, request),
            status=status.HTTP_201_CREATED,
        )
