"""Скачивание файлов и каталог сервисных центров."""

import mimetypes
from pathlib import Path
from urllib.parse import quote

from django.conf import settings
from django.http import FileResponse, Http404
from django.views.decorators.http import require_GET
from rest_framework.decorators import api_view
from rest_framework.response import Response

from ..models import Message


@require_GET
def equipment_media(request, relpath):
    """
    Отдаёт файлы из `back/templates/static/` (например картинки слайдера `equipment/...`).
    Нужен для Daphne/продакшена: встроенный `/static/` из STATICFILES_DIRS там часто не подключён.
    """
    rel = (relpath or "").strip().replace("\\", "/")
    if not rel:
        raise Http404
    for part in Path(rel).parts:
        if part in ("..", "") or part.startswith("."):
            raise Http404
    root = (Path(settings.BASE_DIR).parent / "templates" / "static").resolve()
    try:
        full = (root / rel).resolve()
        full.relative_to(root)
    except ValueError:
        raise Http404
    except OSError:
        raise Http404
    if not full.is_file():
        raise Http404
    content_type, _ = mimetypes.guess_type(str(full))
    return FileResponse(full.open("rb"), content_type=content_type or "application/octet-stream")


def _attachment_download_response(file_path: Path, download_name: str):
    if not file_path.is_file():
        raise Http404
    content_type, _ = mimetypes.guess_type(download_name or str(file_path))
    response = FileResponse(
        file_path.open("rb"),
        content_type=content_type or "application/octet-stream",
    )
    safe_name = (download_name or file_path.name or "attachment").replace('"', "")
    ascii_name = safe_name.encode("ascii", "ignore").decode("ascii") or "attachment.pdf"
    response["Content-Disposition"] = (
        f'attachment; filename="{ascii_name}"; filename*=UTF-8\'\'{quote(safe_name)}'
    )
    return response


@require_GET
def message_attachment_download(request, message_id):
    """Скачивание вложения сообщения через API (работает за /podbor-api/)."""
    from ..attachment_storage import resolve_message_attachment

    try:
        msg = Message.objects.get(pk=message_id)
    except Message.DoesNotExist:
        raise Http404
    file_path, download_name = resolve_message_attachment(msg)
    return _attachment_download_response(file_path, download_name)


@api_view(["GET"])
def service_centers_catalog(request):
    """Каталог сервисных центров (промышленная группа / Гранд) для виджета чата."""
    from ..service_center_catalog import get_service_center_catalog

    return Response(get_service_center_catalog())


@require_GET
def faq_repair_memo_download(request):
    """Статическая памятка по ремонту (fallback, если media-файл недоступен)."""
    from ..attachment_storage import REPAIR_MEMO_DOWNLOAD_NAME, static_faq_repair_memo_path

    return _attachment_download_response(static_faq_repair_memo_path(), REPAIR_MEMO_DOWNLOAD_NAME)


@require_GET
def knowledge_doc_download(request):
    """Скачивание PDF/документа базы знаний RAG по knowledge_doc_key."""
    from ..knowledge_doc_storage import resolve_knowledge_document_path

    key = (request.GET.get("key") or "").strip()
    if not key:
        raise Http404
    file_path = resolve_knowledge_document_path(key)
    if not file_path:
        raise Http404
    return _attachment_download_response(file_path, file_path.name)


@require_GET
def chat_attachment_download(request, relpath):
    """Legacy/fallback: скачивание по пути в MEDIA_ROOT/chat_attachments/."""
    from ..attachment_storage import (
        REPAIR_MEMO_DOWNLOAD_NAME,
        static_faq_repair_memo_path,
        _looks_like_repair_memo,
    )

    rel = (relpath or "").strip().replace("\\", "/")
    if not rel:
        raise Http404
    for part in Path(rel).parts:
        if part in ("..", "") or part.startswith("."):
            raise Http404
    root = Path(settings.MEDIA_ROOT).resolve() / "chat_attachments"
    try:
        full = (root / rel).resolve()
        full.relative_to(root)
    except ValueError:
        raise Http404
    except OSError:
        raise Http404
    download_name = Path(rel).name
    try:
        return _attachment_download_response(full, download_name)
    except Http404:
        if _looks_like_repair_memo(download_name):
            return _attachment_download_response(
                static_faq_repair_memo_path(),
                REPAIR_MEMO_DOWNLOAD_NAME,
            )
        raise


def download_purs_questionnaire(request):
    """Отдаёт шаблон опросного листа ПУРС (.doc) для скачивания из чата (шаг ТЗ «жидкость»)."""
    path = Path(__file__).resolve().parent.parent.parent.parent / "templates" / "Опросный_лист_PURS.doc"
    if not path.is_file():
        raise Http404("Шаблон не найден")
    return FileResponse(
        path.open("rb"),
        as_attachment=True,
        filename="Опросный_лист_PURS.doc",
        content_type="application/msword",
    )
