# -*- coding: utf-8 -*-
"""Фасад разбора опросного листа. Точка входа — run_pdf_order_pipeline."""

from __future__ import annotations

import logging
import os
import sys
import time
from typing import Any, Dict, Tuple

from .adapters import ocr as _ocr
from .domain.order_specs import extract_heuristic as _heuristic
from .domain.order_specs import extract_llm as _llm

logger = logging.getLogger(__name__)


def _export(module) -> None:
    for name, value in vars(module).items():
        if name.startswith("__"):
            continue
        globals()[name] = value


_export(_ocr)
_export(_heuristic)
_export(_llm)


def _ms_elapsed(start: float) -> float:
    return round((time.perf_counter() - start) * 1000, 1)


def _safe_console_print(msg: str) -> None:
    """print() без падения на cp1251 в консоли Windows (Daphne)."""
    text = str(msg)
    for stream in (sys.stdout, sys.stderr):
        try:
            print(text, file=stream, flush=True)
        except UnicodeEncodeError:
            enc = getattr(stream, "encoding", None) or "utf-8"
            safe = text.encode(enc, errors="replace").decode(enc, errors="replace")
            print(safe, file=stream, flush=True)


def _log_pdf_pipeline_timing(timing: Dict[str, Any], *, prefix: str = "[PDF timing]") -> None:
    """Печать в лог Daphne и stderr (видно в консоли при отладке)."""
    ocr_s = timing.get("ocr_ms", 0) / 1000
    llm_s = timing.get("llm_ms", 0) / 1000
    total_s = timing.get("pipeline_ms", 0) / 1000
    msg = (
        f"{prefix} OCR: {timing.get('ocr_ms')} ms ({ocr_s:.1f} s) - "
        f"ot obrabotki PDF do otpravki v LLM; "
        f"LLM: {timing.get('llm_ms')} ms ({llm_s:.1f} s) - zapros -> otvet; "
        f"server total: {timing.get('pipeline_ms')} ms ({total_s:.1f} s), "
        f"ocr_chars: {timing.get('ocr_chars', 0)}"
    )
    msg_log = (
        f"{prefix} OCR: {timing.get('ocr_ms')} ms ({ocr_s:.1f} с) - "
        f"до отправки в LLM; LLM: {timing.get('llm_ms')} ms ({llm_s:.1f} с) - "
        f"запрос/ответ; всего: {timing.get('pipeline_ms')} ms, "
        f"символов OCR: {timing.get('ocr_chars', 0)}"
    )
    logger.info(msg_log)
    _safe_console_print(msg)


