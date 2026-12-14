"""Сборка ответа POST /api/chats/<id>/messages/."""

from __future__ import annotations

from datetime import datetime
import logging
from pathlib import Path
from typing import Any

from django.core.files import File

from ..adapters.mail.email_service import EmailSender, extract_contact_info
from ..domain.hints.navigation import get_state
from ..http.request_data import mutable_request_post_data
from ..message_parsers import _parse_order_specs_edit_field
from ..models import Chat
from ..serializers import MessageSerializer
from .flow_router import MessageFlowRouter
from .message_flow_context import MessageFlowContext

logger = logging.getLogger(__name__)


def _message_serializer(request, **kwargs) -> MessageSerializer:
    return MessageSerializer(context={"request": request}, **kwargs)


def handle_new_message(chat_id: int, request) -> dict[str, Any]:
    """Сохраняет реплику пользователя и возвращает тело ответа бота."""
    logger.info("handle_new_message chat_id=%s", chat_id)
    data = mutable_request_post_data(request)
    data["chat"] = chat_id
    data["is_user"] = True

    image_file = request.FILES.get("image")
    attachment_file = request.FILES.get("attachment")

    current_state = data.get("hint_state", "start")
    is_hint_selection = str(data.get("is_hint_selection", "false")).lower() == "true"
    hint_locked = str(data.get("hint_locked", "false")).lower() == "true"

    message_data = {
        "chat": chat_id,
        "content": data.get("content", ""),
        "is_user": True,
    }

    serializer = _message_serializer(request, data=message_data)
    serializer.is_valid(raise_exception=True)
    save_kw = {}
    if image_file:
        save_kw["image"] = image_file
    if attachment_file:
        save_kw["attachment"] = attachment_file
    user_message = serializer.save(**save_kw) if save_kw else serializer.save()

    question = message_data.get("content", "")
    state_data = get_state(current_state)
    is_start_like = current_state == "start" or state_data.get("is_final", False)

    ctx = MessageFlowContext(
        chat_id=chat_id,
        request_data=data,
        question=question,
        current_state=current_state,
        is_hint_selection=is_hint_selection,
        hint_locked=hint_locked,
        state_data=state_data,
        is_start_like=is_start_like,
        image_file=image_file,
        attachment_file=attachment_file,
        user_message=user_message,
        http_request=request,
        order_specs_edit_field=_parse_order_specs_edit_field(data),
    )
    result = MessageFlowRouter.route(ctx)

    bot_response = result.bot_response
    next_state = result.next_state
    hint_locked = result.hint_locked
    order_specs_json = result.order_specs_json
    order_specs_preview = result.order_specs_preview
    order_specs_clarify_preview = result.order_specs_clarify_preview
    order_specs_llm_response = result.order_specs_llm_response
    order_specs_ocr_text = result.order_specs_ocr_text
    order_specs_pipeline_timing = result.order_specs_pipeline_timing
    rag_llm_ms = result.rag_llm_ms
    allow_empty_bot = result.allow_empty_bot
    suppress_chat_email = result.suppress_chat_email
    verification_passed = result.verification_passed
    verified_contact = result.verified_contact
    liquid_installation_lead = result.liquid_installation_lead
    submit_verification_liquid_result = result.submit_verification_liquid_result
    gas_spu_application_lead = result.gas_spu_application_lead
    submit_spu_application_result = result.submit_spu_application_result
    household_gas_lead = result.household_gas_lead
    submit_household_gas_result = result.submit_household_gas_result
    gas_spu_selection = result.gas_spu_selection
    gas_spu_card = result.gas_spu_card
    gas_spu_preview = result.gas_spu_preview
    faq_card = result.faq_card
    competitor_mask_card = result.competitor_mask_card
    competitor_comparison_card = result.competitor_comparison_card
    competitor_analog_specs = result.competitor_analog_specs
    competitor_analog_intro = result.competitor_analog_intro
    rag_sources = result.rag_sources
    _gas_hints = result.gas_hints
    _gas_expects = result.gas_expects

    if not allow_empty_bot and (bot_response is None or not str(bot_response).strip()):
        bot_response = (
            "Не удалось получить текст ответа. Попробуйте повторить запрос или обратитесь в поддержку."
        )

    bot_data = {
        "chat": chat_id,
        "content": bot_response,
        "is_user": False,
    }
    bot_serializer = _message_serializer(request, data=bot_data)
    bot_serializer.is_valid(raise_exception=True)
    bot_attachment_path = result.bot_attachment_path
    if bot_attachment_path:
        try:
            attachment_name = result.bot_attachment_name or Path(bot_attachment_path).name
            with open(bot_attachment_path, "rb") as fh:
                bot_message = bot_serializer.save(attachment=File(fh, name=attachment_name))
        except OSError as e:
            print(f"[ERROR] Failed to attach bot file: {e}")
            bot_message = bot_serializer.save()
    else:
        bot_message = bot_serializer.save()

    next_state_data = dict(get_state(next_state))
    if _gas_hints is not None:
        next_state_data["hints"] = _gas_hints
    if _gas_expects is not None:
        next_state_data["expects_input"] = _gas_expects

    email_sent = False
    email_error = ""
    if (
        next_state == "tech_support_final"
        and next_state_data.get("is_final", False)
        and hint_locked
        and not suppress_chat_email
    ):
        try:
            chat = Chat.objects.get(pk=chat_id)
            chat_messages = chat.messages.all().order_by("created_at")
            all_messages = [
                {
                    "content": msg.content,
                    "is_user": msg.is_user,
                    "created_at": msg.created_at,
                }
                for msg in chat_messages
            ]
            client_email, client_phone = extract_contact_info(question)
            email_sent, email_error = EmailSender.send_tech_support_notification(
                messages=all_messages,
                client_email=client_email,
                client_phone=client_phone,
                ip_address=chat.ip_address,
                request_time=datetime.now(),
                chat_id=chat_id,
            )
        except Exception as e:
            print(f"[ERROR] Failed to send tech support notification: {e}")
            email_error = str(e)

    messages = [user_message, bot_message]
    response_serializer = _message_serializer(request, instance=messages, many=True)

    safe_order_specs = None
    if order_specs_json is not None:
        try:
            from ..domain.order_specs.order_specs_helpers import specs_for_api_response

            safe_order_specs = specs_for_api_response(order_specs_json)
        except Exception as e:
            print(f"[ERROR] order_specs_json sanitize for response: {e}")
            safe_order_specs = None

    safe_competitor_analog_specs = None
    if competitor_analog_specs is not None:
        try:
            from ..domain.order_specs.order_specs_helpers import specs_for_api_response

            safe_competitor_analog_specs = specs_for_api_response(competitor_analog_specs)
        except Exception as e:
            print(f"[ERROR] competitor_analog_specs sanitize for response: {e}")
            safe_competitor_analog_specs = None

    return {
        "messages": response_serializer.data,
        "hint_state": {
            "current_state": next_state,
            "hints": next_state_data.get("hints", []),
            "show_back": next_state_data.get("show_back", False),
            "is_final": next_state_data.get("is_final", False),
            "expects_input": next_state_data.get("expects_input", False),
            "hints_only": next_state_data.get("hints_only", False),
            "hint_locked": hint_locked,
        },
        "email_sent": email_sent,
        "order_specs_json": safe_order_specs,
        "order_specs_llm_response": order_specs_llm_response,
        "order_specs_ocr_text": order_specs_ocr_text,
        "verification_passed": verification_passed,
        "verified_contact": verified_contact,
        "liquid_installation_lead": liquid_installation_lead,
        "submit_verification_liquid": submit_verification_liquid_result,
        "gas_spu_application_lead": gas_spu_application_lead,
        "submit_spu_application": submit_spu_application_result,
        "household_gas_lead": household_gas_lead,
        "submit_household_gas": submit_household_gas_result,
        "gas_spu_selection": gas_spu_selection,
        "gas_spu_card": gas_spu_card,
        "gas_spu_preview": gas_spu_preview,
        "faq_card": faq_card,
        "competitor_mask_card": competitor_mask_card,
        "competitor_comparison_card": competitor_comparison_card,
        "competitor_analog_specs": safe_competitor_analog_specs,
        "competitor_analog_intro": competitor_analog_intro,
        "order_specs_preview": order_specs_preview,
        "order_specs_clarify_preview": order_specs_clarify_preview,
        "order_specs_pipeline_timing": order_specs_pipeline_timing,
        "rag_llm_ms": rag_llm_ms if rag_llm_ms else None,
        "rag_sources": rag_sources if rag_sources else None,
    }
