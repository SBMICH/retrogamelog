"""Paginación común de todos los listados (ver docs/endpoints.md, Convenciones)."""

from typing import Annotated, Generic, TypeVar

from fastapi import Depends, Query
from pydantic import BaseModel
from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session

DEFAULT_PAGE_SIZE = 20
MAX_PAGE_SIZE = 100
# Evita desplazamientos absurdos que desbordarían el entero de la base de datos.
MAX_PAGE = 1_000_000

T = TypeVar("T")


class PageParams:
    def __init__(
        self,
        page: Annotated[int, Query(ge=1, le=MAX_PAGE, description="Página, desde 1")] = 1,
        size: Annotated[
            int, Query(ge=1, le=MAX_PAGE_SIZE, description="Elementos por página")
        ] = DEFAULT_PAGE_SIZE,
    ):
        self.page = page
        self.size = size


Pagination = Annotated[PageParams, Depends()]


class Page(BaseModel, Generic[T]):
    items: list[T]
    total: int
    page: int
    size: int


def paginate(db: Session, statement: Select, params: PageParams) -> tuple[list, int]:
    """Filas de la página pedida y total de filas de la consulta.

    La consulta debe tener un orden estable (con un desempate único, como el id).
    """
    total = db.scalar(select(func.count()).select_from(statement.order_by(None).subquery()))
    rows = db.execute(
        statement.limit(params.size).offset((params.page - 1) * params.size)
    ).all()
    return rows, total


def build_page(items: list, total: int, params: PageParams) -> dict:
    return {"items": items, "total": total, "page": params.page, "size": params.size}
