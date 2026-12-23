"""
A one-shot Garmin Connect worker for AdminLife, built on python-garminconnect.

The Node server runs this once per operation, writes one JSON request to stdin
and reads one JSON reply from stdout. It keeps no state and writes no files:
tokens arrive in the request and any refreshed tokens go back in the reply, so
the server alone stores them (encrypted). Nothing is logged, and replies never
carry a credential or the library's own error text, which can echo a request.

Request:  {"op": "...", "tokens": "<token json>"?, ...op fields}
Reply:    {"ok": true, "result": {...}, "tokens": "<token json>"?}
          {"ok": false, "code": "<code>", "message": "<safe text>"}

Codes: bad_request, auth_failed, needs_mfa, session_expired, unavailable,
rate_limited, not_found, no_device, error.
"""

from __future__ import annotations

import json
import logging
import sys
from typing import Any

if sys.version_info < (3, 12):  # pragma: no cover - checked before any import of the library
    print(json.dumps({"ok": False, "code": "error", "message": "Python 3.12 or newer is required."}))
    sys.exit(0)

# The library logs at DEBUG; make sure nothing it says reaches stderr or a log drain.
logging.disable(logging.CRITICAL)

import garminconnect  # noqa: E402
from garminconnect import (  # noqa: E402
    GarminConnectAuthenticationError,
    GarminConnectConnectionError,
    GarminConnectNotFoundError,
    GarminConnectTooManyRequestsError,
)


class WorkerError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


SAFE_MESSAGES = {
    "auth_failed": "Garmin didn't accept that email and password.",
    "session_expired": "Your Garmin session has expired. Reconnect Garmin to carry on.",
    "unavailable": "Garmin Connect isn't responding right now.",
    "rate_limited": "Garmin is limiting requests. Try again in a few minutes.",
    "not_found": "Garmin couldn't find that item.",
    "no_device": "No Garmin device was found on your account.",
    "bad_request": "The request to the Garmin worker was malformed.",
    "error": "Something went wrong talking to Garmin.",
}


def fail(code: str) -> WorkerError:
    return WorkerError(code, SAFE_MESSAGES[code])


def _client(req: dict[str, Any]) -> garminconnect.Garmin:
    """A client logged in from the request's saved tokens."""
    tokens = req.get("tokens")
    if not isinstance(tokens, str) or not tokens:
        raise fail("session_expired")
    api = garminconnect.Garmin()
    try:
        api.login(tokens)
    except GarminConnectAuthenticationError:
        raise fail("session_expired") from None
    return api


def _dump(api: garminconnect.Garmin) -> str:
    return api.client.dumps()


def _id(raw: Any, name: str) -> int:
    if isinstance(raw, bool) or not isinstance(raw, int | str) or not str(raw).isdigit():
        raise fail("bad_request")
    return int(raw)


# ─── Operations ────────────────────────────────────────────────────────────────


def op_login(req: dict[str, Any]) -> dict[str, Any]:
    email, password = req.get("email"), req.get("password")
    if not isinstance(email, str) or not isinstance(password, str) or not email or not password:
        raise fail("bad_request")
    api = garminconnect.Garmin(email, password, return_on_mfa=True)
    try:
        status, state = api.login()
    except GarminConnectAuthenticationError:
        raise fail("auth_failed") from None
    if status == "needs_mfa":
        # JSON-serialisable per the library; the server encrypts it until the code comes.
        return {"result": {"status": "needs_mfa", "mfaState": json.dumps(state)}}
    return {"result": {"status": "connected", "displayName": api.get_full_name()}, "tokens": _dump(api)}


def op_resume_mfa(req: dict[str, Any]) -> dict[str, Any]:
    state, code = req.get("mfaState"), req.get("code")
    if not isinstance(state, str) or not isinstance(code, str) or not code.strip():
        raise fail("bad_request")
    api = garminconnect.Garmin(return_on_mfa=True)
    try:
        api.resume_login(json.loads(state), code.strip())
    except GarminConnectAuthenticationError:
        raise fail("auth_failed") from None
    return {"result": {"status": "connected", "displayName": api.get_full_name()}, "tokens": _dump(api)}


def op_create(req: dict[str, Any]) -> dict[str, Any]:
    api = _client(req)
    workout = req.get("workout")
    if not isinstance(workout, dict):
        raise fail("bad_request")
    out = api.upload_workout(workout)
    return {"result": {"workoutId": str(out["workoutId"])}, "tokens": _dump(api)}


def op_update(req: dict[str, Any]) -> dict[str, Any]:
    api = _client(req)
    workout = req.get("workout")
    if not isinstance(workout, dict):
        raise fail("bad_request")
    api.update_workout(_id(req.get("workoutId"), "workoutId"), workout)
    return {"result": {}, "tokens": _dump(api)}


def op_schedule(req: dict[str, Any]) -> dict[str, Any]:
    api = _client(req)
    date = req.get("date")
    if not isinstance(date, str):
        raise fail("bad_request")
    out = api.schedule_workout(_id(req.get("workoutId"), "workoutId"), date)
    schedule_id = (out or {}).get("workoutScheduleId") or (out or {}).get("scheduleId") or (out or {}).get("id")
    if schedule_id is None:
        raise fail("error")
    return {"result": {"scheduleId": str(schedule_id)}, "tokens": _dump(api)}


def op_unschedule(req: dict[str, Any]) -> dict[str, Any]:
    api = _client(req)
    try:
        api.unschedule_workout(_id(req.get("scheduleId"), "scheduleId"))
    except GarminConnectNotFoundError:
        pass  # Already gone from the calendar — the goal is met.
    return {"result": {}, "tokens": _dump(api)}


