#!/usr/bin/env python3
"""Build the single-file save editor.

    python3 tools/saveeditor/build.py                     # -> tools/saveeditor/saveeditor.html (offline, self-contained)
    python3 tools/saveeditor/build.py --artifact DIR      # page fragment + data.json + migrate_data.json for hosting (data fetched at runtime)

The standalone file inlines core.js, migrate.js, app.js, data.json and migrate_data.json, so it works from file:// with no network
(only the optional Google Fonts stylesheet needs one, and it falls back to system fonts).
"""
import argparse
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))


def read(name):
    with open(os.path.join(HERE, name), encoding="utf8") as f:
        return f.read()


def js_safe(src):
    return src.replace("</script", "<\\/script")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=os.path.join(HERE, "saveeditor.html"))
    ap.add_argument("--artifact", metavar="DIR", help="write index.html (a fragment without <html>/<head>) and data.json into DIR")
    a = ap.parse_args()

    tpl = read("template.html")
    core = js_safe(read("core.js"))
    migrate = js_safe(read("migrate.js"))
    app = js_safe(read("app.js"))
    data = json.dumps(json.load(open(os.path.join(HERE, "data.json"), encoding="utf8")), ensure_ascii=False, separators=(",", ":"))
    data = data.replace("<", "\\u003c")
    mdata = json.dumps(json.load(open(os.path.join(HERE, "migrate_data.json"), encoding="utf8")), ensure_ascii=False, separators=(",", ":"))
    mdata = mdata.replace("<", "\\u003c")

    base = tpl.replace("/*__CORE__*/", core).replace("/*__MIGRATE__*/", migrate).replace("/*__APP__*/", app)

    if a.artifact:
        os.makedirs(a.artifact, exist_ok=True)
        with open(os.path.join(a.artifact, "index.html"), "w", encoding="utf8") as f:
            f.write(base.replace("/*__DATA__*/", "").replace("/*__MIGRATE_DATA__*/", ""))
        with open(os.path.join(a.artifact, "data.json"), "w", encoding="utf8") as f:
            f.write(data.replace("\\u003c", "<"))
        with open(os.path.join(a.artifact, "migrate_data.json"), "w", encoding="utf8") as f:
            f.write(mdata.replace("\\u003c", "<"))
        print("wrote", os.path.join(a.artifact, "index.html"), "+ data.json + migrate_data.json")
        return

    html = base.replace("/*__DATA__*/", data).replace("/*__MIGRATE_DATA__*/", mdata)
    split = html.index("</style>") + len("</style>")
    head, body = html[:split], html[split:]
    doc = ("<!doctype html>\n<html lang=\"id\">\n<head>\n<meta charset=\"utf-8\">\n"
           "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1, viewport-fit=cover\">\n"
           + head + "\n<style>:root{color-scheme:light}body{margin:0}img{max-width:100%}[hidden]{display:none!important}</style>\n"
           "</head>\n<body>" + body + "</body>\n</html>\n")
    with open(a.out, "w", encoding="utf8") as f:
        f.write(doc)
    print("wrote %s (%d KB)" % (a.out, len(doc) // 1024))


if __name__ == "__main__":
    main()
