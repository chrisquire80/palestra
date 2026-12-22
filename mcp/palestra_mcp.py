"""Read-only local MCP from Palestra's explicitly selected history CSV export."""
from __future__ import annotations

import argparse
import csv
import io
import os
import re
import stat
import sys
from collections import defaultdict
from dataclasses import dataclass
from datetime import date as Date, datetime
from decimal import Decimal
from pathlib import Path
from typing import Annotated, Any

from mcp.server.fastmcp import FastMCP
from mcp.types import ToolAnnotations
from pydantic import Field

HEADER = ["Data", "Scheda", "Esercizio", "Serie", "Ripetizioni", "Kg", "RIR", "Nota", "Volume (kg)"]
MAX_BYTES = 5 * 1024 * 1024
MAX_ROWS = 50_000
MAX_LABEL = 160
MAX_PAGE = 100
SOURCE = "Palestra historical CSV snapshot: may be incomplete or stale; date/routine is a group, not a unique session ID. No physiological recovery or strength is inferred."
ANNOTATIONS = ToolAnnotations(readOnlyHint=True, destructiveHint=False, idempotentHint=True, openWorldHint=False)
Limit = Annotated[int, Field(ge=1, le=MAX_PAGE)]
Offset = Annotated[int, Field(ge=0, le=MAX_ROWS)]
Label = Annotated[str, Field(min_length=1, max_length=MAX_LABEL)]
IsoDate = Annotated[str, Field(pattern=r"^\d{4}-\d{2}-\d{2}$")]


class InputError(ValueError):
    """Sanitized validation error, never including raw input content."""


def iso_date(value: str) -> str:
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        raise InputError("Date must use YYYY-MM-DD.")
    try:
        return Date.fromisoformat(value).isoformat()
    except ValueError:
        raise InputError("Invalid calendar date.") from None


def label(value: str, *, csv_escaped: bool = False) -> str:
    if not isinstance(value, str):
        raise InputError("Invalid label.")
    # Palestra csvCell prefixes spreadsheet formula-sign characters with an apostrophe.
    if csv_escaped and re.match(r"^'[=+\-@]", value):
        value = value[1:]
    if not value.strip() or len(value) > MAX_LABEL or any(ord(c) < 32 or ord(c) == 127 for c in value):
        raise InputError("Invalid label.")
    return value


def number(value: str) -> Decimal | None:
    if not value:
        return None
    if not re.fullmatch(r"[0-9]{1,9}(?:,[0-9]{1,2})?", value):
        raise InputError("Invalid numeric cell.")
    return Decimal(value.replace(",", "."))


def bounded_page(items: list, limit: int, offset: int) -> tuple[list, int | None]:
    if type(limit) is not int or not 1 <= limit <= MAX_PAGE or type(offset) is not int or not 0 <= offset <= MAX_ROWS:
        raise InputError("Page requires limit 1–100 and offset 0–50000.")
    end = offset + limit
    return items[offset:end], end if end < len(items) else None


def checked_range(start: str | None, end: str | None) -> tuple[str | None, str | None]:
    start = iso_date(start) if start is not None else None
    end = iso_date(end) if end is not None else None
    if start is not None and end is not None:
        span = (Date.fromisoformat(end) - Date.fromisoformat(start)).days
        if not 0 <= span <= 366:
            raise InputError("Date interval must be ordered and no longer than 366 days.")
    return start, end


def numeric(value: Decimal | None) -> int | float | None:
    if value is None:
        return None
    return int(value) if value == value.to_integral_value() else float(value)


@dataclass(frozen=True)
class SetRow:
    exercise: str
    serie: int
    reps: Decimal | None
    kg: Decimal | None
    volume: Decimal | None

    def public(self) -> dict[str, Any]:
        return {"exercise": self.exercise, "serie": self.serie, "reps": numeric(self.reps),
                "kg": numeric(self.kg), "recorded_volume_kg": numeric(self.volume)}