def _watch(api: garminconnect.Garmin) -> tuple[int, str | None]:
    """
    The device a workout should go to: Garmin's primary training device, else
    the first active device that can run running workouts. Never "last used",
    which is often a scale or other device that can't take a workout.
    """
    devices = api.get_devices() or []
    capable = {
        d.get("deviceId"): d
        for d in devices
        if d.get("workoutCapable") and d.get("runningWorkoutCapable") and d.get("deviceStatus", "active") == "active"
    }
    try:
        primary = ((api.get_primary_training_device() or {}).get("PrimaryTrainingDevice") or {}).get("deviceId")
    except GarminConnectNotFoundError:
        primary = None
    chosen = capable.get(primary) or next(iter(capable.values()), None)
    if not chosen:
        raise fail("no_device")
    return int(chosen["deviceId"]), chosen.get("displayName") or chosen.get("productDisplayName")


def op_push(req: dict[str, Any]) -> dict[str, Any]:
    api = _client(req)
    device_id, name = _watch(api)
    api.push_workout_to_device(_id(req.get("workoutId"), "workoutId"), device_id)
    return {"result": {"deviceName": name}, "tokens": _dump(api)}


# ─── Activities (reading finished runs back) ──────────────────────────────────
#
# Garmin's activity JSON is large and loosely shaped. Everything below picks out
# the few fields the app shows and returns them small and flat, so the server
# never stores Garmin's own objects. Every field is optional: a treadmill run
# has no track, an old watch no cadence.

MAX_TRACK_POINTS = 600
MAX_CHART_POINTS = 300
DATE_RE_LEN = 10


def _num(raw: Any) -> float | None:
    if isinstance(raw, bool) or not isinstance(raw, int | float):
        return None
    return float(raw)


def _date(raw: Any) -> str:
    if not isinstance(raw, str) or len(raw) < DATE_RE_LEN or raw[4] != "-" or raw[7] != "-":
        raise fail("bad_request")
    return raw[:DATE_RE_LEN]


def _workout_id(*sources: Any) -> str | None:
    """
    The Garmin workout an activity was run from, when it was started from one.
    Garmin has used more than one name for it across endpoints, so each likely
    key is tried in each likely place.
    """
    for src in sources:
        if not isinstance(src, dict):
            continue
        for key in ("workoutId", "associatedWorkoutId", "workoutID"):
            val = src.get(key)
            if isinstance(val, int | str) and not isinstance(val, bool) and str(val).isdigit() and int(val) > 0:
                return str(val)
    return None


def _type_key(a: dict[str, Any]) -> str:
    t = a.get("activityType") or a.get("activityTypeDTO") or {}
    return str(t.get("typeKey") or "other") if isinstance(t, dict) else "other"


def activity_brief(a: dict[str, Any]) -> dict[str, Any] | None:
    """One row of the activity list, reduced to what matching needs."""
    if not isinstance(a, dict) or not a.get("activityId"):
        return None
    return {
        "activityId": str(a["activityId"]),
        "name": str(a.get("activityName") or ""),
        "typeKey": _type_key(a),
        "startLocal": str(a.get("startTimeLocal") or ""),
        "startGMT": str(a.get("startTimeGMT") or ""),
        "distanceM": _num(a.get("distance")),
        "durationS": _num(a.get("duration")),
        "movingS": _num(a.get("movingDuration")),
        "avgHr": _num(a.get("averageHR")),
        "workoutId": _workout_id(a, a.get("metadataDTO"), a.get("summaryDTO")),
    }


def activity_summary(a: dict[str, Any]) -> dict[str, Any]:
    """The detail endpoint's summary block."""
    s = a.get("summaryDTO") or {}
    meta = a.get("metadataDTO") or {}
    cadence = s.get("averageRunCadence")
    if cadence is None:
        cadence = s.get("averageRunningCadenceInStepsPerMinute")
    return {
        "activityId": str(a.get("activityId") or ""),
        "name": str(a.get("activityName") or ""),
        "typeKey": _type_key(a),
        "startLocal": str(s.get("startTimeLocal") or ""),
        "startGMT": str(s.get("startTimeGMT") or ""),
        "distanceM": _num(s.get("distance")),
        "durationS": _num(s.get("duration")),
        "movingS": _num(s.get("movingDuration")),
        "elapsedS": _num(s.get("elapsedDuration")),
        "avgSpeed": _num(s.get("averageSpeed")),
        "maxSpeed": _num(s.get("maxSpeed")),
        "avgHr": _num(s.get("averageHR")),
        "maxHr": _num(s.get("maxHR")),
        "elevGainM": _num(s.get("elevationGain")),
        "elevLossM": _num(s.get("elevationLoss")),
        "cadence": _num(cadence),
        "calories": _num(s.get("calories")),
        "aerobicTE": _num(s.get("trainingEffect")),
        "anaerobicTE": _num(s.get("anaerobicTrainingEffect")),
        "teLabel": str(s.get("trainingEffectLabel") or "") or None,
        "workoutId": _workout_id(a, meta, s),
        "deviceName": str((meta.get("deviceMetaDataDTO") or {}).get("deviceName") or "") or None,
    }


def activity_laps(splits: Any) -> list[dict[str, Any]]:
    laps = (splits or {}).get("lapDTOs") if isinstance(splits, dict) else None
    out = []
    for i, lap in enumerate(laps or []):
        if not isinstance(lap, dict):
            continue
        step = lap.get("wktStepIndex")
        out.append(
            {
                "index": i,
                "distanceM": _num(lap.get("distance")),
                "durationS": _num(lap.get("duration")),
                "movingS": _num(lap.get("movingDuration")),
                "avgSpeed": _num(lap.get("averageSpeed")),
                "avgHr": _num(lap.get("averageHR")),
                "maxHr": _num(lap.get("maxHR")),
                "elevGainM": _num(lap.get("elevationGain")),
                "intensity": str(lap.get("intensityType") or "") or None,
                "stepIndex": int(step) if isinstance(step, int) and not isinstance(step, bool) else None,
            }
        )
    return out


