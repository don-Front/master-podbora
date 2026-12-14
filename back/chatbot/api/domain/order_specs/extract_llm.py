# -*- coding: utf-8 -*-
"""Промпт и разбор JSON спецификации из ответа модели."""

from __future__ import annotations

import json
import logging
import re
import time
from typing import Any, Dict, Optional, Tuple

from .extract_heuristic import (
    SPEC_KEYS,
    _merge_specs,
    _parse_first_number,
    _postprocess_specs,
    _prefer_consistent_heuristic_ranges,
    extract_specs_heuristic,
)

logger = logging.getLogger(__name__)


def _ms_elapsed(start: float) -> float:
    return round((time.perf_counter() - start) * 1000, 1)

MAX_LLM_INPUT_CHARS = 12_000

_LLM_KEYWORD_RE = re.compile(
    r"(?i)(расход|давлен|температ|точност|диаметр|дублир|резервир|м[³3]/ч|мпа|кпа|бар|"
    r"вариант\s+исполнения|класс\s+точности|техническ|исходн|"
    r"природн|\bгаз\b|dn\s*\d|ду\s*\d|flow|pressure|temp|среды|окружающ)",
)

def trim_text_for_llm(full_text: str, max_chars: int = MAX_LLM_INPUT_CHARS) -> str:
    """Фрагменты с ключевыми словами + начало/конец, если мало совпадений."""
    text = (full_text or "").strip()
    if len(text) <= max_chars:
        return text

    picked: list[str] = []
    lines = text.splitlines()
    for i, line in enumerate(lines):
        if not _LLM_KEYWORD_RE.search(line):
            continue
        if i > 0 and lines[i - 1].strip():
            picked.append(lines[i - 1].strip())
        picked.append(line.strip())
        if i + 1 < len(lines) and lines[i + 1].strip():
            picked.append(lines[i + 1].strip())

    seen: set[str] = set()
    unique: list[str] = []
    for line in picked:
        if line not in seen:
            seen.add(line)
            unique.append(line)
    result = "\n".join(unique).strip()

    if len(result) < 500:
        half = max_chars // 2
        result = text[:half] + "\n...\n" + text[-half:]

    if len(result) > max_chars:
        result = result[:max_chars]
    return result

def _parse_json_from_llm(raw: str) -> Dict[str, Any]:
    """Достаёт JSON из ответа модели (в т.ч. обёрнутого в ```json)."""
    s = (raw or "").strip()
    if not s:
        raise ValueError("пустой ответ LLM")

    refusal_markers = (
        "уточните",
        "уточнить",
        "ваш вопрос",
        "не могу",
        "не понял",
        "please clarify",
    )
    if len(s) < 120 and any(m in s.lower() for m in refusal_markers):
        raise ValueError("LLM не выполнила извлечение (ответ-отказ)")

    if "```" in s:
        m = re.search(r"```(?:json)?\s*([\s\S]*?)\s*```", s, re.IGNORECASE)
        if m:
            s = m.group(1).strip()

    s = s.strip()
    try:
        obj = json.loads(s)
    except json.JSONDecodeError:
        m = re.search(r"\{[\s\S]*\}", s)
        if not m:
            raise
        obj = json.loads(m.group(0))

    if not isinstance(obj, dict):
        raise ValueError("ожидался JSON-объект")
    if not obj:
        raise ValueError("LLM вернула пустой JSON-объект")
    return obj


def _parse_specs_pairs_from_llm(raw: str) -> Dict[str, Any]:
    """
    Fallback для ответов, где модель начала корректный JSON с нужными ключами,
    но затем добавила лишний вложенный блок и сломала общий парсинг.
    """
    text = raw or ""
    data: Dict[str, Any] = {}
    for key in SPEC_KEYS:
        m = re.search(
            rf'"{re.escape(key)}"\s*:\s*(null|"(?:\\.|[^"\\])*"|-?\d+(?:[.,]\d+)?)',
            text,
            re.IGNORECASE,
        )
        if not m:
            continue
        token = m.group(1)
        if token == "null":
            data[key] = None
        elif token.startswith('"'):
            try:
                data[key] = json.loads(token)
            except json.JSONDecodeError:
                data[key] = token.strip('"')
        else:
            n = _parse_first_number(token)
            data[key] = int(n) if n is not None and abs(n - int(n)) < 1e-9 else n
    return data


def _format_llm_error_for_user(exc: BaseException) -> str:
    """Короткое объяснение для пользователя; полный trace остаётся в логах."""
    raw = str(exc)
    low = raw.lower()
    if "model" in low and any(
        x in low for x in ("does not exist", "not found", "invalid_request_error", "unknown model")
    ):
        return (
            "Проверьте DEEPSEEK_API_KEY, base_url и model."
        )
    if "connection" in low or "refused" in low or "connect" in low or "401" in low or "api key" in low:
        return "Проверьте DEEPSEEK_API_KEY, base_url и model."
    return raw[:800]


