"""Türkçe için hafif metin işleme: harf katlama, kaba kök, TF-IDF kosinüs benzerliği."""

from __future__ import annotations

import math
import re
import unicodedata
from collections import Counter

_FOLD = str.maketrans("çğıöşüâîû", "cgiosuaiu")
_TOKEN = re.compile(r"[a-z0-9]+")
STOPWORDS = {
    "ve", "ile", "bir", "bu", "su", "o", "icin", "da", "de", "ki", "mi", "mu", "ne", "gibi", "olarak",
    "var", "yok", "lazim", "gerek", "gerekiyor", "istiyorum", "rica", "ederim", "merhaba", "selam",
    "lutfen", "cok", "daha", "en", "ama", "fakat", "veya", "ya", "her", "tum", "bize", "bana", "biz",
    "ben", "siz", "sen", "olan", "olsun", "oldu", "edin", "yapin", "yapar", "misiniz", "musunuz",
    "acil", "tesekkur", "tesekkurler", "kadar", "sonra", "once", "icinde", "uzere",
}


def tr_lower(text: str) -> str:
    """Türkçe küçük harf: I → ı, İ → i."""
    return text.replace("I", "ı").replace("İ", "i").lower()


def fold(text: str) -> str:
    """Türkçe büyük/küçük harf kuralıyla küçültür ve aksanları kaldırır."""
    s = tr_lower(text).translate(_FOLD)
    s = unicodedata.normalize("NFKD", s)
    return "".join(ch for ch in s if not unicodedata.combining(ch))


def stem(token: str) -> str:
    """Eklemeli dil için kaba kök: ilk beş harf. 'sunucuya' ve 'sunucu' aynı köke iner."""
    return token[:5] if len(token) > 5 else token


def terms(text: str) -> list[str]:
    return [stem(t) for t in _TOKEN.findall(fold(text)) if len(t) > 1 and t not in STOPWORDS]


class TfIdf:
    """Küçük derlemler için TF-IDF. Belgeler ağırlıklı terim sayımlarıdır."""

    def __init__(self, docs: list[Counter[str]]):
        n = len(docs)
        df: Counter[str] = Counter()
        for d in docs:
            df.update(set(d))
        self.idf = {t: math.log((1 + n) / (1 + c)) + 1.0 for t, c in df.items()}
        self.vectors = [self._weigh(d) for d in docs]

    def _weigh(self, counts: Counter[str]) -> dict[str, float]:
        vec = {t: (1 + math.log(c)) * self.idf.get(t, 0.0) for t, c in counts.items() if c > 0}
        norm = math.sqrt(sum(v * v for v in vec.values())) or 1.0
        return {t: v / norm for t, v in vec.items()}

    def query(self, counts: Counter[str]) -> list[float]:
        q = self._weigh(counts)
        return [sum(w * d.get(t, 0.0) for t, w in q.items()) for d in self.vectors]
