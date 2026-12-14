# -*- coding: utf-8 -*-
"""Переходы по дереву подсказок."""

from __future__ import annotations

from .tree_data import HINTS_TREE


def get_state(state_id: str) -> dict:
    """Получить состояние по ID."""
    return HINTS_TREE.get(state_id, HINTS_TREE["start"])


def get_next_state(current_state_id: str, hint_text: str | None = None) -> str:
    """Получить следующее состояние на основе текущего и выбранной подсказки."""
    current = get_state(current_state_id)

    if hint_text:
        for hint in current.get("hints", []):
            if hint["text"] == hint_text:
                return hint["next_state"]

    return current.get("next_state", current_state_id)


def get_parent_state(state_id: str) -> str:
    """Получить родительское состояние для кнопки 'Вернуться'"""
    # Маппинг состояний на их родителей
    parent_map = {
        # Подбор оборудования (подменю стартового экрана)
        "equipment_pick": "start",
        "equipment_household_gas_dev": "equipment_pick",
        "household_gas_fullname": "equipment_household_gas_dev",
        "household_gas_contact": "household_gas_fullname",
        "household_gas_organization": "household_gas_contact",
        "household_gas_comment": "household_gas_organization",
        "household_gas_after_submit": "household_gas_comment",
        "equipment_densitometers_dev": "equipment_pick",
        "equipment_pressure_sensors_dev": "equipment_pick",
        "feedback_pick": "start",

        # Продажа
        "sales": "start",
        "sales_industrial": "sales",
        "sales_household": "sales",
        "sales_contact": "sales",
        
        # Поверка
        "verification": "start",
        "verification_own": "verification",
        "verification_third": "verification",
        "verification_contact": "verification",
        "verification_installations": "equipment_pick",
        "verification_installations_gas": "verification_installations",
        "verification_installations_gas_application": "verification_installations_gas",
        "verification_installations_gas_application_contact": "verification_installations_gas_application",
        "verification_installations_gas_application_tz": "verification_installations_gas_application_contact",
        "verification_installations_gas_application_tz_comments": "verification_installations_gas_application_tz",
        "verification_installations_gas_application_after_tz": "verification_installations_gas_application_tz_comments",
        "verification_installations_liquid": "verification_installations",
        "verification_installations_liquid_contact": "verification_installations_liquid",
        "verification_installations_liquid_tz": "verification_installations_liquid_contact",
        "verification_installations_liquid_tz_comments": "verification_installations_liquid_tz",
        "verification_installations_liquid_after_tz": "verification_installations_liquid_tz_comments",
        
        # Пуско-наладка
        "commissioning": "start",
        "commissioning_contact": "commissioning",
        
        # Тех. поддержка
        "tech_support": "feedback_pick",
        "tech_support_industrial": "tech_support",
        "tech_support_household": "tech_support",
        "tech_support_contact": "tech_support",
        
        # Претензии
        "claims": "feedback_pick",
        "claims_industrial": "claims",
        "claims_household": "claims",
        "claims_contact": "claims",
        
        # Вакансии
        "vacancy": "start",
        "vacancy_contact": "vacancy",
        
        # Другое
        "other": "start",
        "other_contact": "other",
        
        # Свободный чат
        "free_chat": "start",

        # Оформление заказа (расходомеры) — детальная логика в order_specs_navigation.resolve_flowmeter_back
        "order_pdf_request": "equipment_pick",
        "order_specs_clarify": "order_pdf_request",
        "order_specs_text_clarify": "start",
        "order_specs_confirm": "order_pdf_request",
        "order_final": "order_specs_confirm",
        "equipment_price_phone": "order_final",
        "equipment_price_email": "equipment_price_phone",
        "equipment_price_verify_code": "equipment_price_email",
    }
    if state_id in parent_map:
        return parent_map[state_id]
    from ..order_specs.order_specs_navigation import FLOWMETER_HINT_STATES

    if state_id in FLOWMETER_HINT_STATES:
        return "equipment_pick"
    return "start"