def _build_specs_extraction_prompt(document_text: str) -> Tuple[str, str]:
    """System + user промпт для извлечения одного JSON."""
    llm_input = trim_text_for_llm(document_text)
    user_block = (
        llm_input if llm_input.strip() else "(текст из документа пустой или не распознан)"
    )
    schema_hint = (
        '{"medium":"gas","gas_type":"природный газ","duplication_type":"none","flowMin":3100,"flowMax":244000,'
        '"flow_unit":"ст.м³/ч","pressureMin":3.95,"pressureMax":7.35,"pressure_unit":"МПа",'
        '"tempMediumMin":-10,"tempMediumMax":30,"tempAmbientMin":-40,"tempAmbientMax":38,'
        '"temperature_unit":"°C","accuracy":"1%","diameter":300}'
    )
    system_content = (
        "Ты извлекаешь технические параметры расходомера из опросного листа или ТУ. "
        "Ответ — только один JSON-объект, без markdown и пояснений. "
        f"Ключи: {', '.join(SPEC_KEYS)}. "
        "Не добавляй другие ключи, вложенные объекты или таблицы состава газа. "
        "Состав газа нужен только для вывода medium/gas_type, сами компоненты не перечисляй. "
        'medium: "gas", "liquid" или "unknown". '
        'duplication_type — только для газового оборудования: "none" (без дублирования), '
        '"partial" (частичное дублирование) или "full" (полное дублирование). '
        'Если тип дублирования не указан — null, не придумывай. Для жидкости — null. '
        "tempMediumMin/Max — температура измеряемой среды; tempAmbientMin/Max — окружающей среды. "
        'temperature_unit — одна строка для всех четырёх температур. '
        'accuracy: "А"/"Б"/"В"/"Г" или проценты ("0.5%"), иначе null. '
        "Числа — number или null."
    )
    user_content = (
        "Извлеки параметры из текста опросного листа ниже. "
        "Верни ТОЛЬКО JSON по структуре примера (значения замени на найденные в тексте). "
        "Запрещено добавлять поля вне примера.\n"
        f"Пример структуры:\n{schema_hint}\n\n"
        f"Текст документа:\n---\n{user_block}\n---"
    )
    return system_content, user_content


def analyze_specs_with_llm(ocr_text: str, llm) -> Tuple[Dict[str, Any], str, float]:
    """
    Отправляет распознанный текст в DeepSeek; ожидает один JSON-объект с полями SPEC_KEYS.
    При сбое LLM — эвристики по тексту документа.

    Returns:
        (specs, raw_llm_text, llm_elapsed_ms)
    """
    from adapters.llm import LLMClient
    from .order_specs_helpers import list_missing_fields

    heuristic = extract_specs_heuristic(ocr_text)
    full_len = len(ocr_text or "")
    system_content, user_content = _build_specs_extraction_prompt(ocr_text)

    max_tokens = min(1024, getattr(llm, "max_tokens", 1024))
    timeout = getattr(llm, "timeout", 120)

    logger.info(
        "DeepSeek: извлечение полей (вход %s симв. из %s), base_url=%s model=%s",
        len(user_content),
        full_len,
        getattr(getattr(llm, "client", None), "base_url", "?"),
        getattr(llm, "model", "?"),
    )

    create_kwargs: Dict[str, Any] = {
        "model": llm.model,
        "temperature": 0.1,
        "max_tokens": max_tokens,
        "timeout": timeout,
        "messages": [
            {"role": "system", "content": system_content},
            {"role": "user", "content": user_content},
        ],
    }

    raw = ""
    llm_ms = 0.0
    data: Dict[str, Any] = {}

    t_llm = time.perf_counter()
    try:
        response = llm.client.chat.completions.create(**create_kwargs)
        llm_ms = _ms_elapsed(t_llm)
        if not response or not response.choices:
            raise RuntimeError("пустой ответ от LLM")
        msg = response.choices[0].message
        raw = LLMClient._extract_assistant_text(msg)
        if not raw.strip() and getattr(msg, "reasoning_content", None):
            raw = str(msg.reasoning_content or "").strip()
        logger.info(
            "DeepSeek: ответ за %s ms (%s символов), парсинг JSON",
            llm_ms,
            len(raw or ""),
        )
        data = _parse_json_from_llm(raw)
        recovered = _parse_specs_pairs_from_llm(raw)
        for key in SPEC_KEYS:
            if data.get(key) is None and recovered.get(key) is not None:
                data[key] = recovered[key]
    except Exception as llm_err:
        llm_ms = _ms_elapsed(t_llm)
        recovered = _parse_specs_pairs_from_llm(raw)
        if recovered:
            data = recovered
            logger.warning(
                "DeepSeek вернула невалидный JSON (%s); восстановлено %s полей по SPEC_KEYS",
                llm_err,
                sum(1 for v in recovered.values() if v is not None),
            )
        else:
            logger.warning("DeepSeek извлечение не удалось: %s", llm_err)

    specs = _merge_specs(data, heuristic)
    specs = _postprocess_specs(specs, ocr_text)
    specs = _prefer_consistent_heuristic_ranges(specs, heuristic, ocr_text)

    missing = list_missing_fields(specs)
    if len(missing) > 6 and full_len > 500:
        logger.info(
            "После LLM+эвристик осталось %s пустых полей: %s",
            len(missing),
            missing[:8],
        )

    if not raw and not any(specs.get(k) is not None for k in SPEC_KEYS):
        raise RuntimeError("не удалось извлечь параметры из документа")

    return specs, raw, llm_ms

