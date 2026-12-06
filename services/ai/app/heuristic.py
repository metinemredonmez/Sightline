"""Anahtarsız, kural tabanlı sağlayıcı. Ağ çağrısı yapmaz, veri kurum dışına çıkmaz."""

from __future__ import annotations

from collections import Counter

from .schemas import CatalogItem, Match, Suggestion, SummarizeIn
from .text import TfIdf, terms, tr_lower

NAME_W, KEYWORD_W, TEXT_W = 3, 3, 1


def _doc(item: CatalogItem) -> Counter[str]:
    c: Counter[str] = Counter()
    for _ in range(NAME_W):
        c.update(terms(item.name))
    for kw in item.keywords:
        for _ in range(KEYWORD_W):
            c.update(terms(kw))
    for _ in range(TEXT_W):
        c.update(terms(item.family))
        c.update(terms(item.description))
    return c


def _matched_phrases(item: CatalogItem, query_terms: set[str]) -> list[str]:
    hits: list[str] = []
    for phrase in [*item.keywords, item.name]:
        pt = terms(phrase)
        if pt and all(t in query_terms for t in pt) and phrase not in hits:
            hits.append(phrase)
    return hits


def triage(text: str, catalog: list[CatalogItem], limit: int = 3) -> list[Suggestion]:
    q = Counter(terms(text))
    if not q:
        return _fallback(catalog)
    index = TfIdf([_doc(i) for i in catalog])
    scores = index.query(q)
    qset = set(q)
    ranked = sorted(zip(catalog, scores), key=lambda p: p[1], reverse=True)
    out: list[Suggestion] = []
    for item, score in ranked:
        if score < 0.08 or len(out) >= limit:
            break
        hits = _matched_phrases(item, qset)
        reason = f"Eşleşen ifadeler: {', '.join(hits[:4])}" if hits else "Metin bu kalemin tanımına benziyor"
        out.append(Suggestion(key=item.key, score=round(min(1.0, score * 1.6), 2), reason=reason))
    return out or _fallback(catalog)


def _fallback(catalog: list[CatalogItem]) -> list[Suggestion]:
    general = next((i for i in catalog if i.key == "general"), None)
    if not general:
        return []
    return [Suggestion(key=general.key, score=0.1, reason="Belirgin eşleşme yok; genel talep önerildi")]


def similar(text: str, candidates: list[tuple[str, str]], limit: int = 10, floor: float = 0.15) -> list[Match]:
    if not candidates:
        return []
    index = TfIdf([Counter(terms(t)) for _, t in candidates])
    scores = index.query(Counter(terms(text)))
    ranked = sorted(zip(candidates, scores), key=lambda p: p[1], reverse=True)
    return [Match(id=c[0], score=round(s, 2)) for c, s in ranked[:limit] if s >= floor]


def summarize(facts: SummarizeIn) -> str:
    parts = [f"“{facts.title}” talebinizin durumu: {tr_lower(facts.status)}."]
    if facts.next.strip():
        parts.append(f"Sıradaki adım: {facts.next.strip().rstrip('.')}.")
    if facts.events:
        parts.append(f"Son gelişme: {facts.events[-1].strip().rstrip('.')}.")
    return " ".join(parts)
