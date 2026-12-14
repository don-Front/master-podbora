"""Вход сообщения и отдельный результат сценария."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Optional


@dataclass
class MessageFlowResult:
    """Поля, которые сценарий отдаёт в HTTP-ответ. Вход запроса сюда не входит."""

    bot_response: str = ""
    next_state: str = ""
    hint_locked: bool = False
    order_specs_json: Any = None
    order_specs_preview: Any = None
    order_specs_clarify_preview: Any = None
    order_specs_llm_response: Any = None
    order_specs_ocr_text: Any = None
    order_specs_pipeline_timing: Any = None
    rag_llm_ms: float = 0.0
    allow_empty_bot: bool = False
    suppress_chat_email: bool = False
    verification_passed: bool = False
    verified_contact: Any = None
    liquid_installation_lead: Any = None
    submit_verification_liquid_result: Any = None
    gas_spu_application_lead: Any = None
    submit_spu_application_result: Any = None
    household_gas_lead: Any = None
    submit_household_gas_result: Any = None
    gas_spu_selection: Any = None
    gas_spu_card: Any = None
    gas_spu_preview: Any = None
    gas_hints: Any = None
    gas_expects: Any = None
    bot_attachment_path: Any = None
    bot_attachment_name: str = ""
    faq_card: Any = None
    competitor_mask_card: Any = None
    competitor_comparison_card: Any = None
    competitor_analog_specs: Any = None
    competitor_analog_intro: str | None = None
    competitor_analog_skip_reason: str | None = None
    rag_sources: Any = field(default_factory=list)


_OUTPUT_FIELDS = frozenset(
    name for name in MessageFlowResult.__dataclass_fields__ if name != "hint_locked"
)


@dataclass
class MessageFlowContext:
    """Вход POST /messages/. Поля ответа лежат в result и читаются как ctx.bot_response."""

    chat_id: int
    request_data: dict
    question: str
    current_state: str
    is_hint_selection: bool
    hint_locked: bool
    state_data: dict
    is_start_like: bool
    image_file: Any = None
    attachment_file: Any = None
    user_message: Any = None
    http_request: Any = None
    order_specs_edit_field: Optional[str] = None
    result: MessageFlowResult = field(default_factory=MessageFlowResult)

    def __post_init__(self) -> None:
        self.result.hint_locked = self.hint_locked
        self.result.next_state = self.current_state

    def __setattr__(self, name: str, value: Any) -> None:
        if name == "hint_locked" and "result" in self.__dict__:
            object.__setattr__(self, name, value)
            self.__dict__["result"].hint_locked = value
            return
        if name in _OUTPUT_FIELDS and "result" in self.__dict__:
            setattr(self.__dict__["result"], name, value)
            return
        object.__setattr__(self, name, value)

    def __getattribute__(self, name: str) -> Any:
        if name in _OUTPUT_FIELDS:
            return getattr(object.__getattribute__(self, "result"), name)
        return object.__getattribute__(self, name)

    def apply_result(self, result: dict[str, Any]) -> None:
        """Применить dict результата от flow-обработчика."""
        for key, value in result.items():
            if key == "_gas_hints":
                self.gas_hints = value
            elif key == "_gas_expects":
                self.gas_expects = value
            elif hasattr(self, key) or key in _OUTPUT_FIELDS or key == "hint_locked":
                setattr(self, key, value)

    def to_response_extras(self) -> dict:
        payload = self.result
        return {
            "order_specs_json": payload.order_specs_json,
            "order_specs_preview": payload.order_specs_preview,
            "order_specs_clarify_preview": payload.order_specs_clarify_preview,
            "order_specs_llm_response": payload.order_specs_llm_response,
            "order_specs_ocr_text": payload.order_specs_ocr_text,
            "order_specs_pipeline_timing": payload.order_specs_pipeline_timing,
            "verification_passed": payload.verification_passed,
            "verified_contact": payload.verified_contact,
            "liquid_installation_lead": payload.liquid_installation_lead,
            "submit_verification_liquid": payload.submit_verification_liquid_result,
            "gas_spu_application_lead": payload.gas_spu_application_lead,
            "submit_spu_application": payload.submit_spu_application_result,
            "household_gas_lead": payload.household_gas_lead,
            "submit_household_gas": payload.submit_household_gas_result,
            "gas_spu_selection": payload.gas_spu_selection,
            "gas_spu_card": payload.gas_spu_card,
            "gas_spu_preview": payload.gas_spu_preview,
            "faq_card": payload.faq_card,
            "competitor_mask_card": payload.competitor_mask_card,
            "competitor_comparison_card": payload.competitor_comparison_card,
            "rag_sources": payload.rag_sources or None,
        }
