from datetime import datetime

from sqlalchemy import DateTime, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class LoginIpAttempt(Base):
    """Intentos de inicio de sesión (correctos o no) de cada IP en la ventana actual."""

    __tablename__ = "login_ip_attempts"

    # 64 caracteres: de sobra para una IPv6 con zona. El valor sale de request.client.host.
    ip: Mapped[str] = mapped_column(String(64), primary_key=True)
    window_start: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    attempts: Mapped[int] = mapped_column(Integer)
