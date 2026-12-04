"""명화 이미지 가져오기 (GitHub Actions에서 실행)

web/art/catalog.json 의 각 그림을 Wikimedia Commons(퍼블릭 도메인)에서 내려받아
web/art/<id>.jpg (긴 변 1280px)와 web/art/t/<id>.jpg (긴 변 400px)로 저장해요.
- "file"이 있으면 그 파일 이름으로, 없거나 못 찾으면 "q"로 Commons 검색 첫 결과를 써요.
- 이미 받은 그림은 건너뛰어요. 다시 받으려면 REFETCH="05 12" 처럼 번호를 넘겨요.
- 어떤 파일을 썼는지는 web/art/sources.json 에 남겨요(출처 표시용).
"""
import io
import json
import os
import sys
import time
import urllib.parse
import urllib.request

from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), "..", "web", "art")
UA = "englishtracking-art/1.0 (family study app; github.com/kmin1223/englishtracking)"
API = "https://commons.wikimedia.org/w/api.php"


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def file_url(name, width=1600):
    return "https://commons.wikimedia.org/wiki/Special:FilePath/" + urllib.parse.quote(name) + f"?width={width}"


def search(q):
    params = {"action": "query", "list": "search", "srsearch": q + " filetype:bitmap", "srnamespace": "6",
              "srlimit": "5", "format": "json"}
    data = json.loads(get(API + "?" + urllib.parse.urlencode(params)))
    for hit in data.get("query", {}).get("search", []):
        title = hit["title"]
        if title.lower().endswith((".jpg", ".jpeg", ".png", ".tif", ".tiff")):
            return title.split(":", 1)[1]
    return None


def save(img, path, side, quality):
    im = img.copy()
    im.thumbnail((side, side), Image.LANCZOS)
    im.save(path, "JPEG", quality=quality, optimize=True, progressive=True)


def main():
    catalog = json.load(open(os.path.join(ROOT, "catalog.json"), encoding="utf-8"))
    src_path = os.path.join(ROOT, "sources.json")
    sources = json.load(open(src_path, encoding="utf-8")) if os.path.exists(src_path) else {}
    refetch = set(os.environ.get("REFETCH", "").split())
    os.makedirs(os.path.join(ROOT, "t"), exist_ok=True)
    failed = []
    for e in catalog:
        out = os.path.join(ROOT, e["id"] + ".jpg")
        if os.path.exists(out) and e["id"] not in refetch:
            continue
        names = []
        if e.get("file"):
            names.append(("exact", e["file"]))
        raw = None
        used = None
        for how, name in names:
            try:
                raw = get(file_url(name)); used = (how, name); break
            except Exception as ex:  # 파일 이름이 틀렸으면 검색으로
                print(f"[{e['id']}] exact miss: {name} ({ex})")
        if raw is None:
            try:
                name = search(e["q"])
                if name:
                    raw = get(file_url(name)); used = ("search", name)
            except Exception as ex:
                print(f"[{e['id']}] search error: {ex}")
        if raw is None:
            failed.append(e["id"]); print(f"[{e['id']}] FAILED {e['title']}"); continue
        img = Image.open(io.BytesIO(raw)).convert("RGB")
        save(img, out, 1280, 82)
        save(img, os.path.join(ROOT, "t", e["id"] + ".jpg"), 400, 78)
        sources[e["id"]] = {"how": used[0], "file": used[1], "w": img.width, "h": img.height,
                            "page": "https://commons.wikimedia.org/wiki/File:" + urllib.parse.quote(used[1].replace(" ", "_"))}
        print(f"[{e['id']}] ok {used[0]}: {used[1]} {img.width}x{img.height}")
        time.sleep(1)
    json.dump(sources, open(src_path, "w", encoding="utf-8"), ensure_ascii=False, indent=1, sort_keys=True)
    if failed:
        print("failed:", " ".join(failed))
        sys.exit(0)  # 받은 것은 커밋하고, 빠진 것은 다음에 다시


if __name__ == "__main__":
    main()