@dataclass(frozen=True)
class Group:
    date: str
    routine: str
    sets: tuple[SetRow, ...]
    summary_values: tuple[Decimal | None, ...]

    @property
    def ambiguous(self) -> bool:
        identities = {(r.exercise, r.serie) for r in self.sets}
        return (len(identities) != len(self.sets) or len(self.summary_values) > 1
                or bool(self.sets and self.summary_values))

    def stats(self) -> tuple[Decimal | None, int]:
        values = [r.volume for r in self.sets] or list(self.summary_values)
        known = [v for v in values if v is not None]
        total = sum(known, Decimal(0)) if known and not self.ambiguous else None
        return total, len(values) - len(known)

    def brief(self) -> dict[str, Any]:
        volume, unknown = self.stats()
        return {"date": self.date, "routine": self.routine, "identity_kind": "date_and_routine_group",
                "rows": len(self.sets), "summary_only": bool(self.summary_values and not self.sets),
                "duplicate_set_identity": len({(r.exercise, r.serie) for r in self.sets}) != len(self.sets),
                "ambiguous": self.ambiguous,
                "known_volume_kg": numeric(volume), "unknown_volume_rows": unknown}


class Snapshot:
    def __init__(self, groups: tuple[Group, ...]):
        self.groups = groups

    @classmethod
    def from_file(cls, path: Path) -> Snapshot:
        path = Path(path)
        # No discovery, no glob, no caller-selected path at tool time. Refuse non-regular
        # files and cap the bytes read, even if a file changes after the initial stat.
        if not path.is_absolute():
            raise InputError("Configure an absolute CSV file path.")
        try:
            if path.is_symlink() or not stat.S_ISREG(path.stat().st_mode):
                raise InputError("Configure a regular, non-symlink CSV file.")
            flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0) | getattr(os, "O_BINARY", 0)
            fd = os.open(path, flags)
            with os.fdopen(fd, "rb") as stream:
                info = os.fstat(stream.fileno())
                if not stat.S_ISREG(info.st_mode) or info.st_size > MAX_BYTES:
                    raise InputError("CSV must be a regular file no larger than 5 MiB.")
                raw = stream.read(MAX_BYTES + 1)
        except OSError:
            raise InputError("Cannot open configured CSV file.") from None
        if len(raw) > MAX_BYTES:
            raise InputError("CSV exceeds 5 MiB.")
        try:
            source = io.StringIO(raw.decode("utf-8-sig"), newline="")
            reader = csv.reader(source, delimiter=";", strict=True)
            if next(reader, None) != HEADER:
                raise InputError("Use Palestra historical CSV: header does not match.")
            sets = defaultdict(list)
            summaries = defaultdict(list)
            for i, row in enumerate(reader, 1):
                if i > MAX_ROWS:
                    raise InputError("CSV exceeds 50000 rows.")
                if len(row) != len(HEADER):
                    raise InputError("Historical CSV has a malformed row.")
                day, routine, exercise, serie, reps, kg, _rir, _note, volume = row
                if not re.fullmatch(r"[0-9]{2}/[0-9]{2}/[0-9]{4}", day):
                    raise InputError("Invalid CSV date.")
                try:
                    date_iso = datetime.strptime(day, "%d/%m/%Y").date().isoformat()
                except ValueError:
                    raise InputError("Invalid CSV date.") from None
                key = (date_iso, label(routine, csv_escaped=True))
                if not exercise and not serie:
                    if reps or kg:
                        raise InputError("Unexpected numeric data in summary row.")
                    summaries[key].append(number(volume))
                    continue
                exercise = label(exercise, csv_escaped=True)
                if not re.fullmatch(r"[1-9][0-9]{0,3}", serie):
                    raise InputError("Invalid series number.")
                sets[key].append(SetRow(exercise, int(serie), number(reps), number(kg), number(volume)))
        except (UnicodeError, csv.Error):
            raise InputError("CSV encoding or syntax is invalid.") from None
        keys = sorted(sets.keys() | summaries.keys(), reverse=True)
        return cls(tuple(Group(day, routine, tuple(sets[(day, routine)]), tuple(summaries[(day, routine)]))
                         for day, routine in keys))

    def _select(self, start: str | None, end: str | None, routine: str | None) -> list[Group]:
        start, end = checked_range(start, end)
        if routine is not None:
            label(routine)
        return [g for g in self.groups if (start is None or g.date >= start)
                and (end is None or g.date <= end) and (routine is None or g.routine == routine)]

    def list_sessions(self, start: str | None = None, end: str | None = None,
                      routine: str | None = None, limit: int = 20, offset: int = 0) -> dict[str, Any]:
        groups = self._select(start, end, routine)
        page, next_offset = bounded_page(groups, limit, offset)
        return {"source": SOURCE, "groups": [g.brief() for g in page],
                "total_groups": len(groups), "next_offset": next_offset}

    def get_session(self, date: str, routine: str, limit: int = 50, offset: int = 0) -> dict[str, Any]:
        groups = self._select(date, date, label(routine))
        if not groups:
            raise InputError("Date/routine group not present in the selected snapshot.")
        group = groups[0]
        page, next_offset = bounded_page(list(group.sets), limit, offset)
        return {"source": SOURCE, **group.brief(), "sets": [r.public() for r in page], "next_offset": next_offset}

    def exercise_history(self, exercise: str, start: str, end: str, routine: str,
                         limit: int = 20, offset: int = 0) -> dict[str, Any]:
        # Require exact variant and routine; never fuzzy-match different exercises.
        groups = self._select(start, end, label(routine))
        label(exercise)
        matched = []
        for g in groups:
            rows = [r for r in g.sets if r.exercise == exercise]
            if not rows:
                continue
            weights = [r.kg for r in rows if r.kg is not None]
            matched.append({"date": g.date, "routine": g.routine, "rows": len(rows),
                            "max_recorded_kg": None if g.ambiguous or not weights else numeric(max(weights)),
                            "missing_weight_rows": len(rows) - len(weights), "ambiguous": g.ambiguous})
        page, next_offset = bounded_page(matched, limit, offset)
        return {"source": SOURCE, "exercise": exercise, "routine": routine, "groups": page,
                "total_groups": len(matched), "next_offset": next_offset,
                "interpretation": "Maximum recorded load only; no equivalent set/rep or warm-up flag is available."}

    def volume_summary(self, start: str, end: str, routine: str | None = None) -> dict[str, Any]:
        groups = self._select(start, end, routine)
        counts = defaultdict(int)
        known = []
        for g in groups:
            if g.ambiguous:
                counts["ambiguous"] += 1
                continue
            volume, unknown = g.stats()
            counts["unknown"] += unknown
            if volume is None:
                counts["no_volume"] += 1
            else:
                known.append(volume)
        return {"source": SOURCE, "total_groups": len(groups), "groups_with_known_volume": len(known),
                "known_volume_kg": numeric(sum(known, Decimal(0))) if known else None,
                "unknown_volume_rows": counts["unknown"], "groups_without_known_volume": counts["no_volume"],
                "ambiguous_groups_excluded": counts["ambiguous"],
                "interpretation": "Sum of exported recorded volume, not total work if rows are missing. No caloric estimate."}


