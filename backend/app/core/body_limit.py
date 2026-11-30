"""Límite del tamaño del cuerpo de las peticiones.

Middleware ASGI puro (no `BaseHTTPMiddleware`, que leería el cuerpo entero). Se añade ANTES que el
de CORS en `create_app()` para quedar por dentro: así el 413 pasa por CORS y lleva sus cabeceras,
y el frontend puede leerlo.

- Con `Content-Length` mayor que el límite se responde 413 sin leer el cuerpo.
- Sin él (cuerpo por partes) se lee el cuerpo por adelantado, hasta el límite: si lo supera se
  responde 413 sin llamar a la aplicación (aunque la ruta no lea el cuerpo, como un GET); si no,
  la aplicación recibe esos mismos mensajes y luego sigue con el `receive` original.
- Con un Content-Length dentro del límite, por si el cliente envía más de lo que anunció, se
  cuentan los bytes a medida que llegan y se corta al superarlo.
"""

import json

from starlette.types import ASGIApp, Message, Receive, Scope, Send

TOO_LARGE_DETAIL = "La petición es demasiado grande."
_RESPONSE_BODY = json.dumps({"detail": TOO_LARGE_DETAIL}).encode()


class BodyTooLarge(Exception):
    """El cuerpo superó el límite mientras se leía."""


class BodyLimitMiddleware:
    def __init__(self, app: ASGIApp, max_bytes: int) -> None:
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        declared = self._declared_length(scope)
        if declared is not None and declared > self.max_bytes:
            await self._reject(send)
            return

        if declared is None:
            # Sin Content-Length el cuerpo puede llegar por partes. Se lee por adelantado, hasta
            # el límite, para rechazarlo también en rutas que no leen el cuerpo (p. ej. un GET).
            buffered: list[Message] = []
            total = 0
            while True:
                message = await receive()
                buffered.append(message)
                if message["type"] != "http.request":
                    break
                total += len(message.get("body", b""))
                if total > self.max_bytes:
                    await self._reject(send)
                    return
                if not message.get("more_body", False):
                    break

            async def replay() -> Message:
                if buffered:
                    return buffered.pop(0)
                return await receive()

            await self.app(scope, replay, send)
            return

        received = 0
        exceeded = False
        response_started = False
        replaced = False

        async def counting_receive() -> Message:
            nonlocal received, exceeded
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > self.max_bytes:
                    exceeded = True
                    raise BodyTooLarge
            return message

        async def guarded_send(message: Message) -> None:
            nonlocal response_started, replaced
            if replaced:
                return
            if message["type"] == "http.response.start":
                response_started = True
                # Si la aplicación convirtió el corte en otro error (p. ej. un 400 al leer el
                # cuerpo), se sustituye por el 413 antes de que salga nada.
                if exceeded:
                    replaced = True
                    await self._reject(send)
                    return
            await send(message)

        try:
            await self.app(scope, counting_receive, guarded_send)
        except BodyTooLarge:
            if not response_started:
                await self._reject(send)

    @staticmethod
    def _declared_length(scope: Scope) -> int | None:
        """El Content-Length declarado, o None si no viene (o no es un número)."""
        for name, value in scope["headers"]:
            if name == b"content-length":
                try:
                    return int(value)
                except ValueError:
                    return None
        return None

    @staticmethod
    async def _reject(send: Send) -> None:
        await send(
            {
                "type": "http.response.start",
                "status": 413,
                "headers": [
                    (b"content-type", b"application/json"),
                    (b"content-length", str(len(_RESPONSE_BODY)).encode()),
                    # El resto del cuerpo no se lee: la conexión no se reutiliza.
                    (b"connection", b"close"),
                ],
            }
        )
        await send({"type": "http.response.body", "body": _RESPONSE_BODY})
