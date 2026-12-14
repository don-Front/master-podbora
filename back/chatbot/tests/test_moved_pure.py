# -*- coding: utf-8 -*-
"""Чистые функции перенесённых модулей. Django-сценарии не трогаем."""

from api.domain.hints.navigation import get_next_state, get_parent_state, get_state
from api.domain.order_specs.order_specs_text import extract_specs_from_short_text
from api.services.message_flow_context import MessageFlowContext, MessageFlowResult


def test_hint_navigation_from_start():
    assert get_next_state("start", "Подбор оборудования") == "equipment_pick"
    assert get_parent_state("equipment_pick") == "start"
    assert get_state("no-such-state")["id"] == "start"


def test_message_flow_result_copies_output_onto_context():
    ctx = MessageFlowContext(
        chat_id=1,
        request_data={},
        question="цена",
        current_state="order_final",
        is_hint_selection=False,
        hint_locked=False,
        state_data={},
        is_start_like=False,
    )
    ctx.bot_response = "Ориентир готов"
    ctx.hint_locked = True
    assert isinstance(ctx.result, MessageFlowResult)
    assert ctx.result.bot_response == "Ориентир готов"
    assert ctx.result.hint_locked is True
    assert ctx.result.next_state == "order_final"


def test_short_text_specs_reads_gas_and_diameter():
    specs = extract_specs_from_short_text("природный газ DN 100")
    assert specs["medium"] == "gas"
    assert specs["diameter"] == 100
