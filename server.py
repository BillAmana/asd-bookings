"""Backend για τις κρατήσεις αιθουσών μελέτης (Flask + SQLite).

Εκτέλεση:  pip install flask  και μετά  python server.py
"""

import re
import secrets
import sqlite3
from contextlib import closing
from datetime import date, datetime
from pathlib import Path

from flask import Flask, abort, jsonify, request, send_from_directory

FOLDER = Path(__file__).resolve().parent
DB_PATH = FOLDER / "bookings.db"

# Μόνο αυτά τα αρχεία σερβίρονται στον browser.
PUBLIC_FILES = {"index.html", "kratisi.html", "style.css", "app.js"}

OPEN_HOUR, CLOSE_HOUR = 8, 22  # Ωράριο βιβλιοθήκης.
MAX_HOURS = 3

ROOMS = [
    {"id": 1, "name": "Αίθουσα Α1", "floor": "Ισόγειο", "capacity": 4,
     "equipment": ["Πρίζες σε κάθε θέση", "Ήσυχη ζώνη"]},
    {"id": 2, "name": "Αίθουσα Α2", "floor": "Ισόγειο", "capacity": 2,
     "equipment": ["Πρίζες", "Φωτισμός γραφείου"]},
    {"id": 3, "name": "Αίθουσα Β1", "floor": "1ος όροφος", "capacity": 6,
     "equipment": ["Πίνακας", "Προτζέκτορας", "Πρίζες"]},
    {"id": 4, "name": "Αίθουσα Β2", "floor": "1ος όροφος", "capacity": 4,
     "equipment": ["Πίνακας", "Πρίζες"]},
    {"id": 5, "name": "Αίθουσα Γ1", "floor": "2ος όροφος", "capacity": 6,
     "equipment": ["Οθόνη", "Πρίζες", "Ήσυχη ζώνη"]},
    {"id": 6, "name": "Αίθουσα Γ2", "floor": "2ος όροφος", "capacity": 6,
     "equipment": ["Πρίζες σε κάθε θέση", "Πίνακας", "Προτζέκτορας"]},
]
ROOM_IDS = {room["id"] for room in ROOMS}

# static_folder=None: το Flask δεν σερβίρει από μόνο του κανένα αρχείο.
app = Flask(__name__, static_folder=None)
app.config["MAX_CONTENT_LENGTH"] = 16 * 1024
app.json.ensure_ascii = False


# ---------- Βάση δεδομένων ----------
def connect():
    con = sqlite3.connect(DB_PATH)
    con.row_factory = sqlite3.Row
    return con


def init_db():
    with closing(connect()) as con, con:
        con.execute("""
            CREATE TABLE IF NOT EXISTS bookings (
                id    INTEGER PRIMARY KEY AUTOINCREMENT,
                code  TEXT    NOT NULL UNIQUE,
                room  INTEGER NOT NULL,
                date  TEXT    NOT NULL,
                time  TEXT    NOT NULL,
                name  TEXT    NOT NULL,
                email TEXT    NOT NULL,
                duration INTEGER NOT NULL DEFAULT 1,
                UNIQUE (room, date, time)
            )
        """)
        # Βάση από την προηγούμενη έκδοση: προσθήκη της στήλης duration.
        columns = [row["name"] for row in con.execute("PRAGMA table_info(bookings)")]
        if "duration" not in columns:
            con.execute("ALTER TABLE bookings ADD COLUMN duration INTEGER NOT NULL DEFAULT 1")


# ---------- Έλεγχοι ----------
def parse_date(value):
    """Επιστρέφει date αν το value είναι έγκυρο YYYY-MM-DD, αλλιώς None."""
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        return None


def parse_time(value):
    """Επιστρέφει (ώρα, λεπτά) αν το value είναι HH:MM εντός ωραρίου, αλλιώς None."""
    if not isinstance(value, str):
        return None
    match = re.fullmatch(r"([0-9]{2}):([0-5][0-9])", value)
    if not match:
        return None
    hour, minute = int(match[1]), int(match[2])
    if not OPEN_HOUR <= hour < CLOSE_HOUR:
        return None
    return hour, minute


def error(message, status=400):
    return jsonify({"error": message}), status


# ---------- Σελίδες ----------
@app.get("/")
def home():
    return send_from_directory(FOLDER, "index.html")


@app.get("/<filename>")
def public_file(filename):
    if filename not in PUBLIC_FILES:
        abort(404)
    return send_from_directory(FOLDER, filename)


