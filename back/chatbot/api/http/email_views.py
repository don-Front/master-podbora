"""Проверка адреса и тестовая отправка письма."""

from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from ..adapters.mail.email_service import EmailSender, EmailValidator


class EmailValidationView(APIView):
    """API для валидации email адресов."""

    def post(self, request):
        """Проверить валидность email адреса."""
        email = request.data.get("email", "").strip()

        if not email:
            return Response(
                {
                    "valid": False,
                    "error": "Email не указан",
                }
            )

        is_valid, error = EmailValidator.validate_email(email)

        return Response(
            {
                "valid": is_valid,
                "error": error if not is_valid else "",
                "email": email.lower() if is_valid else email,
            }
        )


class TestEmailView(APIView):
    """Тестовый endpoint для проверки отправки email."""

    def post(self, request):
        """Отправить тестовое email."""
        try:
            success, error = EmailSender.send_chat_notification(
                category="Тестовое сообщение",
                messages=[
                    {"content": "Привет!", "is_user": True, "created_at": None},
                    {"content": "Здравствуйте! Чем могу помочь?", "is_user": False, "created_at": None},
                    {"content": "Это тестовое сообщение для проверки SMTP", "is_user": True, "created_at": None},
                ],
                client_email="test@example.com",
                client_phone="+7 (999) 123-45-67",
                ip_address="127.0.0.1",
            )

            if success:
                return Response(
                    {
                        "success": True,
                        "message": "Тестовое письмо отправлено!",
                    }
                )
            return Response(
                {
                    "success": False,
                    "error": error,
                },
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        except Exception as e:
            return Response(
                {
                    "success": False,
                    "error": str(e),
                },
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
