"""몬스터 사냥 단어 목록 → web/game/words.json
lv 1: 1~2학년, 2: 3~4학년, 3: 5~6학년. 그림은 이모지(폰에 기본으로 있는 그림)."""
import json, os
W = {1: """cat 🐱 고양이|dog 🐶 개|pig 🐷 돼지|cow 🐮 소|hen 🐔 암탉|bee 🐝 벌|ant 🐜 개미|fox 🦊 여우|owl 🦉 부엉이|bat 🦇 박쥐|fish 🐟 물고기|frog 🐸 개구리|duck 🦆 오리|bear 🐻 곰|lion 🦁 사자|bird 🐦 새|horse 🐴 말|mouse 🐭 쥐|rabbit 🐰 토끼|monkey 🐵 원숭이|
apple 🍎 사과|banana 🍌 바나나|grape 🍇 포도|lemon 🍋 레몬|peach 🍑 복숭아|cake 🍰 케이크|milk 🥛 우유|egg 🥚 달걀|bread 🍞 빵|corn 🌽 옥수수|
sun ☀️ 해|moon 🌙 달|star ⭐ 별|tree 🌳 나무|rain 🌧️ 비|snow ❄️ 눈(날씨)|flower 🌸 꽃|leaf 🍃 잎|
bus 🚌 버스|car 🚗 자동차|ship 🚢 배|train 🚆 기차|bike 🚲 자전거|
hat 🎩 모자|bed 🛏️ 침대|box 📦 상자|bag 👜 가방|pen 🖊️ 펜|book 📖 책|ball ⚽ 공|kite 🪁 연|key 🔑 열쇠|door 🚪 문|clock ⏰ 시계|house 🏠 집|
hand ✋ 손|eye 👁️ 눈(얼굴)|ear 👂 귀|nose 👃 코|foot 🦶 발|
red 🔴 빨간색|blue 🔵 파란색|green 🟢 초록색|yellow 🟡 노란색""",
2: """elephant 🐘 코끼리|giraffe 🦒 기린|zebra 🦓 얼룩말|tiger 🐯 호랑이|penguin 🐧 펭귄|dolphin 🐬 돌고래|turtle 🐢 거북|snake 🐍 뱀|spider 🕷️ 거미|whale 🐳 고래|shark 🦈 상어|octopus 🐙 문어|butterfly 🦋 나비|sheep 🐑 양|camel 🐫 낙타|
strawberry 🍓 딸기|watermelon 🍉 수박|carrot 🥕 당근|potato 🥔 감자|tomato 🍅 토마토|pizza 🍕 피자|cookie 🍪 쿠키|candy 🍬 사탕|cheese 🧀 치즈|honey 🍯 꿀|
rainbow 🌈 무지개|cloud ☁️ 구름|mountain ⛰️ 산|ocean 🌊 바다|island 🏝️ 섬|snowman ⛄ 눈사람|
airplane ✈️ 비행기|rocket 🚀 로켓|taxi 🚕 택시|truck 🚚 트럭|boat ⛵ 보트|
umbrella ☂️ 우산|glasses 👓 안경|pencil ✏️ 연필|scissors ✂️ 가위|backpack 🎒 책가방|guitar 🎸 기타|drum 🥁 북|robot 🤖 로봇|camera 📷 카메라|phone 📱 휴대폰|gift 🎁 선물|balloon 🎈 풍선|crown 👑 왕관|candle 🕯️ 양초|
school 🏫 학교|castle 🏰 성|tent ⛺ 텐트""",
3: """kangaroo 🦘 캥거루|dinosaur 🦕 공룡|crocodile 🐊 악어|flamingo 🦩 홍학|peacock 🦚 공작|squirrel 🐿️ 다람쥐|hedgehog 🦔 고슴도치|parrot 🦜 앵무새|beetle 🪲 딱정벌레|
broccoli 🥦 브로콜리|mushroom 🍄 버섯|pineapple 🍍 파인애플|avocado 🥑 아보카도|sandwich 🥪 샌드위치|hamburger 🍔 햄버거|noodles 🍜 국수|chocolate 🍫 초콜릿|popcorn 🍿 팝콘|pumpkin 🎃 호박|
volcano 🌋 화산|tornado 🌪️ 토네이도|lightning ⚡ 번개|desert 🏜️ 사막|earth 🌍 지구|planet 🪐 행성|comet ☄️ 혜성|thermometer 🌡️ 온도계|
helicopter 🚁 헬리콥터|ambulance 🚑 구급차|tractor 🚜 트랙터|bicycle 🚲 자전거|
telescope 🔭 망원경|microscope 🔬 현미경|compass 🧭 나침반|magnet 🧲 자석|battery 🔋 배터리|calendar 📅 달력|envelope ✉️ 봉투|trophy 🏆 트로피|medal 🏅 메달|diamond 💎 다이아몬드|ladder 🪜 사다리|hammer 🔨 망치|
violin 🎻 바이올린|trumpet 🎺 트럼펫|piano 🎹 피아노|
hospital 🏥 병원|museum 🏛️ 박물관|
scientist 🧑‍🔬 과학자|firefighter 🧑‍🚒 소방관|astronaut 🧑‍🚀 우주 비행사|farmer 🧑‍🌾 농부|doctor 🧑‍⚕️ 의사|teacher 🧑‍🏫 선생님|chef 🧑‍🍳 요리사|pilot 🧑‍✈️ 조종사"""}
out = []
for lv, txt in W.items():
    for item in txt.replace("\n", "").split("|"):
        en, e, ko = item.strip().split(" ", 2)
        out.append({"en": en, "e": e, "ko": ko, "lv": lv})
assert len({w["en"] for w in out}) == len(out)
root = os.path.join(os.path.dirname(__file__), "..", "web", "game", "words.json")
json.dump(out, open(root, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print({lv: sum(1 for w in out if w["lv"] == lv) for lv in W})