def activity_zones(raw: Any) -> list[dict[str, Any]]:
    out = []
    for z in raw if isinstance(raw, list) else []:
        if not isinstance(z, dict) or not isinstance(z.get("zoneNumber"), int):
            continue
        out.append(
            {
                "zone": z["zoneNumber"],
                "seconds": _num(z.get("secsInZone")) or 0.0,
                "lowBpm": _num(z.get("zoneLowBoundary")),
            }
        )
    return sorted(out, key=lambda z: z["zone"])


def _thin(items: list[Any], most: int) -> list[Any]:
    if len(items) <= most:
        return items
    step = len(items) / most
    picked = [items[int(i * step)] for i in range(most)]
    picked[-1] = items[-1]
    return picked


def activity_track(details: Any) -> list[list[float]]:
    """The GPS line as [lng, lat] pairs — the order the app's maps take."""
    poly = ((details or {}).get("geoPolylineDTO") or {}).get("polyline") if isinstance(details, dict) else None
    pts = []
    for p in poly or []:
        if not isinstance(p, dict):
            continue
        lat, lng = _num(p.get("lat")), _num(p.get("lon"))
        if lat is None or lng is None or (lat == 0 and lng == 0):
            continue
        pts.append([round(lng, 6), round(lat, 6)])
    return _thin(pts, MAX_TRACK_POINTS)


CHART_KEYS = {
    "t": ("sumElapsedDuration", "sumDuration"),
    "d": ("sumDistance",),
    "hr": ("directHeartRate",),
    "speed": ("directSpeed",),
    "elev": ("directElevation",),
}


def activity_chart(details: Any) -> dict[str, list[float | None]]:
    """Time, distance, HR, speed and elevation, sampled together."""
    if not isinstance(details, dict):
        return {}
    index: dict[str, int] = {}
    for d in details.get("metricDescriptors") or []:
        if isinstance(d, dict) and isinstance(d.get("key"), str) and isinstance(d.get("metricsIndex"), int):
            index[d["key"]] = d["metricsIndex"]
    cols = {name: next((index[k] for k in keys if k in index), None) for name, keys in CHART_KEYS.items()}
    if cols["t"] is None:
        return {}
    rows = [r.get("metrics") for r in details.get("activityDetailMetrics") or [] if isinstance(r, dict)]
    rows = _thin([r for r in rows if isinstance(r, list)], MAX_CHART_POINTS)
    out: dict[str, list[float | None]] = {}
    for name, col in cols.items():
        if col is None:
            continue
        series = [_num(r[col]) if col < len(r) else None for r in rows]
        if any(v is not None for v in series):
            out[name] = [round(v, 2) if v is not None else None for v in series]
    return out if "t" in out else {}


def op_list_activities(req: dict[str, Any]) -> dict[str, Any]:
    api = _client(req)
    start, end = _date(req.get("from")), _date(req.get("to"))
    rows = api.get_activities_by_date(start, end) or []
    briefs = [b for b in (activity_brief(a) for a in rows) if b]
    return {"result": {"activities": briefs}, "tokens": _dump(api)}


def op_get_activity(req: dict[str, Any]) -> dict[str, Any]:
    """
    One activity in full. The summary must come back; the rest are extras, so a
    run with no GPS or no HR still links, just with less to show.
    """
    api = _client(req)
    activity_id = str(_id(req.get("activityId"), "activityId"))
    summary = activity_summary(api.get_activity(activity_id) or {})

    def extra(fn: Any, *args: Any) -> Any:
        try:
            return fn(*args)
        except GarminConnectAuthenticationError:
            raise
        except Exception:
            return None

    laps = activity_laps(extra(api.get_activity_splits, activity_id))
    zones = activity_zones(extra(api.get_activity_hr_in_timezones, activity_id))
    details = extra(api.get_activity_details, activity_id, MAX_CHART_POINTS * 4, MAX_TRACK_POINTS * 2)
    return {
        "result": {
            "summary": summary,
            "laps": laps,
            "zones": zones,
            "track": activity_track(details),
            "chart": activity_chart(details),
        },
        "tokens": _dump(api),
    }


MAX_CALORIE_DAYS = 14


def op_daily_calories(req: dict[str, Any]) -> dict[str, Any]:
    """
    Each day's total calories burned (resting plus active) from Garmin's daily
    summary. A day Garmin has no figure for is left out rather than sent as zero.
    One day failing doesn't sink the rest; a rejected session still does.
    """
    raw = req.get("dates")
    if not isinstance(raw, list) or not raw or len(raw) > MAX_CALORIE_DAYS:
        raise fail("bad_request")
    dates = [_date(d) for d in raw]
    api = _client(req)
    days = []
    for d in dates:
        try:
            summary = api.get_user_summary(d) or {}
        except GarminConnectAuthenticationError:
            raise
        except Exception:
            continue
        kcal = _num(summary.get("totalKilocalories")) if isinstance(summary, dict) else None
        if kcal is not None and kcal > 0:
            days.append({"date": d, "kcal": round(kcal)})
    return {"result": {"days": days}, "tokens": _dump(api)}


def op_daily_steps(req: dict[str, Any]) -> dict[str, Any]:
    """
    Each day's step total over a date range, in one Garmin call. Today's total
    is whatever the watch has synced so far. A day with no figure, or zero (the
    watch wasn't worn), is left out so it reads as unknown rather than idle.
    """
    start, end = _date(req.get("from")), _date(req.get("to"))
    api = _client(req)
    rows = api.get_daily_steps(start, end) or []
    days = []
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict) or not isinstance(row.get("calendarDate"), str):
            continue
        steps = _num(row.get("totalSteps"))
        if steps is not None and steps > 0:
            days.append({"date": row["calendarDate"][:DATE_RE_LEN], "steps": round(steps)})
    return {"result": {"days": days}, "tokens": _dump(api)}


