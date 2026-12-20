"""Produce the standalone planning tool using only known project resources."""
import base64
import hashlib
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def encode(data):
    return base64.b64encode(data).decode("ascii")


def build(name, module):
    folder = ROOT / name

    def read(file):
        return (folder / file).read_text(encoding="utf-8")

    html = read("index.html")
    css = read("style.css")
    lib = re.sub(r"^export (?=const |function )", "", read(module), flags=re.M)
    entry, n = re.subn(
        r"""^import\s*\{[^}]*\}\s*from\s*['"]\./""" + re.escape(module) + r"""['"];?""",
        "", read("app.js"), count=1
    )
    if n != 1:
        raise ValueError("Unexpected module structure")
    script = lib + "\n" + entry
    if "</script" in script.lower() or "</style" in css.lower():
        raise ValueError("Unexpected closing tag")
    html = html.replace('<link rel="stylesheet" href="style.css">', "<style>" + css + "</style>")
    html = html.replace('<script type="module" src="app.js"></script>',
                        '<script type="module">' + script + '</script>')
    if name == "foundry":
        digest = encode(hashlib.sha256(script.encode("utf-8")).digest())
        html = html.replace("default-src 'self';",
                            f"default-src 'none'; script-src 'sha256-{digest}'; style-src 'unsafe-inline';")
    out = ROOT / ".local"
    out.mkdir(exist_ok=True)
    (out / (name + ".html")).write_bytes(html.encode("utf-8"))


if __name__ == "__main__":
    build("foundry", "data.mjs")
    print("Created .local/foundry.html")