def run_pdf_order_pipeline(
    attachment_abs_path: str, llm, *, skip_cache: bool = False
) -> Tuple[Dict[str, Any], str, str, str, Dict[str, Any]]:
    """
    Полный цикл: OCR → LLM → JSON.

    Returns:
        (specs_dict, ocr_text, error_message, llm_raw_response, timing) —
        error_message пустая строка при успехе;
        timing: {ocr_ms, llm_ms, pipeline_ms, ocr_chars}.
    """
    t_pipeline = time.perf_counter()
    err = ""
    ocr_text = ""
    llm_ms = 0.0
    file_hash = ""
    text_source = "pdf_ocr"
    if is_docx_attachment(attachment_abs_path):
        text_source = "docx"
    timing: Dict[str, Any] = {
        "ocr_ms": 0.0,
        "llm_ms": 0.0,
        "pipeline_ms": 0.0,
        "ocr_chars": 0,
        "llm_input_chars": 0,
        "text_source": text_source,
        "cache_hit": False,
    }

    try:
        file_hash = _file_sha256(attachment_abs_path)
        cached = None if skip_cache else _load_pipeline_cache(file_hash)
    except Exception:
        logger.exception("PDF pipeline cache lookup failed")
        cached = None

    if cached:
        specs = _normalize_specs(cached.get("specs") or {})
        ocr_text = str(cached.get("ocr_text") or "")
        err = str(cached.get("err") or "")
        llm_raw = str(cached.get("llm_raw") or "")
        cached_timing = cached.get("timing") if isinstance(cached.get("timing"), dict) else {}
        timing.update(cached_timing)
        timing["cache_hit"] = True
        timing["cached_ocr_ms"] = cached_timing.get("ocr_ms", 0)
        timing["cached_llm_ms"] = cached_timing.get("llm_ms", 0)
        timing["cached_pipeline_ms"] = cached_timing.get("pipeline_ms", 0)
        timing["ocr_ms"] = 0.0
        timing["llm_ms"] = 0.0
        timing["pipeline_ms"] = _ms_elapsed(t_pipeline)
        timing["ocr_chars"] = len(ocr_text or "")
        timing["llm_input_chars"] = len(trim_text_for_llm(ocr_text))
        logger.info(
            "[Чатбот заказ] PDF pipeline cache hit: %s символов, исходный пайплайн %s ms",
            timing["ocr_chars"],
            timing.get("cached_pipeline_ms"),
        )
        return specs, ocr_text, err, llm_raw, timing

    ext = os.path.splitext(attachment_abs_path)[1].lower()
    logger.info(
        "[Чатбот заказ] Старт извлечения текста (%s): %s",
        text_source,
        ext or "без расширения",
    )
    t_ocr = time.perf_counter()
    try:
        ocr_text, text_source = attachment_to_text(attachment_abs_path)
        timing["text_source"] = text_source
        timing["ocr_ms"] = _ms_elapsed(t_ocr)
        timing["ocr_chars"] = len(ocr_text or "")
        if ocr_text.strip():
            logger.info(
                "Извлечение текста (%s): %s символов за %s ms",
                text_source,
                timing["ocr_chars"],
                timing["ocr_ms"],
            )
        else:
            logger.warning(
                "Извлечение текста (%s): пустой результат",
                text_source,
            )
    except Exception as e:
        timing["ocr_ms"] = _ms_elapsed(t_ocr)
        logger.exception("Извлечение текста из вложения failed (%s)", text_source)
        err = f"{'DOCX' if text_source == 'docx' else 'OCR'}: {e}"
        ocr_text = ""

    logger.info(
        "[Чатбот заказ] Текст готов за %s ms (%s символов, %s); отправка в DeepSeek",
        timing["ocr_ms"],
        timing["ocr_chars"],
        text_source,
    )
    llm_raw = ""
    specs: Dict[str, Any] = _normalize_specs({k: None for k in SPEC_KEYS})
    try:
        specs, llm_raw, llm_ms = analyze_specs_with_llm(ocr_text, llm)
        timing["llm_ms"] = llm_ms
        timing["llm_input_chars"] = len(trim_text_for_llm(ocr_text))
    except Exception as e:
        logger.exception("LLM specs extraction failed")
        llm_msg = _format_llm_error_for_user(e)
        if not err:
            err = llm_msg
        else:
            err = f"{err}; {llm_msg}"
        specs = _normalize_specs({k: None for k in SPEC_KEYS})
    finally:
        timing["pipeline_ms"] = _ms_elapsed(t_pipeline)
        try:
            _log_pdf_pipeline_timing(
                timing,
                prefix="[PDF timing]" if not err else "[PDF timing] (LLM error)",
            )
        except Exception:
            logger.exception("PDF timing log failed")

    if file_hash and (
        ocr_text.strip()
        or llm_raw.strip()
        or any(specs.get(k) is not None for k in SPEC_KEYS)
    ):
        _save_pipeline_cache(
            file_hash,
            {
                "specs": _normalize_specs(specs),
                "ocr_text": ocr_text,
                "err": err,
                "llm_raw": llm_raw,
                "timing": timing,
            },
        )

    return specs, ocr_text, err, llm_raw, timing
