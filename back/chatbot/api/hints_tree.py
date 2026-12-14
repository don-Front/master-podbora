# -*- coding: utf-8 -*-
"""Совместимый вход. Данные — domain.hints.tree_data, переходы — navigation."""

from .domain.hints.navigation import get_next_state, get_parent_state, get_state
from .domain.hints.tree_data import HINTS_TREE

__all__ = [
    "HINTS_TREE",
    "get_next_state",
    "get_parent_state",
    "get_state",
]
