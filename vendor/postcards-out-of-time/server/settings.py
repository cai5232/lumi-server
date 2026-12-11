"""Settings: settings.env next to this file, then environment variables, which win.

LANGUAGE and HOST are read from the file only: most shells already set them to something else.
"""
import os, re, time
from pathlib import Path

HERE = Path(__file__).resolve().parent
DEFAULTS = dict(
    LANGUAGE="en", WRITER="claude", WRITER_MODEL="claude-opus-5-5", WRITER_COMMAND="", WRITER_URL="", LENGTH="",
    PICTURES="openai", IMAGE_BASE="https://api.openai.com/v1", IMAGE_KEY="", IMAGE_MODEL="gpt-image-2", IMAGE_COMMAND="", CODEX="codex",
    MUSIC="free", MUSIC_FOLDER="", MUSIC_COMMAND="",
    DELAY="6h", DAILY_AT="", WANDER="", QUIET="",
    NOTIFY_URL="", NOTIFY_COMMAND="", OPENED_URL="", OPENED_COMMAND="",
    HOST="127.0.0.1", PORT="8787", TOKEN="", ALLOW_ORIGIN="", WEATHER="", TZ="", DATA="",
)


class Settings(dict):
    def __init__(self, file=HERE / "settings.env", **over):
        super().__init__(DEFAULTS)
        if Path(file).exists():
            for line in Path(file).read_text("utf-8").splitlines():
                m = re.match(r"\s*([A-Z_]+)\s*=\s*(.*?)\s*$", line)
                if m and m[1] in DEFAULTS:
                    self[m[1]] = m[2].strip("'\"")
        self.update({k: os.environ[k] for k in DEFAULTS if os.environ.get(k) and k not in ("LANGUAGE", "HOST")})
        self.update(over)
        if self["TZ"]:
            os.environ["TZ"] = self["TZ"]
            time.tzset()

    @property
    def zh(self):
        return self["LANGUAGE"].startswith("zh")

    def seconds(self, k):
        m = re.fullmatch(r"(\d+(?:\.\d+)?)\s*([smhd]?)", self[k])
        if not m:
            raise SystemExit(f"{k}={self[k]}: write it like 6h, 30m or 2d")
        return float(m[1]) * {"s": 1, "m": 60, "h": 3600, "d": 86400, "": 3600}[m[2]]
