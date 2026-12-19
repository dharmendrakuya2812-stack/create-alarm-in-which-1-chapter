#!/usr/bin/env python3
"""Bhagavad Gita 1-Chapter-Per-Day Alarm & Schedule CLI (zero dependencies).

Commands:
  today   Print today's scheduled chapter and reflection prompt.
  list    Print the full 18-day chapter schedule starting from --start.
  ics     Generate an RFC 5545 .ics calendar file with daily VALARM triggers.
  notify  Send a native desktop notification (Linux notify-send / macOS osascript)
          and print today's chapter.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import pathlib
import shutil
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_PATH = ROOT / "data" / "gita-chapters.json"


def load_chapters() -> list[dict]:
    with DATA_PATH.open("r", encoding="utf-8") as f:
        return json.load(f)


def parse_date(value: str) -> dt.date:
    try:
        return dt.date.fromisoformat(value)
    except ValueError as exc:
        raise argparse.ArgumentTypeError(
            f"Invalid date '{value}'. Expected YYYY-MM-DD."
        ) from exc


def parse_time(value: str) -> tuple[int, int]:
    try:
        parts = value.split(":")
        if len(parts) != 2:
            raise ValueError
        hour, minute = int(parts[0]), int(parts[1])
        if not (0 <= hour <= 23 and 0 <= minute <= 59):
            raise ValueError
        return hour, minute
    except ValueError as exc:
        raise argparse.ArgumentTypeError(
            f"Invalid time '{value}'. Expected HH:MM in 24-hour format."
        ) from exc


def get_chapter_for_date(
    chapters: list[dict],
    target_date: dt.date,
    start_date: dt.date,
    auto_loop: bool = True,
) -> tuple[dict, int, int]:
    """Return (chapter, cycle_number, day_in_cycle)."""
    total = len(chapters)
    offset = (target_date - start_date).days
    if offset < 0:
        return chapters[0], 1, 1
    if not auto_loop and offset >= total:
        return chapters[-1], 1, total
    cycle_num = (offset // total) + 1
    index = offset % total
    return chapters[index], cycle_num, index + 1


def format_chapter_text(ch: dict, target_date: dt.date, cycle_num: int) -> str:
    return "\n".join(
        [
            f"Bhagavad Gita Daily Alarm — {target_date.isoformat()} (Cycle {cycle_num})",
            f"Chapter {ch['chapter']}/18: {ch['englishTitle']} ({ch['transliteration']})",
            f"Sanskrit: {ch['sanskrit']}",
            f"Length:   {ch['verses']} verses · ~{ch['readingMinutes']} min read",
            f"Theme:    {ch['theme']}",
            "",
            ch["summary"],
            "",
            f"Reflection: {ch['reflection']}",
        ]
    )


def escape_ics(text: str) -> str:
    return (
        str(text)
        .replace("\\", "\\\\")
        .replace(";", "\\;")
        .replace(",", "\\,")
        .replace("\r\n", "\\n")
        .replace("\n", "\\n")
    )


def build_ics(
    chapters: list[dict],
    start_date: dt.date,
    alarm_time: tuple[int, int],
    cycles: int,
) -> str:
    hour, minute = alarm_time
    total_chapters = len(chapters)
    total_days = cycles * total_chapters
    dtstamp = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")

    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Gita Daily Alarm//1 Chapter Per Day//EN",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        "X-WR-CALNAME:Bhagavad Gita Daily Chapter Alarm",
    ]

    for i in range(total_days):
        ch = chapters[i % total_chapters]
        cycle_num = (i // total_chapters) + 1
        event_date = start_date + dt.timedelta(days=i)
        start_dt = dt.datetime(
            event_date.year, event_date.month, event_date.day, hour, minute, 0
        )
        end_dt = start_dt + dt.timedelta(minutes=ch["readingMinutes"])

        summary = f"Gita Day {ch['chapter']}: Ch. {ch['chapter']} — {ch['transliteration']}"
        description = "\n".join(
            [
                f"Bhagavad Gita — Chapter {ch['chapter']} (Cycle {cycle_num})",
                f"{ch['sanskrit']} | {ch['englishTitle']}",
                f"{ch['verses']} verses · Estimated reading time: {ch['readingMinutes']} min",
                "",
                ch["summary"],
                "",
                f"Daily Reflection: {ch['reflection']}",
            ]
        )

        alarm_text = f"Time for Gita Chapter {ch['chapter']}: {ch['transliteration']}"
        lines.extend(
            [
                "BEGIN:VEVENT",
                f"UID:gita-ch{ch['chapter']}-c{cycle_num}-{event_date.isoformat()}@gita-daily-alarm",
                f"DTSTAMP:{dtstamp}",
                f"DTSTART:{start_dt.strftime('%Y%m%dT%H%M%S')}",
                f"DTEND:{end_dt.strftime('%Y%m%dT%H%M%S')}",
                f"SUMMARY:{escape_ics(summary)}",
                f"DESCRIPTION:{escape_ics(description)}",
                "BEGIN:VALARM",
                "TRIGGER:PT0M",
                "ACTION:DISPLAY",
                f"DESCRIPTION:{escape_ics(alarm_text)}",
                "END:VALARM",
                "END:VEVENT",
            ]
        )

    lines.append("END:VCALENDAR")
    return "\r\n".join(lines) + "\r\n"


def send_desktop_notification(title: str, body: str) -> bool:
    if sys.platform == "darwin" and shutil.which("osascript"):
        script = (
            f'display notification "{body.replace(chr(34), "")}" '
            f'with title "{title.replace(chr(34), "")}" sound name "Glass"'
        )
        subprocess.run(["osascript", "-e", script], check=False)
        return True
    if shutil.which("notify-send"):
        subprocess.run(["notify-send", title, body], check=False)
        return True
    return False


def cmd_today(args: argparse.Namespace) -> int:
    chapters = load_chapters()
    target = args.date or dt.date.today()
    start = args.start or target
    ch, cycle_num, _ = get_chapter_for_date(
        chapters, target, start, auto_loop=not args.no_loop
    )
    print(format_chapter_text(ch, target, cycle_num))
    return 0


def cmd_list(args: argparse.Namespace) -> int:
    chapters = load_chapters()
    start = args.start or dt.date.today()
    print(f"18-Day Bhagavad Gita Schedule (starting {start.isoformat()})")
    print("-" * 74)
    for i, ch in enumerate(chapters):
        day_date = start + dt.timedelta(days=i)
        print(
            f"Day {ch['chapter']:2d} | {day_date.isoformat()} | "
            f"{ch['transliteration']:<30s} | {ch['verses']:2d} v | ~{ch['readingMinutes']:2d}m"
        )
    print("-" * 74)
    print(f"Total: {len(chapters)} chapters, {sum(c['verses'] for c in chapters)} verses")
    return 0


def cmd_ics(args: argparse.Namespace) -> int:
    chapters = load_chapters()
    start = args.start or dt.date.today()
    cycles = max(1, args.cycles)
    ics_content = build_ics(chapters, start, args.time, cycles)
    out_path = pathlib.Path(args.output)
    out_path.write_text(ics_content, encoding="utf-8", newline="")
    total_days = cycles * len(chapters)
    print(
        f"Wrote {total_days}-day alarm calendar starting {start.isoformat()} "
        f"at {args.time[0]:02d}:{args.time[1]:02d} -> {out_path}"
    )
    return 0


def cmd_notify(args: argparse.Namespace) -> int:
    chapters = load_chapters()
    target = args.date or dt.date.today()
    start = args.start or target
    ch, cycle_num, _ = get_chapter_for_date(
        chapters, target, start, auto_loop=not args.no_loop
    )
    title = f"Gita Daily Alarm — Chapter {ch['chapter']}: {ch['transliteration']}"
    body = f"{ch['englishTitle']} ({ch['verses']} verses · ~{ch['readingMinutes']} min)"
    sent = send_desktop_notification(title, body)
    print(format_chapter_text(ch, target, cycle_num))
    if not sent:
        print("\n(No desktop notifier found; install notify-send on Linux or run on macOS.)")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Bhagavad Gita 1-chapter-per-day alarm & schedule automation."
    )
    sub = parser.add_subparsers(dest="command", required=True)

    p_today = sub.add_parser("today", help="Print today's scheduled chapter.")
    p_today.add_argument("--start", type=parse_date, help="Cycle start date (YYYY-MM-DD).")
    p_today.add_argument("--date", type=parse_date, help="Target date (default: today).")
    p_today.add_argument("--no-loop", action="store_true", help="Stop at Chapter 18.")
    p_today.set_defaults(func=cmd_today)

    p_list = sub.add_parser("list", help="Print the 18-day chapter schedule.")
    p_list.add_argument("--start", type=parse_date, help="Cycle start date (YYYY-MM-DD).")
    p_list.set_defaults(func=cmd_list)

    p_ics = sub.add_parser("ics", help="Generate a daily .ics calendar alarm file.")
    p_ics.add_argument("--start", type=parse_date, help="Cycle start date (YYYY-MM-DD).")
    p_ics.add_argument(
        "--time",
        type=parse_time,
        default=(6, 0),
        help="Daily alarm time in 24-hour HH:MM format (default: 06:00).",
    )
    p_ics.add_argument("--cycles", type=int, default=1, help="Number of 18-day cycles (default: 1).")
    p_ics.add_argument(
        "--output",
        default="gita-18-day-alarm.ics",
        help="Output .ics path (default: gita-18-day-alarm.ics).",
    )
    p_ics.set_defaults(func=cmd_ics)

    p_notify = sub.add_parser("notify", help="Trigger a desktop notification for today's chapter.")
    p_notify.add_argument("--start", type=parse_date, help="Cycle start date (YYYY-MM-DD).")
    p_notify.add_argument("--date", type=parse_date, help="Target date (default: today).")
    p_notify.add_argument("--no-loop", action="store_true", help="Stop at Chapter 18.")
    p_notify.set_defaults(func=cmd_notify)

    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
