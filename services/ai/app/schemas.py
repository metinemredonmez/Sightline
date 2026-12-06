"""İstek ve yanıt şemaları. Sınırlar girdiyi ve maliyeti baştan keser (AI-03)."""

from __future__ import annotations

from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field

Short = Annotated[str, Field(max_length=200)]
Subject = Annotated[str | None, Field(default=None, max_length=120, description="Bütçe için opak kullanıcı kimliği")]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class CatalogItem(Strict):
    key: Annotated[str, Field(min_length=1, max_length=80)]
    name: Short
    family: Annotated[str, Field(default="", max_length=80)]
    description: Annotated[str, Field(default="", max_length=1000)]
    keywords: Annotated[list[Annotated[str, Field(max_length=60)]], Field(default_factory=list, max_length=50)]


class TriageIn(Strict):
    text: Annotated[str, Field(min_length=1, max_length=4000)]
    catalog: Annotated[list[CatalogItem], Field(min_length=1, max_length=200)]
    subject: Subject = None


class Suggestion(BaseModel):
    key: str
    score: float
    reason: str


class TriageOut(BaseModel):
    suggestions: list[Suggestion]
    provider: str


class Candidate(Strict):
    id: Annotated[str, Field(min_length=1, max_length=40)]
    text: Annotated[str, Field(max_length=1000)]


class SimilarIn(Strict):
    text: Annotated[str, Field(min_length=1, max_length=8000)]
    candidates: Annotated[list[Candidate], Field(max_length=500)]
    subject: Subject = None


class Match(BaseModel):
    id: str
    score: float


class SimilarOut(BaseModel):
    matches: list[Match]
    provider: str


class SummarizeIn(Strict):
    title: Annotated[str, Field(max_length=300)]
    status: Annotated[str, Field(max_length=80)]
    next: Annotated[str, Field(default="", max_length=400)]
    events: Annotated[list[Annotated[str, Field(max_length=500)]], Field(default_factory=list, max_length=30)]
    subject: Subject = None


class SummarizeOut(BaseModel):
    summary: str
    provider: str
