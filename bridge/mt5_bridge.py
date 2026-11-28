"""Pont MetaTrader 5 -> TRADE DESK, en LECTURE SEULE.

Protocole : une ligne JSON par message.
  entrée (stdin)  : {"id": 1, "cmd": "init" | "history" | "subscribe" | "ping", ...}
  sortie (stdout) : {"id": 1, "ok": true, "data": ...}  ou  {"event": "tick" | "status", ...}

Règle de sécurité : ce fichier n'appelle AUCUNE fonction d'ordre (envoi, modification, fermeture de position).
Un test automatique vérifie l'absence de ces appels dans le code source.
Les heures MT5 sont des heures « serveur » ; chez Exness le serveur est en UTC (vérifié le 28/11/2026).
"""
from __future__ import annotations

import json
import sys
import threading
import time

try:
    import MetaTrader5 as mt5
except ImportError:  # paquet absent : l'application bascule sur les autres fournisseurs
    print(json.dumps({"event": "fatal", "error": "Paquet Python MetaTrader5 non installé (pip install MetaTrader5)."}), flush=True)
    sys.exit(2)

TF = {
    "1m": mt5.TIMEFRAME_M1, "5m": mt5.TIMEFRAME_M5, "15m": mt5.TIMEFRAME_M15, "30m": mt5.TIMEFRAME_M30,
    "1h": mt5.TIMEFRAME_H1, "4h": mt5.TIMEFRAME_H4, "1d": mt5.TIMEFRAME_D1, "1w": mt5.TIMEFRAME_W1, "1M": mt5.TIMEFRAME_MN1,
}
POLL_S = 0.25
DAY_REFRESH_S = 30

out_lock = threading.Lock()
mt5_lock = threading.Lock()  # le paquet MetaTrader5 n'est pas sûr entre threads
subscribed: list[str] = []
last_tick: dict[str, int] = {}
day_cache: dict[str, tuple[float, dict]] = {}


def send(obj: dict) -> None:
    with out_lock:
        sys.stdout.write(json.dumps(obj, separators=(",", ":")) + "\n")
        sys.stdout.flush()


def day_stats(symbol: str) -> dict | None:
    now = time.time()
    hit = day_cache.get(symbol)
    if hit and now - hit[0] < DAY_REFRESH_S:
        return hit[1]
    rates = mt5.copy_rates_from_pos(symbol, mt5.TIMEFRAME_D1, 0, 2)
    if rates is None or len(rates) == 0:
        return None
    today = rates[-1]
    prev = rates[-2] if len(rates) > 1 else None
    stats = {
        "open": float(today["open"]), "high": float(today["high"]), "low": float(today["low"]),
        "prevClose": float(prev["close"]) if prev is not None else None, "tickVolume": int(today["tick_volume"]),
        "dayTime": int(today["time"]),
    }
    day_cache[symbol] = (now, stats)
    return stats


def spec(symbol: str) -> dict | None:
    i = mt5.symbol_info(symbol)
    if i is None:
        return None
    return {
        "symbol": i.name, "description": i.description, "digits": i.digits, "point": i.point,
        "contractSize": i.trade_contract_size, "tickSize": i.trade_tick_size, "tickValue": i.trade_tick_value,
        "volumeMin": i.volume_min, "volumeStep": i.volume_step, "volumeMax": i.volume_max,
        "profitCurrency": i.currency_profit, "marginCurrency": i.currency_margin, "path": i.path,
    }


def handle(msg: dict) -> dict:
    cmd = msg.get("cmd")
    if cmd == "ping":
        return {"pong": time.time()}
    if cmd == "init":
        with mt5_lock:
            if not mt5.initialize():
                raise RuntimeError(f"Terminal MT5 inaccessible : {mt5.last_error()}")
            acc = mt5.account_info()
            term = mt5.terminal_info()
            names = [s.name for s in (mt5.symbols_get() or [])]
        mode = {0: "DÉMO", 1: "CONCOURS", 2: "RÉEL"}.get(acc.trade_mode if acc else -1, "inconnu")
        # le numéro de compte n'est pas transmis (donnée personnelle inutile à l'interface)
        return {"server": acc.server if acc else None, "currency": acc.currency if acc else None, "mode": mode,
                "connected": bool(term and term.connected), "symbols": names}
    if cmd == "spec":
        with mt5_lock:
            return spec(str(msg["symbol"])) or {}
    if cmd == "history":
        sym, tf, count = str(msg["symbol"]), TF[str(msg["tf"])], int(msg["count"])
        with mt5_lock:
            mt5.symbol_select(sym, True)
            rates = mt5.copy_rates_from_pos(sym, tf, 0, max(1, min(count, 5000)))
        if rates is None:
            raise RuntimeError(f"Historique indisponible pour {sym} : {mt5.last_error()}")
        return [[int(r["time"]), float(r["open"]), float(r["high"]), float(r["low"]), float(r["close"]), int(r["tick_volume"])] for r in rates]
    if cmd == "subscribe":
        syms = [str(s) for s in msg.get("symbols", [])][:200]
        with mt5_lock:
            for s in syms:
                mt5.symbol_select(s, True)
        subscribed[:] = syms
        last_tick.clear()
        return {"count": len(syms)}
    raise ValueError(f"commande inconnue : {cmd}")


def reader() -> None:
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except json.JSONDecodeError:
            continue
        try:
            send({"id": msg.get("id"), "ok": True, "data": handle(msg)})
        except Exception as e:  # erreur renvoyée à l'appelant, le pont continue
            send({"id": msg.get("id"), "ok": False, "error": str(e)})
    # stdin fermé = l'application s'est arrêtée
    mt5.shutdown()
    sys.exit(0)


def poller() -> None:
    connected = None
    while True:
        time.sleep(POLL_S)
        if not subscribed:
            continue
        with mt5_lock:
            term = mt5.terminal_info()
            is_conn = bool(term and term.connected)
            ticks = []
            if is_conn:
                for s in list(subscribed):
                    t = mt5.symbol_info_tick(s)
                    if t is None or t.time_msc == last_tick.get(s):
                        continue
                    last_tick[s] = t.time_msc
                    ticks.append((s, t, day_stats(s)))
        if is_conn != connected:
            connected = is_conn
            send({"event": "status", "connected": is_conn})
        for s, t, d in ticks:
            send({"event": "tick", "symbol": s, "bid": t.bid, "ask": t.ask, "timeMsc": t.time_msc, "day": d})


if __name__ == "__main__":
    threading.Thread(target=poller, daemon=True).start()
    reader()
