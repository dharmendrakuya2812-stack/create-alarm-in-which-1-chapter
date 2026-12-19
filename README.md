# Gita Daily Alarm — 1 Chapter Per Day Automation

An automated daily alarm and 18-day reading tracker to help you complete **one chapter of the Bhagavad Gita every day** (all 18 chapters, 700 verses), with automatic day-to-day progression, cycle looping, synthesized chime alarms, desktop notifications, and calendar alarm export (`.ics`).

## What's Included

- **Web Alarm App** ([`index.html`](index.html), [`styles.css`](styles.css), [`app.js`](app.js))
  - Zero dependencies and works offline (can be opened directly in a browser or hosted on GitHub Pages).
  - Live clock & countdown to your daily alarm time (default `06:00`).
  - Automatic **1 chapter per day** progression from your chosen start date, with optional auto-restart after Day 18 (or manual advance on completion).
  - Built-in synthesized alarm chimes via Web Audio API (**Temple Bell**, **Singing Bowl**, **Morning Chime**), preview modal, snooze (5 min), and optional browser notifications.
  - Interactive 18-day schedule, chapter summaries, daily reflection prompts, completion streak, verse counter (`0 / 700`), and light/dark mode.
  - One-click **Download .ics Alarm** generator (1, 2, or 4 cycles) for native phone/calendar alarms.
  - All settings and progress persist locally in `localStorage`.
- **Pre-generated 18-Day Calendar Alarm** ([`gita-18-day-alarm.ics`](gita-18-day-alarm.ics))
  - Ready to import into Google Calendar, Apple Calendar, Android Calendar, or Outlook (starts `2026-12-19` at `06:00` local time with a `VALARM` trigger at the exact start time).
  - To customize the date, time, or number of cycles, use the web app's **Download .ics Alarm** button or `scripts/gita_alarm.py ics`.
- **Python CLI & Cron Automation** ([`scripts/gita_alarm.py`](scripts/gita_alarm.py))
  - Zero third-party packages; runs with standard Python 3.
  - Supports printing today's chapter, listing the 18-day schedule, triggering desktop notifications (`notify-send` on Linux, `osascript` on macOS), and generating `.ics` alarm files.
- **Canonical Chapter Dataset** ([`data/gita-chapters.json`](data/gita-chapters.json) and [`data/gita-chapters.js`](data/gita-chapters.js))
  - All 18 chapters with Sanskrit title, transliteration, English title, verse count (total: 700), estimated reading time, summary, theme, and daily reflection prompt.

## Quick Start

### 1. Use the Web App
Open `index.html` directly in your browser (no build step or server required), or serve the folder locally:

```bash
python3 -m http.server 8000
# Open http://localhost:8000
```

Set your preferred **Daily Alarm Time**, **Cycle Start Date**, and **Alarm Chime**. Keep the tab open for in-browser alarms—or click **Download .ics Alarm** so your phone rings even when the browser is closed.

### 2. Import Alarms into Your Phone or Calendar
1. Open the web app and set your desired **Daily Alarm Time** and **Cycle Start Date**.
2. Choose 1, 2, or 4 cycles and click **Download .ics Alarm**.
3. Import the `.ics` file into **Google Calendar**, **Apple Calendar**, **Outlook**, or your mobile calendar app.

Each day gets its own event titled with the exact chapter, summary, reading time, reflection prompt, and a `VALARM` notification right at your alarm time.

### 3. Automate from Terminal / Cron / Task Scheduler

```bash
# Show today's chapter
python3 scripts/gita_alarm.py today --start 2026-12-19

# Print the full 18-day schedule
python3 scripts/gita_alarm.py list --start 2026-12-19

# Trigger a desktop notification (Linux/macOS)
python3 scripts/gita_alarm.py notify --start 2026-12-19

# Generate a custom .ics file (e.g., 5:30 AM for 2 cycles = 36 days)
python3 scripts/gita_alarm.py ics --start 2026-12-19 --time 05:30 --cycles 2 --output my-gita-alarm.ics
```

Example **cron** entry (runs every morning at 6:00 AM):

```cron
0 6 * * * /usr/bin/python3 /path/to/repo/scripts/gita_alarm.py notify --start 2026-12-19
```

> **Note:** Use `--no-loop` with `today` or `notify` if you want progression to stop at Chapter 18 instead of restarting at Chapter 1 on Day 19.

## Project Structure

```text
├── index.html                  # Daily Gita Alarm web app
├── styles.css                  # Responsive light/dark theme styling
├── app.js                      # Alarm scheduler, Web Audio chimes, tracker & .ics exporter
├── data/
│   ├── gita-chapters.json      # 18-chapter dataset (700 verses) for CLI & tools
│   └── gita-chapters.js        # Same dataset exposed for offline file:// browser usage
├── scripts/
│   └── gita_alarm.py           # Zero-dependency Python CLI & cron notifier
└── gita-18-day-alarm.ics       # Pre-generated 18-day sample alarm calendar (06:00 daily)
```
