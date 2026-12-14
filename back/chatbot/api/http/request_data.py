"""Разбор тела запроса без deepcopy multipart-файлов."""


def mutable_request_post_data(request) -> dict:
    """
    Плоская копия POST-полей без deepcopy.
    request.data.copy() падает на multipart с файлами (BufferedRandom).
    """
    raw = request.data
    if hasattr(raw, "dict") and callable(raw.dict):
        data = raw.dict()
    else:
        data = dict(raw)
    for key in request.FILES:
        data.pop(key, None)
    return data
