"""Подсказки: чтение состояния и переход."""

from rest_framework.response import Response
from rest_framework.views import APIView

from ..domain.hints.navigation import get_next_state, get_parent_state, get_state
from ..models import Chat


class HintsView(APIView):
    """API для работы с системой подсказок."""

    def get(self, request):
        """Получить состояние подсказок."""
        state_id = request.query_params.get("state", "start")
        state_data = get_state(state_id)

        return Response(
            {
                "current_state": state_id,
                "bot_message": state_data.get("bot_message") or "",
                "hints": state_data.get("hints", []),
                "show_back": state_data.get("show_back", False),
                "is_final": state_data.get("is_final", False),
                "expects_input": state_data.get("expects_input", False),
                "hints_only": state_data.get("hints_only", False),
            }
        )

    def post(self, request):
        """Обработать переход состояния."""
        from ..domain.order_specs.order_specs_navigation import FLOWMETER_HINT_STATES, resolve_flowmeter_back

        current_state = request.data.get("current_state", "start")
        action = request.data.get("action", "")
        hint_text = request.data.get("hint_text", "")
        bot_override = None
        back_extras: dict = {}

        if action == "back":
            chat = None
            chat_id = request.data.get("chat_id")
            if chat_id:
                try:
                    chat = Chat.objects.filter(pk=int(chat_id)).first()
                except (TypeError, ValueError):
                    chat = None

            specs_snapshot = request.data.get("order_specs_snapshot")
            if isinstance(specs_snapshot, str):
                try:
                    import json as _json

                    specs_snapshot = _json.loads(specs_snapshot)
                except (TypeError, ValueError):
                    specs_snapshot = None
            if not isinstance(specs_snapshot, dict):
                specs_snapshot = None

            if current_state in FLOWMETER_HINT_STATES:
                next_state, bot_override, back_extras = resolve_flowmeter_back(
                    current_state, chat, specs_snapshot=specs_snapshot
                )
            else:
                next_state = get_parent_state(current_state)
        elif action == "select_hint":
            next_state = get_next_state(current_state, hint_text)
        elif action == "free_input":
            state_data = get_state(current_state)
            if state_data.get("expects_input", False):
                next_state = state_data.get("next_state", current_state)
            else:
                next_state = "free_chat"
        else:
            next_state = current_state

        next_state_data = get_state(next_state)
        bot_message = bot_override or next_state_data.get("bot_message") or ""

        payload = {
            "current_state": next_state,
            "bot_message": bot_message,
            "hints": next_state_data.get("hints", []),
            "show_back": next_state_data.get("show_back", False),
            "is_final": next_state_data.get("is_final", False),
            "expects_input": next_state_data.get("expects_input", False),
            "hints_only": next_state_data.get("hints_only", False),
        }
        if action == "back":
            if back_extras.get("order_specs_json") is not None:
                payload["order_specs_json"] = back_extras["order_specs_json"]
            if back_extras.get("order_specs_preview") is not None:
                payload["order_specs_preview"] = back_extras["order_specs_preview"]
        return Response(payload)