# ─── Long-term history ────────────────────────────────────────────────────────
#
# Steps, sleep, calories burned and resting heart rate for a stretch of days,
# from Garmin's range endpoints: a handful of calls for the whole stretch rather
# than one per day, which is what makes reading back years affordable.

MAX_HISTORY_DAYS = 84


def _day_key(raw: Any) -> str | None:
    if not isinstance(raw, str) or len(raw) < DATE_RE_LEN or raw[4] != "-" or raw[7] != "-":
        return None
    return raw[:DATE_RE_LEN]


def _positive(raw: Any) -> float | None:
    val = _num(raw)
    return val if val is not None and val > 0 else None


def history_steps(rows: Any) -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict):
            continue
        day, steps = _day_key(row.get("calendarDate")), _positive(row.get("totalSteps"))
        if day and steps is not None:
            out[day] = {"steps": round(steps)}
    return out


def history_sleep(rows: Any) -> dict[str, dict[str, Any]]:
    """Minutes asleep and, where the watch scores it, the sleep score."""
    out: dict[str, dict[str, Any]] = {}
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict):
            continue
        day = _day_key(row.get("calendarDate"))
        # Garmin nests the figures under "values" on this endpoint; older
        # replies had them on the row itself.
        vals = row.get("values") if isinstance(row.get("values"), dict) else row
        seconds = _positive(vals.get("totalSleepTimeInSeconds"))
        if seconds is None:
            seconds = _positive(vals.get("sleepTimeSeconds"))
        if not day or seconds is None:
            continue
        fields: dict[str, Any] = {"sleepMin": round(seconds / 60)}
        score = _positive(vals.get("sleepScore"))
        if score is None:
            score = _positive(vals.get("overallSleepScore"))
        if score is not None:
            fields["sleepScore"] = round(score)
        for key, src in (
            ("deepMin", "deepTime"),
            ("remMin", "remTime"),
            ("lightMin", "lightTime"),
            ("awakeMin", "awakeTime"),
        ):
            secs = _num(vals.get(src))
            if secs is not None and secs >= 0:
                fields[key] = round(secs / 60)
        need = _positive(vals.get("sleepNeed"))
        if need is not None:
            fields["sleepNeedMin"] = round(need)
        # "Local" millis are the wall clock written as if it were UTC.
        for key, src in (("bedtime", "localSleepStartTimeInMillis"), ("wakeTime", "localSleepEndTimeInMillis")):
            clock = _clock_minutes(vals.get(src))
            if clock is not None:
                fields[key] = clock
        charge = _num(vals.get("bodyBatteryChange"))
        if charge is not None:
            fields["bbCharge"] = round(charge)
        resp = _positive(vals.get("respiration"))
        if resp is not None:
            fields["sleepResp"] = round(resp, 1)
        out[day] = fields
    return out


def _clock_minutes(raw: Any) -> int | None:
    """Minutes past midnight of a wall-clock timestamp in millis."""
    ms = _positive(raw)
    if ms is None:
        return None
    from datetime import datetime, timezone

    t = datetime.fromtimestamp(ms / 1000, tz=timezone.utc)
    return t.hour * 60 + t.minute


def _values(row: dict[str, Any]) -> dict[str, Any]:
    """The user-summary series nest each day's figures under "values"."""
    vals = row.get("values")
    return vals if isinstance(vals, dict) else row


def history_hrv(reply: Any) -> dict[str, dict[str, Any]]:
    """Overnight HRV, its 7-day average and the personal "balanced" band."""
    out: dict[str, dict[str, Any]] = {}
    rows = reply.get("hrvSummaries") if isinstance(reply, dict) else None
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict):
            continue
        day = _day_key(row.get("calendarDate"))
        if not day:
            continue
        fields: dict[str, Any] = {}
        for key, src in (("hrv", "lastNightAvg"), ("hrvWeek", "weeklyAvg")):
            val = _positive(row.get(src))
            if val is not None:
                fields[key] = round(val)
        base = row.get("baseline") if isinstance(row.get("baseline"), dict) else {}
        for key, src in (("hrvLow", "balancedLow"), ("hrvHigh", "balancedUpper")):
            val = _positive(base.get(src))
            if val is not None:
                fields[key] = round(val)
        if isinstance(row.get("status"), str) and row["status"]:
            fields["hrvStatus"] = row["status"]
        if fields:
            out[day] = fields
    return out


def history_readiness(rows: Any) -> dict[str, dict[str, Any]]:
    """
    The morning training readiness score. Garmin recalculates through the day;
    the first one is the score you wake up to, so that one is kept.
    """
    first: dict[str, tuple[str, float]] = {}
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict):
            continue
        day, score = _day_key(row.get("calendarDate")), _num(row.get("score"))
        if not day or score is None or score < 0:
            continue
        stamp = str(row.get("timestampLocal") or row.get("timestamp") or "")
        if day not in first or stamp < first[day][0]:
            first[day] = (stamp, score)
    return {day: {"readiness": round(score)} for day, (_, score) in first.items()}


def history_stress(rows: Any) -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict):
            continue
        day, level = _day_key(row.get("calendarDate")), _positive(_values(row).get("overallStressLevel"))
        if day and level is not None:
            out[day] = {"stress": round(level)}
    return out


