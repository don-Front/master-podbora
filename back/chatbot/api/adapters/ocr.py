# -*- coding: utf-8 -*-
"""Текст вложения заказа: PDF через EasyOCR/PyMuPDF и DOCX. Кэш пайплайна по sha256."""

from __future__ import annotations

import hashlib
import io
import json
import logging
import os
from typing import Any, Dict, Optional, Tuple

import numpy as np
from PIL import Image

logger = logging.getLogger(__name__)

# Ленивая инициализация EasyOCR (тяжёлая загрузка моделей при первом вызове)
_easyocr_reader = None

MAX_PDF_PAGES = 15
OCR_ZOOM = 1.25
MAX_OCR_CHARS = 120_000
MIN_PAGE_NATIVE_TEXT_CHARS = 40
PIPELINE_CACHE_VERSION = "order-specs-pdf-v14"

_PIPELINE_CACHE_DIR = os.path.normpath(
    os.environ.get(
        "ORDER_SPECS_PIPELINE_CACHE_DIR",
        os.path.join(os.path.dirname(__file__), "..", "..", "media", "order_specs_cache"),
    )
)


def _get_easyocr_reader():
    global _easyocr_reader
    if _easyocr_reader is None:
        import easyocr

        _easyocr_reader = easyocr.Reader(["ru", "en"], gpu=False, verbose=False)
    return _easyocr_reader


def _file_sha256(file_path: str) -> str:
    h = hashlib.sha256()
    with open(file_path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def _pipeline_cache_path(file_hash: str) -> str:
    safe_name = re.sub(r"[^a-fA-F0-9]", "", file_hash)
    return os.path.join(_PIPELINE_CACHE_DIR, f"{PIPELINE_CACHE_VERSION}-{safe_name}.json")


def _load_pipeline_cache(file_hash: str) -> Optional[Dict[str, Any]]:
    path = _pipeline_cache_path(file_hash)
    try:
        with open(path, "r", encoding="utf-8") as f:
            cached = json.load(f)
    except FileNotFoundError:
        return None
    except Exception:
        logger.exception("PDF pipeline cache read failed: %s", path)
        return None

    if not isinstance(cached, dict):
        return None
    if cached.get("version") != PIPELINE_CACHE_VERSION:
        return None
    payload = cached.get("payload")
    return payload if isinstance(payload, dict) else None


def _save_pipeline_cache(file_hash: str, payload: Dict[str, Any]) -> None:
    try:
        os.makedirs(_PIPELINE_CACHE_DIR, exist_ok=True)
        path = _pipeline_cache_path(file_hash)
        tmp_path = path + ".tmp"
        with open(tmp_path, "w", encoding="utf-8") as f:
            json.dump(
                {"version": PIPELINE_CACHE_VERSION, "payload": payload},
                f,
                ensure_ascii=False,
            )
        os.replace(tmp_path, path)
    except Exception:
        logger.exception("PDF pipeline cache write failed")


def warmup_easyocr_reader() -> None:
    """Прогрев моделей EasyOCR в фоне при старте Django (см. api.apps.ApiConfig.ready)."""
    try:
        reader = _get_easyocr_reader()
        dummy = np.zeros((32, 32, 3), dtype=np.uint8)
        reader.readtext(dummy)
        logger.info("EasyOCR: прогрев завершён")
    except Exception:
        logger.exception("EasyOCR: прогрев не удался")


def _pixmap_to_rgb_array(pix) -> np.ndarray:
    """RGB-массив из pixmap PyMuPDF без PNG roundtrip."""
    n = pix.n
    h, w = pix.h, pix.w
    buf = np.frombuffer(pix.samples, dtype=np.uint8)
    if n == 3:
        return buf.reshape(h, w, 3)
    if n == 4:
        return buf.reshape(h, w, 4)[:, :, :3]
    img = Image.open(io.BytesIO(pix.tobytes("png"))).convert("RGB")
    return np.array(img)


def _ocr_page_text(page, reader) -> str:
    import fitz  # PyMuPDF

    mat = fitz.Matrix(OCR_ZOOM, OCR_ZOOM)
    pix = page.get_pixmap(matrix=mat, alpha=False)
    arr = _pixmap_to_rgb_array(pix)
    result = reader.readtext(arr)
    return "\n".join(item[1] for item in result if item[1] and str(item[1]).strip())


def pdf_to_text(file_path: str) -> Tuple[str, str]:
    """
    PDF: сначала текстовый слой PyMuPDF; для «пустых» страниц — EasyOCR.

    Returns:
        (text, source) — ``pdf_text`` | ``pdf_ocr`` | ``pdf_mixed``.
    """
    import fitz  # PyMuPDF

    parts_by_index: Dict[int, str] = {}
    ocr_indices: list[int] = []

    doc = fitz.open(file_path)
    try:
        n = min(len(doc), MAX_PDF_PAGES)
        for i in range(n):
            page = doc[i]
            native = (page.get_text("text") or "").strip()
            if len(native) >= MIN_PAGE_NATIVE_TEXT_CHARS:
                parts_by_index[i] = native
            else:
                ocr_indices.append(i)
                if native:
                    parts_by_index[i] = native

        if ocr_indices:
            reader = _get_easyocr_reader()
            for i in ocr_indices:
                ocr_line = _ocr_page_text(doc[i], reader)
                if ocr_line.strip():
                    parts_by_index[i] = ocr_line
    finally:
        doc.close()

    parts = [
        parts_by_index[i]
        for i in sorted(parts_by_index)
        if (parts_by_index.get(i) or "").strip()
    ]
    combined = "\n\n".join(parts).strip()
    if len(combined) > MAX_OCR_CHARS:
        combined = combined[:MAX_OCR_CHARS]

    if not ocr_indices:
        source = "pdf_text"
    elif len(ocr_indices) >= n:
        source = "pdf_ocr"
    else:
        source = "pdf_mixed"
    return combined, source


def ocr_pdf_to_text(file_path: str) -> str:
    """Обратная совместимость: только текст (без source)."""
    text, _ = pdf_to_text(file_path)
    return text


def is_docx_attachment(file_path: str) -> bool:
    return (file_path or "").lower().endswith(".docx")


def docx_to_text(file_path: str) -> str:
    """Извлекает текст из DOCX (абзацы и таблицы)."""
    from docx import Document

    doc = Document(file_path)
    parts: list[str] = []
    for para in doc.paragraphs:
        t = (para.text or "").strip()
        if t:
            parts.append(t)
    for table in doc.tables:
        for row in table.rows:
            cells = [(c.text or "").strip() for c in row.cells]
            line = " | ".join(c for c in cells if c)
            if line:
                parts.append(line)
    combined = "\n".join(parts).strip()
    if len(combined) > MAX_OCR_CHARS:
        combined = combined[:MAX_OCR_CHARS]
    return combined


def attachment_to_text(file_path: str) -> Tuple[str, str]:
    """
    Текст из вложения заказа: DOCX — прямое извлечение, иначе OCR PDF.

    Returns:
        (text, source) — source: ``docx`` | ``pdf_ocr``.
    """
    if is_docx_attachment(file_path):
        return docx_to_text(file_path), "docx"
    return pdf_to_text(file_path)
