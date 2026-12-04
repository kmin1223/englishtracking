"""퍼즐 그림 가져오기 (GitHub Actions에서 실행)

web/art/themes.json 의 종류(명화, 축구 스타 …)마다 <dir>/catalog.json 의 그림을
Wikimedia Commons(퍼블릭 도메인·자유 이용 라이선스)에서 내려받아
<dir>/<id>.jpg (긴 변 1280px)와 <dir>/t/<id>.jpg (긴 변 400px)로 저장해요.
- "wiki": 영어 위키백과 문서 제목 → 그 문서의 대표 사진(자유 이용 사진만)을 씀
- "file": Commons 파일 이름을 그대로 씀
- "q": 위가 안 되면 Commons 검색 첫 결과
- 사진가·라이선스는 <dir>/sources.json 에 남겨 앱에서 출처로 보여줘요.
- 이미 받은 그림은 건너뛰어요. 다시 받으려면 REFETCH="soccer/005 art/12" 처럼 넘겨요.
"""
import html
import io
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

from PIL import Image

WEB = os.path.join(os.path.dirname(__file__), "..", "web")
UA = "englishtracking-art/1.0 (family study app; github.com/kmin1223/englishtracking)"
COMMONS = "https://commons.wikimedia.org/w/api.php"
ENWIKI = "https://en.wikipedia.org/w/api.php"
LOG = []


def log(msg):
    print(msg)
    LOG.append(msg)


def get(url):
    """요청이 많다고 거절(429)되거나 서버 오류면 잠시 쉬었다가 다시 시도"""
    for attempt in range(5):
        time.sleep(1.2)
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


def api(base, **params):
    params["format"] = "json"
    return json.loads(get(base + "?" + urllib.parse.urlencode(params)))


def file_url(name, width=1280):
    return "https://commons.wikimedia.org/wiki/Special:FilePath/" + urllib.parse.quote(name) + f"?width={width}"


def wiki_image(title):
    data = api(ENWIKI, action="query", prop="pageprops", ppprop="page_image_free|disambiguation", titles=title, redirects=1)
    for page in data.get("query", {}).get("pages", {}).values():
        pp = page.get("pageprops", {})
        if "disambiguation" in pp:
            return None
        if pp.get("page_image_free"):
            return pp["page_image_free"].replace("_", " ")
    return None


def search(q):
    for extra in (" filetype:bitmap", ""):
        data = api(COMMONS, action="query", list="search", srsearch=q + extra, srnamespace="6", srlimit="5")
        for hit in data.get("query", {}).get("search", []):
            title = hit["title"]
            if title.lower().endswith((".jpg", ".jpeg", ".png", ".tif", ".tiff", ".webp")):
                return title.split(":", 1)[1]
    return None


def credit(name):
    """사진가·라이선스 (출처 표시용)"""
    try:
        data = api(COMMONS, action="query", titles="File:" + name, prop="imageinfo", iiprop="extmetadata")
        for page in data.get("query", {}).get("pages", {}).values():
            meta = (page.get("imageinfo") or [{}])[0].get("extmetadata", {})
            artist = re.sub(r"<[^>]+>", "", html.unescape(meta.get("Artist", {}).get("value", ""))).strip()
            artist = re.sub(r"\s+", " ", artist)[:80]
            lic = meta.get("LicenseShortName", {}).get("value", "").strip()
            return artist, lic
    except Exception as ex:
        log(f"  credit error: {ex}")
    return "", ""


def save(img, path, side, quality):
    im = img.copy()
    im.thumbnail((side, side), Image.LANCZOS)
    im.save(path, "JPEG", quality=quality, optimize=True, progressive=True)


def run_theme(theme, refetch, failed):
    root = os.path.join(WEB, theme["dir"])
    catalog = json.load(open(os.path.join(root, "catalog.json"), encoding="utf-8"))
    src_path = os.path.join(root, "sources.json")
    sources = json.load(open(src_path, encoding="utf-8")) if os.path.exists(src_path) else {}
    os.makedirs(os.path.join(root, "t"), exist_ok=True)
    tid = theme["id"]
    for e in catalog:
        key = f"{tid}/{e['id']}"
        out = os.path.join(root, e["id"] + ".jpg")
        if os.path.exists(out) and key not in refetch:
            if e["id"] in sources and "license" not in sources[e["id"]]:   # 예전에 받은 그림: 출처만 채움
                a, l = credit(sources[e["id"]]["file"]); sources[e["id"]].update({"artist": a, "license": l})
            continue
        raw = used = None
        tries = []
        if e.get("file"):
            tries.append(("exact", lambda e=e: e["file"]))
        if e.get("wiki"):
            tries.append(("wiki", lambda e=e: wiki_image(e["wiki"])))
        for q in (e["q"] if isinstance(e.get("q"), list) else [e.get("q")] if e.get("q") else []):
            tries.append(("search", lambda q=q: search(q)))
        for how, find in tries:
            try:
                name = find()
                if not name:
                    log(f"[{key}] {how}: nothing"); continue
                raw = get(file_url(name)); used = (how, name); break
            except Exception as ex:
                log(f"[{key}] {how} error: {ex}")
        if raw is None:
            failed.append(key); log(f"[{key}] FAILED {e['title']}"); continue
        img = Image.open(io.BytesIO(raw)).convert("RGB")
        save(img, out, 1280, 82)
        save(img, os.path.join(root, "t", e["id"] + ".jpg"), 400, 78)
        artist, lic = credit(used[1])
        sources[e["id"]] = {"how": used[0], "file": used[1], "w": img.width, "h": img.height, "artist": artist, "license": lic,
                            "page": "https://commons.wikimedia.org/wiki/File:" + urllib.parse.quote(used[1].replace(" ", "_"))}
        log(f"[{key}] ok {used[0]}: {used[1]} {img.width}x{img.height} · {artist} · {lic}")
        json.dump(sources, open(src_path, "w", encoding="utf-8"), ensure_ascii=False, indent=1, sort_keys=True)
    json.dump(sources, open(src_path, "w", encoding="utf-8"), ensure_ascii=False, indent=1, sort_keys=True)


def main():
    themes = json.load(open(os.path.join(WEB, "art", "themes.json"), encoding="utf-8"))
    refetch = set(os.environ.get("REFETCH", "").split())
    failed = []
    for t in themes:
        run_theme(t, refetch, failed)
    log("failed: " + (" ".join(failed) or "none"))
    open(os.path.join(os.path.dirname(__file__), "fetch-art.log"), "w", encoding="utf-8").write("\n".join(LOG) + "\n")


if __name__ == "__main__":
    main()
