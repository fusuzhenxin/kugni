"""One TLS SMTP transport; errors never include server replies or credentials."""
import smtplib
import ssl
from email.message import EmailMessage

from fastapi import HTTPException

from .config import settings


def send_mail(recipient, subject, body):
    cfg = settings()
    if not cfg.smtp_host or not cfg.smtp_from:
        raise HTTPException(503, '邮件服务尚未配置，请联系管理员')
    message = EmailMessage()
    message['Subject'], message['From'], message['To'] = subject, cfg.smtp_from, recipient
    message.set_content(body)
    try:
        transport = smtplib.SMTP_SSL if cfg.smtp_port == 465 else smtplib.SMTP
        options = {'context': ssl.create_default_context()} if cfg.smtp_port == 465 else {}
        with transport(cfg.smtp_host, cfg.smtp_port, timeout=20, **options) as server:
            if cfg.smtp_port != 465: server.starttls(context=ssl.create_default_context())
            if cfg.smtp_user: server.login(cfg.smtp_user, cfg.smtp_password)
            server.send_message(message)
    except (OSError, smtplib.SMTPException):
        raise HTTPException(503, '邮件发送失败，请稍后重试或联系管理员') from None
