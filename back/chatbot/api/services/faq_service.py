"""Фасад FAQ. Ответы и карточки живут в domain.faq."""

from ..domain.faq.faq_service import *  # noqa: F403
from ..domain.faq.faq_service import apply_to_context, answer

__all__ = [
    "CONSULTATION_HINT",
    "PERSONAL_CABINET_URL",
    "REPAIR_ATTACHMENT_TITLE",
    "REPAIR_EQUIPMENT_FAQ_QUESTION",
    "answer",
    "apply_to_context",
    "find_best_match",
]
