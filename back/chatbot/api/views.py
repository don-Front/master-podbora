"""Стабильный вход API. Реализация лежит в api.http."""

from .http.chats import ChatViewSet, generate_chat_title
from .http.downloads import (
    chat_attachment_download,
    download_purs_questionnaire,
    equipment_media,
    faq_repair_memo_download,
    knowledge_doc_download,
    message_attachment_download,
    service_centers_catalog,
)
from .http.email_views import EmailValidationView, TestEmailView
from .http.hints import HintsView
from .http.messages import MessageViewSet

__all__ = [
    "ChatViewSet",
    "EmailValidationView",
    "HintsView",
    "MessageViewSet",
    "TestEmailView",
    "chat_attachment_download",
    "download_purs_questionnaire",
    "equipment_media",
    "faq_repair_memo_download",
    "generate_chat_title",
    "knowledge_doc_download",
    "message_attachment_download",
    "service_centers_catalog",
]


def get_order_specs_llm():
    """Deprecated: используйте order_specs_service.llm."""
    from .services.order_specs_service import order_specs_service

    return order_specs_service.llm


def reload_chatbot():
    """Перезагружает чатбот с новой конфигурацией."""
    from .services.rag_service import rag_service

    return rag_service.reload()