def history_body_battery(rows: Any) -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict):
            continue
        day, vals = _day_key(row.get("calendarDate")), _values(row)
        high, low = _num(vals.get("highBodyBattery")), _num(vals.get("lowBodyBattery"))
        if not day or high is None or high <= 0:
            continue
        fields: dict[str, Any] = {"bbHigh": round(high)}
        if low is not None and low >= 0:
            fields["bbLow"] = round(low)
        out[day] = fields
    return out


def history_intensity(rows: Any) -> dict[str, dict[str, Any]]:
    """Moderate and vigorous minutes. Zero is a real answer here, so it's kept."""
    out: dict[str, dict[str, Any]] = {}
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict):
            continue
        day, vals = _day_key(row.get("calendarDate")), _values(row)
        mod, vig = _num(vals.get("moderateValue")), _num(vals.get("vigorousValue"))
        if not day or (mod is None and vig is None):
            continue
        out[day] = {"modMin": round(max(mod or 0, 0)), "vigMin": round(max(vig or 0, 0))}
    return out


def _primary_rows(report: Any) -> list[Any]:
    """Rows keyed by device id: the primary training device's, else the longest."""
    if not isinstance(report, dict):
        return []
    lists = [v for v in report.values() if isinstance(v, list)]
    for rows in lists:
        if any(isinstance(r, dict) and r.get("primaryTrainingDevice") for r in rows):
            return rows
    return max(lists, key=len, default=[])


def history_load(reply: Any) -> dict[str, dict[str, Any]]:
    """Acute (7-day) and chronic (4-week) training load, and Garmin's training status."""
    out: dict[str, dict[str, Any]] = {}
    report = reply.get("reportData") if isinstance(reply, dict) else None
    for row in _primary_rows(report):
        if not isinstance(row, dict):
            continue
        day = _day_key(row.get("calendarDate"))
        if not day:
            continue
        fields: dict[str, Any] = {}
        acute = row.get("acuteTrainingLoadDTO") if isinstance(row.get("acuteTrainingLoadDTO"), dict) else {}
        a, c = _num(acute.get("dailyTrainingLoadAcute")), _num(acute.get("dailyTrainingLoadChronic"))
        if a is not None and a >= 0:
            fields["acuteLoad"] = round(a)
        if c is not None and c >= 0:
            fields["chronicLoad"] = round(c)
        phrase = row.get("trainingStatusFeedbackPhrase")
        if isinstance(phrase, str) and phrase:
            fields["trainingStatus"] = phrase
        if fields:
            out[day] = fields
    return out


def history_endurance(reply: Any) -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    groups = reply.get("groupMap") if isinstance(reply, dict) else None
    for key, group in (groups.items() if isinstance(groups, dict) else []):
        day = _day_key(key)
        val = _positive(group.get("groupAverage")) if isinstance(group, dict) else None
        if day and val is not None:
            out[day] = {"endurance": round(val)}
    return out


def history_hill(reply: Any) -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    rows = reply.get("hillScoreDTOList") if isinstance(reply, dict) else None
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict) or row.get("primaryTrainingDevice") is False:
            continue
        day, val = _day_key(row.get("calendarDate")), _positive(row.get("overallScore"))
        if day and val is not None:
            out[day] = {"hillScore": round(val)}
    return out


def history_vo2(rows: Any) -> dict[str, dict[str, Any]]:
    """VO2 max on the days the watch changed it (it isn't re-sent every day)."""
    out: dict[str, dict[str, Any]] = {}
    for row in rows if isinstance(rows, list) else []:
        gen = row.get("generic") if isinstance(row, dict) else None
        if not isinstance(gen, dict):
            continue
        day = _day_key(gen.get("calendarDate"))
        val = _positive(gen.get("vo2MaxPreciseValue")) or _positive(gen.get("vo2MaxValue"))
        if day and val is not None:
            out[day] = {"vo2max": round(val, 1)}
    return out


def history_race(reply: Any) -> dict[str, dict[str, Any]]:
    """Garmin's predicted 5K time (seconds) on each day it has one."""
    rows = reply
    if isinstance(reply, dict):
        found = next((v for v in reply.values() if isinstance(v, list)), None)
        rows = found if found is not None else [reply]
    out: dict[str, dict[str, Any]] = {}
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict):
            continue
        day = _day_key(row.get("calendarDate") or row.get("toCalendarDate") or row.get("fromCalendarDate"))
        secs = _positive(row.get("time5K"))
        if day and secs is not None:
            out[day] = {"race5k": round(secs)}
    return out


# Garmin's user-summary series answer at most 28 days a call.
SUMMARY_CHUNK_DAYS = 28


def _chunked(fetch: Any, start: str, end: str) -> list[Any]:
    from datetime import date as _d, timedelta

    rows: list[Any] = []
    cur, last = _d.fromisoformat(start), _d.fromisoformat(end)
    while cur <= last:
        stop = min(cur + timedelta(days=SUMMARY_CHUNK_DAYS - 1), last)
        got = fetch(cur.isoformat(), stop.isoformat())
        if isinstance(got, list):
            rows.extend(got)
        cur = stop + timedelta(days=1)
    return rows


def history_calories(rows: Any) -> dict[str, dict[str, Any]]:
    """
    Whole-day calories burned, with the active part alongside. A day with no
    resting figure isn't a whole day's total, so it's left out.
    """
    out: dict[str, dict[str, Any]] = {}
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict):
            continue
        day, resting = _day_key(row.get("calendarDate")), _positive(row.get("resting"))
        if not day or resting is None:
            continue
        active = _num(row.get("active")) or 0.0
        out[day] = {"kcal": round(resting + max(active, 0.0)), "activeKcal": round(max(active, 0.0))}
    return out