def server_for(snapshot: Snapshot) -> FastMCP:
    server = FastMCP("Palestra (historical snapshot)", instructions=SOURCE,
                     log_level="ERROR")

    @server.tool(annotations=ANNOTATIONS)
    def list_sessions(start: IsoDate | None = None, end: IsoDate | None = None,
                      routine: Label | None = None, limit: Limit = 20, offset: Offset = 0) -> dict[str, Any]:
        """List date/routine groups from the explicitly selected historical file, with optional exact routine and date filter."""
        return snapshot.list_sessions(start, end, routine, limit, offset)

    @server.tool(annotations=ANNOTATIONS)
    def get_session(date: IsoDate, routine: Label, limit: Limit = 50, offset: Offset = 0) -> dict[str, Any]:
        """Get a date/routine group and its paginated sets. Raw notes and other personal data are omitted."""
        return snapshot.get_session(date, routine, limit, offset)

    @server.tool(annotations=ANNOTATIONS)
    def exercise_history(exercise: Label, start: IsoDate, end: IsoDate, routine: Label,
                         limit: Limit = 20, offset: Offset = 0) -> dict[str, Any]:
        """Get maximum recorded load per date for the exact exercise and exact routine. Does not infer strength or progression."""
        return snapshot.exercise_history(exercise, start, end, routine, limit, offset)

    @server.tool(annotations=ANNOTATIONS)
    def volume_summary(start: IsoDate, end: IsoDate, routine: Label | None = None) -> dict[str, Any]:
        """Sum known exported set or summary volume, explicitly excluding ambiguous groups and reporting missing values."""
        return snapshot.volume_summary(start, end, routine)

    return server


def main() -> int:
    parser = argparse.ArgumentParser(description="Local read-only MCP for Palestra historical CSV.")
    parser.add_argument("--history-csv", type=Path, required=True, help="Absolute path of the selected history export.")
    options = parser.parse_args()
    try:
        snapshot = Snapshot.from_file(options.history_csv)
    except InputError as error:
        print(f"Palestra MCP: {error}", file=sys.stderr)
        return 2
    server_for(snapshot).run(transport="stdio")
    return 0


if __name__ == "__main__":
    sys.exit(main())
