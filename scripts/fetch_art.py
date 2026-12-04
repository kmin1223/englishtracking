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
import urllib.error
import urllib.request

from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), "..", "web", "art")
UA = "englishtracking-art/1.0 (family study app; github.com/kmin1223/englishtracking)"
API = "https://commons.wikimedia.org/w/api.php"


LOG = []


def log(msg):
    print(msg)
    LOG.append(msg)


def get(url):
    """요청이 많다고 거절(429)되거나 서버 오류면 잠시 쉬었다가 다시 시도"""
    for attempt in range(5):
        time.sleep(1.5)
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read()
        except urllib.error.HTTPError as ex:
            if ex.code in (429, 500, 502, 503, 504) and attempt < 4:
                wait = int(ex.headers.get("Retry-After") or 0) or 10 * (attempt + 1)
                log(f"  retry {ex.code} in {wait}s")
                time.sleep(min(wait, 60))
                continue
            raise


def file_url(name, width=1600):
    return "https://commons.wikimedia.org/wiki/Special:FilePath/" + urllib.parse.quote(name) + f"?width={width}"


def search(q):
    for extra in (" filetype:bitmap", ""):
        params = {"action": "query", "list": "search", "srsearch": q + extra, "srnamespace": "6",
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
                log(f"[{e['id']}] exact miss: {name} ({ex})")
        queries = e["q"] if isinstance(e["q"], list) else [e["q"]]
        for q in queries:
            if raw is not None:
                break
            try:
                name = search(q)
                if name:
                    raw = get(file_url(name)); used = ("search", name)
                else:
                    log(f"[{e['id']}] no search result: {q}")
            except Exception as ex:
                log(f"[{e['id']}] search error ({q}): {ex}")
        if raw is None:
            failed.append(e["id"]); log(f"[{e['id']}] FAILED {e['title']}"); continue
        img = Image.open(io.BytesIO(raw)).convert("RGB")
        save(img, out, 1280, 82)
        save(img, os.path.join(ROOT, "t", e["id"] + ".jpg"), 400, 78)
        sources[e["id"]] = {"how": used[0], "file": used[1], "w": img.width, "h": img.height,
                            "page": "https://commons.wikimedia.org/wiki/File:" + urllib.parse.quote(used[1].replace(" ", "_"))}
        log(f"[{e['id']}] ok {used[0]}: {used[1]} {img.width}x{img.height}")
    json.dump(sources, open(src_path, "w", encoding="utf-8"), ensure_ascii=False, indent=1, sort_keys=True)
    log("failed: " + (" ".join(failed) or "none"))
    open(os.path.join(os.path.dirname(__file__), "fetch-art.log"), "w", encoding="utf-8").write("\n".join(LOG) + "\n")
    if failed:
        sys.exit(0)  # 받은 것은 커밋하고, 빠진 것은 다음에 다시


if __name__ == "__main__":
    main()