def history_rhr(rows: Any) -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict):
            continue
        day, bpm = _day_key(row.get("calendarDate")), _positive(row.get("value"))
        if day and bpm is not None:
            out[day] = {"restingHr": round(bpm)}
    return out


def op_daily_history(req: dict[str, Any]) -> dict[str, Any]:
    """
    Every day from–to that Garmin has anything for, with whichever of steps,
    sleep, calories and resting heart rate it has. One measure failing doesn't
    sink the others — it's named in `failed` — but a rejected session or a rate
    limit stops the lot, so the caller can try the stretch again later.
    """
    from datetime import date as _d

    start, end = _date(req.get("from")), _date(req.get("to"))
    try:
        span = (_d.fromisoformat(end) - _d.fromisoformat(start)).days + 1
    except ValueError:
        raise fail("bad_request") from None
    if span < 1 or span > MAX_HISTORY_DAYS:
        raise fail("bad_request")
    api = _client(req)
    parts = (
        ("steps", api.get_daily_steps, history_steps),
        ("sleep", api.get_sleep_daily, history_sleep),
        ("calories", api.get_calories_daily, history_calories),
        ("restingHr", api.get_rhr_daily, history_rhr),
        ("hrv", api.get_hrv_data_range, history_hrv),
        ("readiness", api.get_training_readiness_range, history_readiness),
        ("stress", lambda a, b: _chunked(api.get_daily_stress_stats, a, b), history_stress),
        ("bodyBattery", lambda a, b: _chunked(api.get_daily_body_battery_stats, a, b), history_body_battery),
        ("intensity", lambda a, b: _chunked(api.get_daily_intensity_minutes_stats, a, b), history_intensity),
        ("load", api.get_weekly_training_status, history_load),
        ("endurance", lambda a, b: api.get_endurance_score(a, b, "daily"), history_endurance),
        ("hill", api.get_hill_score, history_hill),
        ("vo2max", api.get_max_metrics_range, history_vo2),
        ("race", lambda a, b: api.get_race_predictions(a, b, "daily"), history_race),
    )
    days: dict[str, dict[str, Any]] = {}
    failed = []
    # A dozen-odd calls one after another would crowd the 25 s the server
    # allows, so they go a few at a time.
    from concurrent.futures import ThreadPoolExecutor

    with ThreadPoolExecutor(max_workers=4) as pool:
        futures = [(name, shape, pool.submit(fetch, start, end)) for name, fetch, shape in parts]
        for name, shape, future in futures:
            try:
                found = shape(future.result())
            except (GarminConnectAuthenticationError, GarminConnectTooManyRequestsError):
                raise
            except GarminConnectConnectionError as e:
                if getattr(getattr(e, "response", None), "status_code", None) in (401, 403, 429):
                    raise
                failed.append(name)
                continue
            except Exception:
                failed.append(name)
                continue
            for day, fields in found.items():
                if start <= day <= end:
                    days.setdefault(day, {"date": day}).update(fields)
    return {
        "result": {"days": [days[d] for d in sorted(days)], "failed": failed},
        "tokens": _dump(api),
    }


# --- Fitness snapshot ------------------------------------------------------
# Where things stand today, for the coaching page: the figures Garmin only
# keeps as "latest" (training status, load balance, race predictions, zones,
# fitness age) and the last twelve weeks of activities. Each piece is read on
# its own, so one Garmin endpoint having a bad day leaves the rest standing.

SNAPSHOT_ACTIVITY_DAYS = 84
# Garmin's personal-record type ids for running, and what they measure.
RUNNING_PRS = {1: "1k", 2: "mile", 3: "5k", 4: "10k", 5: "half", 6: "marathon", 7: "longestRun"}


def _pick(src: Any, *keys: str) -> dict[str, Any]:
    """The plain numbers and strings among `keys`, leaving out what's missing."""
    if not isinstance(src, dict):
        return {}
    out: dict[str, Any] = {}
    for k in keys:
        v = src.get(k)
        if isinstance(v, bool) or v is None:
            continue
        if isinstance(v, int | float | str):
            out[k] = v
    return out


def _primary(dto_map: Any) -> dict[str, Any]:
    """A {deviceId: dto} map's entry for the primary training device."""
    if not isinstance(dto_map, dict):
        return {}
    dtos = [v for v in dto_map.values() if isinstance(v, dict)]
    for dto in dtos:
        if dto.get("primaryTrainingDevice"):
            return dto
    return dtos[0] if dtos else {}


def snap_profile(raw: Any) -> dict[str, Any]:
    data = raw.get("userData") if isinstance(raw, dict) else None
    if not isinstance(data, dict):
        return {}
    out = _pick(data, "gender", "birthDate", "lactateThresholdHeartRate")
    weight, height = _positive(data.get("weight")), _positive(data.get("height"))
    if weight is not None:
        out["weightKg"] = round(weight / 1000, 1)
    if height is not None:
        out["heightCm"] = round(height, 1)
    # Garmin keeps threshold speed in tenths of a metre per second.
    speed = _positive(data.get("lactateThresholdSpeed"))
    if speed is not None:
        out["thresholdSpeed"] = round(speed * 10, 3)
    return out


def snap_zones(raw: Any) -> dict[str, Any]:
    rows = [r for r in raw if isinstance(r, dict)] if isinstance(raw, list) else []
    row = next((r for r in rows if r.get("sport") == "RUNNING"), None) or next(
        (r for r in rows if r.get("sport") == "DEFAULT"), None
    ) or (rows[0] if rows else None)
    return _pick(row, "zone1Floor", "zone2Floor", "zone3Floor", "zone4Floor", "zone5Floor", "maxHeartRateUsed", "trainingMethod")


