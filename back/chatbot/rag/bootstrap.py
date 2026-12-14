"""Поиск config.yaml без привязки к глубине пакета Django."""

from __future__ import annotations

import os


def find_project_config() -> str:
    """Ищет back/project/config.yaml, поднимаясь от этого файла. Иначе C:\\temp\\chatbot."""
    folder = os.path.dirname(os.path.abspath(__file__))
    for _ in range(6):
        candidate = os.path.join(folder, "project", "config.yaml")
        if os.path.isfile(candidate):
            return os.path.normpath(candidate)
        parent = os.path.dirname(folder)
        if parent == folder:
            break
        folder = parent
    return r"C:\temp\chatbot\config.yaml"