# ---------- API ----------
@app.get("/api/rooms")
def get_rooms():
    day = request.args.get("date")
    time = parse_time(request.args.get("time"))
    if parse_date(day) is None:
        return error("Μη έγκυρη ημερομηνία. Χρησιμοποίησε τη μορφή YYYY-MM-DD.")
    if time is None:
        return error("Μη έγκυρη ώρα. Χρησιμοποίησε τη μορφή HH:MM, από 08:00 έως 21:59.")

    with closing(connect()) as con:
        rows = con.execute(
            "SELECT room FROM bookings WHERE date = ? "
            "AND CAST(substr(time, 1, 2) AS INTEGER) <= ? "
            "AND CAST(substr(time, 1, 2) AS INTEGER) + duration > ?",
            (day, time[0], time[0]),
        ).fetchall()
    taken = {row["room"] for row in rows}

    return jsonify([{**room, "free": room["id"] not in taken} for room in ROOMS])


@app.get("/api/bookings")
def get_bookings():
    with closing(connect()) as con:
        rows = con.execute(
            "SELECT room, date, time, duration, name FROM bookings ORDER BY date, time, room"
        ).fetchall()
    return jsonify([dict(row) for row in rows])


@app.post("/api/bookings")
def create_booking():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return error("Στείλε τα στοιχεία της κράτησης σε μορφή JSON.")

    room = data.get("room")
    day = data.get("date")
    time_text = data.get("time")
    name = data.get("name")
    email = data.get("email")

    # type(...) is int: απορρίπτει και τα true/false, "1", 1.5
    if type(room) is not int or room not in ROOM_IDS:
        return error("Η αίθουσα δεν υπάρχει.")

    parsed_day = parse_date(day)
    if parsed_day is None:
        return error("Μη έγκυρη ημερομηνία. Χρησιμοποίησε τη μορφή YYYY-MM-DD.")

    time = parse_time(time_text)
    if time is None or time[1] != 0:
        return error("Μη έγκυρη ώρα. Διάλεξε ακέραιη ώρα από 08:00 έως 21:00.")

    duration = data.get("duration", 1)
    if type(duration) is not int or not 1 <= duration <= MAX_HOURS:
        return error("Η διάρκεια πρέπει να είναι από 1 έως 3 ώρες.")
    if time[0] + duration > CLOSE_HOUR:
        return error("Η βιβλιοθήκη κλείνει στις 22:00.")

    now = datetime.now()
    if parsed_day < now.date():
        return error("Η ημερομηνία έχει περάσει.")
    if parsed_day == now.date() and time[0] <= now.hour:
        return error("Αυτή η ώρα έχει ήδη περάσει.")

    if not isinstance(name, str) or not name.strip():
        return error("Γράψε το όνομά σου.")
    if len(name.strip()) > 100:
        return error("Το όνομα είναι πολύ μεγάλο (έως 100 χαρακτήρες).")

    if (not isinstance(email, str) or len(email.strip()) > 254
            or not re.fullmatch(r"[^\s@]+@[^\s@.]+(\.[^\s@.]+)+", email.strip())):
        return error("Το email δεν είναι έγκυρο.")

    code = "ΒΙΒ-" + secrets.token_hex(4).upper()
    taken_message = "Η αίθουσα είναι ήδη κρατημένη αυτή την ώρα."
    try:
        with closing(connect()) as con, con:
            # Κλειδώνει τη βάση, ώστε έλεγχος και αποθήκευση να γίνουν χωρίς παρεμβολή.
            con.execute("BEGIN IMMEDIATE")
            overlap = con.execute(
                "SELECT 1 FROM bookings WHERE room = ? AND date = ? "
                "AND CAST(substr(time, 1, 2) AS INTEGER) < ? "
                "AND CAST(substr(time, 1, 2) AS INTEGER) + duration > ?",
                (room, day, time[0] + duration, time[0]),
            ).fetchone()
            if overlap:
                return error(taken_message, 409)
            con.execute(
                "INSERT INTO bookings (code, room, date, time, duration, name, email) "
                "VALUES (?, ?, ?, ?, ?, ?, ?)",
                (code, room, day, time_text, duration, name.strip(), email.strip()),
            )
    except sqlite3.IntegrityError:
        return error(taken_message, 409)

    return jsonify({"code": code}), 201


init_db()

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=8000)