def snap_status(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict):
        return {}
    out: dict[str, Any] = {}
    status = _primary((raw.get("mostRecentTrainingStatus") or {}).get("latestTrainingStatusData"))
    if status:
        out["status"] = _pick(status, "calendarDate", "sinceDate", "trainingStatusFeedbackPhrase", "fitnessTrend")
        out["status"]["paused"] = bool(status.get("trainingPaused"))
        out["acute"] = _pick(
            status.get("acuteTrainingLoadDTO"),
            "acwrStatus",
            "dailyAcuteChronicWorkloadRatio",
            "dailyTrainingLoadAcute",
            "dailyTrainingLoadChronic",
            "minTrainingLoadChronic",
            "maxTrainingLoadChronic",
        )
    balance = _primary((raw.get("mostRecentTrainingLoadBalance") or {}).get("metricsTrainingLoadBalanceDTOMap"))
    if balance:
        out["balance"] = _pick(
            balance,
            "monthlyLoadAerobicLow",
            "monthlyLoadAerobicHigh",
            "monthlyLoadAnaerobic",
            "monthlyLoadAerobicLowTargetMin",
            "monthlyLoadAerobicLowTargetMax",
            "monthlyLoadAerobicHighTargetMin",
            "monthlyLoadAerobicHighTargetMax",
            "monthlyLoadAnaerobicTargetMin",
            "monthlyLoadAnaerobicTargetMax",
            "trainingBalanceFeedbackPhrase",
        )
    return out


def snap_vo2(raw: Any) -> dict[str, Any]:
    gen = raw.get("generic") if isinstance(raw, dict) else None
    return _pick(gen, "calendarDate", "vo2MaxPreciseValue", "vo2MaxValue", "sport")


def snap_endurance(raw: Any) -> dict[str, Any]:
    dto = raw.get("enduranceScoreDTO") if isinstance(raw, dict) else None
    out = _pick(
        dto if isinstance(dto, dict) else raw,
        "calendarDate",
        "overallScore",
        "classification",
        "classificationLowerLimitIntermediate",
        "classificationLowerLimitTrained",
        "classificationLowerLimitWellTrained",
        "classificationLowerLimitExpert",
        "classificationLowerLimitSuperior",
        "classificationLowerLimitElite",
    )
    return out


def snap_hill(raw: Any) -> dict[str, Any]:
    rows = raw.get("hillScoreDTOList") if isinstance(raw, dict) else None
    row = raw if isinstance(raw, dict) and "overallScore" in raw else None
    if row is None and isinstance(rows, list) and rows:
        row = rows[-1]
    return _pick(row, "calendarDate", "overallScore", "strengthScore", "enduranceScore", "hillScoreClassificationId")


def snap_fitness_age(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict):
        return {}
    out = _pick(raw, "chronologicalAge", "fitnessAge", "achievableFitnessAge")
    comps = raw.get("components")
    if isinstance(comps, dict):
        out["components"] = {
            k: _pick(v, "value", "targetValue", "potentialAge", "priority", "improvementValue")
            for k, v in comps.items()
            if isinstance(v, dict)
        }
    return out


def snap_readiness(raw: Any) -> dict[str, Any]:
    rows = [r for r in raw if isinstance(r, dict)] if isinstance(raw, list) else []
    if isinstance(raw, dict):
        rows = [raw]
    if not rows:
        return {}
    latest = max(rows, key=lambda r: str(r.get("timestampLocal") or r.get("timestamp") or ""))
    return _pick(
        latest,
        "calendarDate",
        "timestampLocal",
        "score",
        "level",
        "feedbackShort",
        "feedbackLong",
        "recoveryTime",
        "sleepScore",
        "sleepScoreFactorPercent",
        "recoveryTimeFactorPercent",
        "acwrFactorPercent",
        "stressHistoryFactorPercent",
        "hrvFactorPercent",
        "sleepHistoryFactorPercent",
        "hrvWeeklyAverage",
        "acuteLoad",
    )


def snap_activity(a: Any) -> dict[str, Any] | None:
    if not isinstance(a, dict) or not a.get("activityId"):
        return None
    out: dict[str, Any] = {
        "activityId": str(a["activityId"]),
        "name": str(a.get("activityName") or ""),
        "typeKey": _type_key(a),
        "startLocal": str(a.get("startTimeLocal") or ""),
    }
    for key, src in (
        ("distanceM", "distance"),
        ("durationS", "duration"),
        ("movingS", "movingDuration"),
        ("avgSpeed", "averageSpeed"),
        ("avgHr", "averageHR"),
        ("maxHr", "maxHR"),
        ("cadence", "averageRunningCadenceInStepsPerMinute"),
        ("aerobicTE", "aerobicTrainingEffect"),
        ("anaerobicTE", "anaerobicTrainingEffect"),
        ("load", "activityTrainingLoad"),
        ("elevationGain", "elevationGain"),
        ("calories", "calories"),
        ("groundContact", "avgGroundContactTime"),
        ("verticalRatio", "avgVerticalRatio"),
        ("strideLength", "avgStrideLength"),
    ):
        val = _num(a.get(src))
        if val is not None:
            out[key] = round(val, 2)
    zones = [_num(a.get(f"hrTimeInZone_{i}")) for i in range(1, 6)]
    if any(z is not None for z in zones):
        out["zoneS"] = [round(z or 0) for z in zones]
    label = a.get("trainingEffectLabel")
    if isinstance(label, str) and label:
        out["effect"] = label
    return out


def snap_prs(raw: Any) -> list[dict[str, Any]]:
    out = []
    for p in raw if isinstance(raw, list) else []:
        if not isinstance(p, dict) or p.get("typeId") not in RUNNING_PRS:
            continue
        val = _positive(p.get("value"))
        if val is None:
            continue
        out.append(
            {
                "kind": RUNNING_PRS[p["typeId"]],
                "value": round(val, 1),
                "date": _day_key(p.get("prStartTimeLocalFormatted") or p.get("activityStartDateTimeLocal")),
            }
        )
    return out


