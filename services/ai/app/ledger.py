"""AI-03: ücretli model çağrıları için kalıcı harcama defteri.

Her çağrıdan önce en kötü durum maliyeti ayrılır (rezervasyon), bütçe bu ayrılmış tutarlarla birlikte
denetlenir; böylece paralel istekler bütçeyi aşamaz. Çağrı döner dönmez gerçek tutar yazılır. Defter
yalnız eklenir; kullanıcı kaydına bağlı değildir, hesap silinse de harcama kaybolmaz.
"""

from __future__ import annotations

import sqlite3
import threading
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path


class BudgetExceeded(Exception):
    pass


@dataclass
class Reservation:
    id: int
    reserved_usd: float


class Ledger:
    def __init__(self, path: str, daily_budget_usd: float, subject_daily_budget_usd: float):
        if path != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self._db = sqlite3.connect(path, check_same_thread=False, isolation_level=None)
        self._lock = threading.Lock()
        self.daily = daily_budget_usd
        self.per_subject = subject_daily_budget_usd
        self._db.execute(
            """create table if not exists spend (
                 id integer primary key autoincrement,
                 ts text not null,
                 day text not null,
                 subject text not null,
                 kind text not null,
                 model text not null,
                 reserved_usd real not null,
                 actual_usd real,
                 status text not null default 'reserved'
               )"""
        )
        self._db.execute("create index if not exists spend_day on spend(day, subject)")

    @staticmethod
    def _today() -> str:
        return datetime.now(timezone.utc).strftime("%Y-%m-%d")

    def _spent(self, day: str, subject: str | None = None) -> float:
        sql = "select coalesce(sum(coalesce(actual_usd, reserved_usd)), 0) from spend where day = ?"
        args: tuple = (day,)
        if subject is not None:
            sql += " and subject = ?"
            args = (day, subject)
        return float(self._db.execute(sql, args).fetchone()[0])

    def reserve(self, subject: str | None, kind: str, model: str, worst_case_usd: float) -> Reservation:
        subject = subject or "anonim"
        day = self._today()
        with self._lock:
            self._db.execute("begin immediate")
            try:
                if self._spent(day) + worst_case_usd > self.daily:
                    raise BudgetExceeded("Günlük AI bütçesi doldu.")
                if self._spent(day, subject) + worst_case_usd > self.per_subject:
                    raise BudgetExceeded("Kullanıcı için günlük AI bütçesi doldu.")
                cur = self._db.execute(
                    "insert into spend (ts, day, subject, kind, model, reserved_usd) values (?, ?, ?, ?, ?, ?)",
                    (datetime.now(timezone.utc).isoformat(), day, subject, kind, model, worst_case_usd),
                )
                self._db.execute("commit")
            except BaseException:
                self._db.execute("rollback")
                raise
        return Reservation(id=int(cur.lastrowid or 0), reserved_usd=worst_case_usd)

    def settle(self, r: Reservation, actual_usd: float | None, status: str) -> None:
        """actual_usd None ise faturalanıp faturalanmadığı bilinmiyor demektir; ayrılan tutar kalır."""
        with self._lock:
            self._db.execute(
                "update spend set actual_usd = ?, status = ? where id = ?",
                (r.reserved_usd if actual_usd is None else actual_usd, status, r.id),
            )

    def today(self) -> dict[str, float]:
        with self._lock:
            return {"spent_usd": round(self._spent(self._today()), 6), "daily_budget_usd": self.daily}
