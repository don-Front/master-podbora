# -*- coding: utf-8 -*-
"""Тело заявки СПУ без HTTP."""

from __future__ import annotations

from typing import Any, Dict


def build_submit_spu_application_body(
    *,
    fullname: str,
    contact: str,
    comment: str,
    gas_spu_selection: Dict[str, Any],
) -> Dict[str, Any]:
    """JSON contract expected by /api/submit-spu-application."""
    selection = {}
    if isinstance(gas_spu_selection, dict):
        raw_selection = gas_spu_selection.get('_last_payload')
        if isinstance(raw_selection, dict) and raw_selection:
            selection = dict(raw_selection)
        else:
            skip_keys = {'step', 'extras', 'card_snapshot', '_last_payload', '_pending_payload'}
            selection = {
                key: value
                for key, value in gas_spu_selection.items()
                if key not in skip_keys and not str(key).startswith('_') and value not in (None, '')
            }
            extras = gas_spu_selection.get('extras')
            if isinstance(extras, dict):
                if extras.get('ps'):
                    selection['optional_ps_sensor'] = True
                if extras.get('setter'):
                    selection['optional_setter'] = extras.get('setter')
    return {
        'fullname': fullname or '',
        'contact': contact or '',
        'comment': comment or '',
        'source': 'my-bot',
        'selection': selection,
    }