def snap_body(raw: Any) -> list[dict[str, Any]]:
    """
    Weigh-ins, oldest first: weight, and from a smart scale (Index S2) body fat,
    muscle and bone. A weight typed in by hand has no body fat, and stays in
    so the latest weight is still known.
    """
    rows = raw.get("dateWeightList") if isinstance(raw, dict) else None
    out: dict[str, dict[str, Any]] = {}
    for r in rows if isinstance(rows, list) else []:
        if not isinstance(r, dict):
            continue
        day, grams = _day_key(r.get("calendarDate")), _positive(r.get("weight"))
        if not day or grams is None:
            continue
        row: dict[str, Any] = {"date": day, "weightKg": round(grams / 1000, 1)}
        fat = _positive(r.get("bodyFat"))
        if fat is not None and fat < 70:
            row["bodyFat"] = round(fat, 1)
        for key, src in (("muscleKg", "muscleMass"), ("boneKg", "boneMass")):
            val = _positive(r.get(src))
            if val is not None:
                row[key] = round(val / 1000, 1)
        # One a day: a scale reading beats a hand-typed weight.
        if day not in out or ("bodyFat" in row and "bodyFat" not in out[day]):
            out[day] = row
    return [out[d] for d in sorted(out)][-150:]


def op_fitness_snapshot(req: dict[str, Any]) -> dict[str, Any]:
    """
    Where every fitness measure stands today. A piece Garmin won't give is
    named in `failed` and left out; a rejected session or a rate limit stops
    the lot.
    """
    from concurrent.futures import ThreadPoolExecutor
    from datetime import date as _d, timedelta

    today = _date(req.get("today"))
    since = (_d.fromisoformat(today) - timedelta(days=SNAPSHOT_ACTIVITY_DAYS - 1)).isoformat()
    api = _client(req)
    parts = {
        "profile": (api.get_user_profile, snap_profile),
        "zones": (api.get_heart_rate_zones, snap_zones),
        "training": (lambda: api.get_training_status(today), snap_status),
        "vo2max": (lambda: api.get_max_metrics_latest(today), snap_vo2),
        "race": (api.get_race_predictions, lambda r: _pick(r, "time5K", "time10K", "timeHalfMarathon", "timeMarathon")),
        "endurance": (lambda: api.get_endurance_score(today), snap_endurance),
        "hill": (lambda: api.get_hill_score(today), snap_hill),
        "fitnessAge": (lambda: api.get_fitnessage_data(today), snap_fitness_age),
        "readiness": (lambda: api.get_training_readiness(today), snap_readiness),
        "activities": (
            lambda: api.get_activities_by_date(since, today),
            lambda rows: [x for x in (snap_activity(a) for a in (rows if isinstance(rows, list) else [])) if x],
        ),
        "records": (api.get_personal_record, snap_prs),
        "body": (
            lambda: api.get_body_composition((_d.fromisoformat(today) - timedelta(days=365)).isoformat(), today),
            snap_body,
        ),
    }
    result: dict[str, Any] = {"today": today}
    failed = []
    with ThreadPoolExecutor(max_workers=4) as pool:
        futures = {name: (shape, pool.submit(fetch)) for name, (fetch, shape) in parts.items()}
        for name, (shape, future) in futures.items():
            try:
                result[name] = shape(future.result())
            except (GarminConnectAuthenticationError, GarminConnectTooManyRequestsError):
                raise
            except GarminConnectConnectionError as e:
                if getattr(getattr(e, "response", None), "status_code", None) in (401, 403, 429):
                    raise
                failed.append(name)
            except Exception:
                failed.append(name)
    result["failed"] = failed
    return {"result": result, "tokens": _dump(api)}


OPS = {
    "daily_calories": op_daily_calories,
    "daily_steps": op_daily_steps,
    "daily_history": op_daily_history,
    "fitness_snapshot": op_fitness_snapshot,
    "list_activities": op_list_activities,
    "get_activity": op_get_activity,
    "login": op_login,
    "resume_mfa": op_resume_mfa,
    "create": op_create,
    "update": op_update,
    "schedule": op_schedule,
    "unschedule": op_unschedule,
    "push": op_push,
}


def handle(req: Any) -> dict[str, Any]:
    """One request → one reply. Never raises; never echoes library errors."""
    try:
        if not isinstance(req, dict) or req.get("op") not in OPS:
            raise fail("bad_request")
        return {"ok": True, **OPS[req["op"]](req)}
    except WorkerError as e:
        return {"ok": False, "code": e.code, "message": e.message}
    except GarminConnectAuthenticationError:
        return {"ok": False, "code": "session_expired", "message": SAFE_MESSAGES["session_expired"]}
    except GarminConnectTooManyRequestsError:
        return {"ok": False, "code": "rate_limited", "message": SAFE_MESSAGES["rate_limited"]}
    except GarminConnectNotFoundError:
        return {"ok": False, "code": "not_found", "message": SAFE_MESSAGES["not_found"]}
    except GarminConnectConnectionError as e:
        status = getattr(getattr(e, "response", None), "status_code", None)
        code = "session_expired" if status in (401, 403) else "unavailable"
        return {"ok": False, "code": code, "message": SAFE_MESSAGES[code]}
    except Exception:
        return {"ok": False, "code": "error", "message": SAFE_MESSAGES["error"]}


def main() -> None:
    try:
        req = json.loads(sys.stdin.read())
    except Exception:
        req = None
    sys.stdout.write(json.dumps(handle(req)))
    sys.stdout.flush()


if __name__ == "__main__":
    main()
