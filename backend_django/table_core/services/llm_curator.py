import json
import os
import urllib.error
import urllib.request
from typing import Optional

from table_core.models import CategoryType, PairingRecipeLog

COMPANION_PAIRINGS: dict[str, dict] = {
    "방어": {
        "partner": "청도 한재미나리",
        "home_title": "제주 모슬포 대방어 × 청도 한재미나리 겨울 제철 쌈 회상",
        "camping_title": "캠핑 철판 방어 가마살 구이 & 향긋한 미나리 무침",
        "biz_title": "[겨울 제철 특선] 오늘 경매 대방어 & 한재미나리 페어링 세트",
        "pairing_summary": "기름기가 풍부하게 오른 제철 대방어의 고소함을 쌉싸름하고 아삭한 청도 한재미나리가 깔끔하게 잡아주어 겨울철 최고의 궁합을 자랑합니다.",
        "ingredients": [
            "제주 모슬포 제철 방어 필렛 400g (가마·뱃살 위주)",
            "경북 청도 한재미나리 150g (4cm 길이 손질)",
            "백김치 또는 묵은지 적당량, 구운 김 1봉",
            "와사비·초간장·참기름 소금장 · 통마늘 슬라이스",
        ],
        "steps": [
            "1단계(손질): 방어 필렛은 키친타월로 겉수분을 살짝 닦아 0.6cm 두께로 먹기 좋게 썰고, 미나리는 찬물에 5분간 담가 아삭함을 살린 뒤 물기를 뺍니다.",
            "2단계(풍미 세팅): 구운 김 위에 씻은 묵은지와 방어 한 점을 올리고, 미나리 줄기 3~4대와 마늘·와사비를 곁들여 한입에 쌈 싸 드세요.",
            "3단계(남은 부위 활용): 기름진 뱃살·서더리 자투리는 팬에 소금·후추를 뿌려 겉바속촉으로 구운 뒤 남은 미나리 겉절이와 곁들이면 풍미가 배가됩니다.",
        ],
        "storage_tip": "생물 방어 필렛은 키친타월로 감싼 뒤 밀폐용기에 담아 냉장 0~2℃에서 당일~익일 내 섭취하시고, 미나리는 젖은 종이타월로 감싸 지퍼백에 세워 보관하면 5일간 아삭합니다.",
        "marketing_copy": "🔥 오늘 산지 경매 대방어 출하 폭발! 뱃살 기름기 가득한 제철 방어에 청도 암반수 한재미나리를 곁들인 시그니처 한상을 산지 연계 특가로 만나보세요.",
    },
    "딸기": {
        "partner": "리코타치즈·바질 크림",
        "home_title": "충남 논산 새벽수확 설향 생딸기 & 바질 리코타 브루스케타",
        "camping_title": "캠핑 모닝 따뜻한 프렌치토스트 & 생딸기 콤포트 볼",
        "biz_title": "[당일 새벽 직송] 논산 설향 딸기 몽블랑 타르트 & 생과일 라떼",
        "pairing_summary": "당도 높은 논산 설향 생딸기의 상큼한 과즙과 고소한 유크림·리코타 치즈, 산뜻한 바질 향이 어우러져 디저트와 브런치에 완벽합니다.",
        "ingredients": [
            "충남 논산 당일 수확 생딸기 400g",
            "리코타 치즈(또는 마스카포네) 120g · 바게트 4조각",
            "아카시아 꿀 2큰술 · 신선한 바질 잎 또는 민트 약간",
            "레몬 제스트(껍질 강판 간 것) 및 통후추 약간",
        ],
        "steps": [
            "1단계(세척): 딸기는 꼭지를 떼지 않은 채 흐르는 찬물에 30초 내외로 재빨리 헹궈 물기를 털어야 당도와 비타민 손실이 없습니다.",
            "2단계(토핑 준비): 살짝 구운 바게트에 부드러운 리코타 치즈를 넉넉히 펴 바르고 큼직하게 반 자른 생딸기를 수북이 올립니다.",
            "3단계(페어링 완성): 꿀과 레몬 제스트를 뿌리고 바질 잎·후추 살짝으로 산뜻한 향의 레이어를 더해 완성하세요.",
        ],
        "storage_tip": "딸기는 수분에 약하므로 씻지 않은 채 꼭지째 밀폐용기 바닥에 키친타월을 깔고 겹치지 않게 담아 2~4℃ 냉장 보관하세요(최대 4일).",
        "marketing_copy": "🍓 새벽 밭에서 딴 논산 설향 딸기 대량 유입! 한 입 베어 물면 터지는 13Brix 생과즙과 진한 크림의 조화를 오늘 한정 시그니처 디저트로 즐겨보세요.",
    },
    "미나리": {
        "partner": "한돈 삼겹살·차돌박이",
        "home_title": "경북 청도 한재미나리 × 두툼 삼겹살 & 유자 간장 무침",
        "camping_title": "숯불 위 지글지글 미나리 삼겹살 롤 & 된장 전골",
        "biz_title": "[산지직송 제철] 한재 생미나리 듬뿍 대패삼겹 & 쌈밥 정식",
        "pairing_summary": "암반수로 자란 청도 한재미나리의 상쾌한 정유 향이 삼겹살의 기름짐을 깔끔하게 중화시켜 끝없이 들어가는 봄·겨울 별미입니다.",
        "ingredients": [
            "경북 청도 한재 생미나리 300g",
            "한돈 오겹/삼겹살 500g · 통마늘·새송이버섯",
            "무침 양념: 고춧가루 1T, 양조간장 1.5T, 식초 1.5T, 참기름 1T, 매실청 1T",
            "볶음밥용 김치·밥 1공기·김가루",
        ],
        "steps": [
            "1단계(미나리 2종 세팅): 미나리 반은 4cm로 썰어 즉석 양념장에 살살 버무려 겉절이로 만들고, 나머지 반은 불판 구이용으로 통째 준비합니다.",
            "2단계(불판 페어링): 삼겹살이 노릇하게 익어 돼지기름이 배어 나올 때, 불판 한쪽에 미나리 잎·줄기를 올려 고기 기름으로 20초만 살짝 숨을 죽입니다.",
            "3단계(피니시 볶음밥): 익은 미나리와 삼겹살·겉절이를 함께 곁들이고, 마지막 남은 고기 기름에 깍둑 썬 미나리 줄기를 넣어 아삭한 미나리 볶음밥으로 마무리하세요.",
        ],
        "storage_tip": "한재미나리는 줄기가 비어 있어 눕혀 두면 쉽게 시듭니다. 신문지나 젖은 키친타월로 뿌리 끝을 감싼 뒤 생수병 등을 잘라 세워 냉장 보관하세요.",
        "marketing_copy": "🥬 오늘 청도 한재미나리 경매 물량 급증! 흙 냄새 없이 줄기까지 통째로 아삭한 생미나리 한 소쿠리와 육즙 가득한 삼겹살의 제철 궁합을 바로 맛보세요.",
    },
    "굴": {
        "partner": "진도 해풍 봄동·레몬",
        "home_title": "경남 통영 생굴 × 진도 해풍 봄동 겉절이 보쌈 한상",
        "camping_title": "캠핑 화롯불 통영 석화 찜 & 버터 갈릭 굴 구이",
        "biz_title": "[통영 산지직송] 오늘 깐 탱글 생굴 전 & 봄동 겉절이 정식",
        "pairing_summary": "바다의 우유라 불리는 통영 참굴의 진한 감칠맛에 비타민과 단맛이 오른 진도 해풍 봄동을 곁들이면 입안 가득 바다와 봄내음이 퍼집니다.",
        "ingredients": [
            "경남 통영 당일 손질 생굴 400g (또는 각굴 2kg)",
            "진도 해풍 봄동 반 포기 · 부추 약간",
            "겉절이 양념: 고춧가루 2T, 까나리액젓 1.5T, 다진 마늘 1T, 설탕 0.5T, 참기름",
            "소금물(굴 세척용) · 레몬 슬라이스 3조각",
        ],
        "steps": [
            "1단계(무해 세척): 옅은 소금물(물 500ml+꽃소금 0.5스푼)에 생굴을 넣고 젓가락으로 살살 흔들어 씻은 뒤 체에 밭쳐 물기를 완전히 빼줍니다.",
            "2단계(봄동 무침): 한입 크기로 뜯은 봄동에 양념장을 가볍게 버무려 숨이 죽지 않고 아삭한 겉절이를 준비합니다.",
            "3단계(플레이팅): 시원한 무채나 봄동 겉절이 위에 물기 뺀 통영 생굴을 올리고 레몬 몇 방울을 톡 떨어뜨리면 비린맛 Zero 제철 보약 한 접시가 완성됩니다.",
        ],
        "storage_tip": "생굴은 받은 봉지 물(해수)째 밀폐용기에 담아 얼음을 깐 김치냉장고(-1~2℃)에 두면 2일간 신선합니다. 가열용은 지퍼백 소분 냉동하세요.",
        "marketing_copy": "🦪 통영 한려수도에서 새벽 깐 참굴 대량 입하! 입안에서 톡 터지는 진한 바다 우유 향과 아삭한 봄동 겉절이를 가장 가성비 좋은 오늘 만나보세요.",
    },
    "감귤": {
        "partner": "시나몬·그릭요거트",
        "home_title": "제주 서귀포 조생감귤 × 구운 그릭요거트 & 시나몬 웜티",
        "camping_title": "불멍 필수품 호일 구이 제주 감귤 & 핫 뱅쇼",
        "biz_title": "[제주 직송 특가] 고당도 서귀포 생감귤 착즙 에이드 & 타르트",
        "pairing_summary": "제주 돌담 햇살을 머금은 노지 감귤의 상큼한 비타민C가 따뜻한 향신료(시나몬) 및 진한 그릭요거트와 어우러져 면역력과 풍미를 높여줍니다.",
        "ingredients": [
            "제주 서귀포 노지 조생감귤 5~6개",
            "꾸덕한 그릭요거트 150g · 그래놀라 한 줌",
            "시나몬 파우더(또는 스틱) 약간 · 꿀 1큰술",
            "로즈마리 또는 민트 가니시",
        ],
        "steps": [
            "1단계(감귤 손질): 감귤 반은 알맹이 속껍질을 깔끔하게 까고, 나머지 2개는 껍질째 베이킹소다로 씻어 0.5cm 원형 슬라이스합니다.",
            "2단계(팬 굽기/티): 예열된 마른 팬(또는 캠핑 그리들)에 슬라이스 감귤을 앞뒤로 살짝 구워 단맛과 시트러스 향을 응축시킵니다.",
            "3단계(서빙): 볼에 그릭요거트·생감귤·구운 감귤·시나몬 꿀을 올리고, 껍질 한 조각은 뜨거운 홍차에 우려 향긋한 시트러스 뱅쇼 티로 곁들입니다.",
        ],
        "storage_tip": "감귤은 꼭지 아래로 서로 닿으면 쉽게 무릅니다. 박스에서 꺼내 신문지를 층마다 깔고 서늘하고 통풍 잘되는 곳(5~10℃)에 보관하세요.",
        "marketing_copy": "🍊 제주 서귀포 돌담 감귤원 직배송! 설탕 시럽 없이 오직 100% 제철 노지 감귤만으로 착즙한 상큼 달콤한 겨울 시그니처 메뉴를 즐겨보세요.",
    },
    "봄동": {
        "partner": "통영 굴·한돈 항정살",
        "home_title": "전남 진도 해풍 봄동 겉절이 비빔밥 & 구수한 된장국",
        "camping_title": "캠핑 철판 봄동 항정살 구이 & 즉석 고추장 겉절이",
        "biz_title": "[산지직송 별미] 달큰한 노지 봄동 보리밥 비빔 정식",
        "pairing_summary": "찬 바닷바람을 견디며 밭에 납작하게 자라 단맛이 꽉 찬 진도 봄동은 살짝만 버무려도 배추 특유의 달큰함과 아삭함이 폭발합니다.",
        "ingredients": [
            "전남 진도 해풍 노지 봄동 1통 (약 350g)",
            "양념: 고춧가루 2T, 진간장 1.5T, 멸치액젓 1T, 다진 마늘 0.5T, 매실청 1T, 참기름, 통깨",
            "갓 지은 잡곡/보리밥 2공기 · 계란 프라이 2개",
        ],
        "steps": [
            "1단계(손질): 봄동 밑동을 도려내고 먹기 좋은 크기로 한 입씩 손으로 뜯어 찬물에 한 번 헹궈 채에 물기를 빼둡니다.",
            "2단계(황금비율 무침): 먹기 직전 볼에 양념 재료를 먼저 섞어 둔 뒤, 봄동을 넣고 힘주어 치대지 말고 손끝으로 털 듯 가볍게 버무립니다.",
            "3단계(비빔 한상): 따끈한 밥 위에 봄동 겉절이와 반숙 계란 프라이, 참기름 한 방울을 둘러 쓱쓱 비벼 드시면 별다른 반찬 없이 한 그릇 뚝딱입니다.",
        ],
        "storage_tip": "씻지 않은 봄동은 비닐봉지에 감싸 구멍 2~3개를 뚫어 냉장 야채칸에 세워 보관하면 1주일 이상 달큰하고 아삭하게 즐길 수 있습니다.",
        "marketing_copy": "🥬 해풍 맞고 자라 배추보다 달큰한 진도 노지 봄동이 오늘 경매장에 쏟아졌습니다! 갓 무친 아삭한 겉절이와 구수한 보리밥 한상을 추천합니다.",
    },
    "대게": {
        "partner": "청양고추·대파 대게라면",
        "home_title": "포항 구룡포 박달대게 찜 & 내장 비빔 딱지 볶음밥",
        "camping_title": "캠핑 냄비 대게 버터 갈릭 찜 & 얼큰한 대게 라면",
        "biz_title": "[수율 85% 선별] 구룡포 활 대게 풀코스 & 딱지 내장 볶음밥",
        "pairing_summary": "살이 꽉 찬 동해안 박달대게의 달큰한 육즙과 고소한 게딱지 내장에 깔끔한 대파·김가루를 더하면 바다 최고의 미식이 됩니다.",
        "ingredients": [
            "포항 구룡포 자숙(또는 활) 대게 2마리",
            "밥 1.5공기 · 다진 대파 3T · 다진 당근/양파 소량",
            "참기름 1T · 조미김 가루 · 청양고추 1개(라면용)",
        ],
        "steps": [
            "1단계(게 찌기): 활대게는 배가 위로 가도록 찜기에 올리고(내장 유출 방지) 물이 끓기 시작하면 중불로 18분 찐 뒤 5분간 뜸을 들입니다.",
            "2단계(다리 손질): 식용 가위로 다리 관절 양옆 껍질을 살짝 도려내면 통통한 게살이 부서지지 않고 쏙 빠집니다.",
            "3단계(딱지 볶음밥): 게딱지 안의 진한 내장에 찬밥과 다진 대파·김가루·참기름을 넣고 팬에 눌어붙도록 살짝 볶아 완벽하게 마무리하세요.",
        ],
        "storage_tip": "자숙 대게는 수령 당일 먹는 것이 가장 좋으며, 남은 살은 껍질에서 발라 랩 밀봉 후 냉동 보관하여 게살죽·볶음밥으로 활용하세요.",
        "marketing_copy": "🦀 포항 구룡포 어선이 올린 수율 85% 특급 박달대게 출하 피크! 달콤 탱글한 다리살과 진한 딱지 내장 볶음밥을 합리적인 산지 시세로 즐기세요.",
    },
}


def _call_openai_chat(system_prompt: str, user_prompt: str) -> Optional[str]:
    api_key = os.environ.get("OPENAI_API_KEY", "").strip()
    if not api_key:
        return None
    model = os.environ.get("OPENAI_MODEL", "gpt-4o-mini")
    payload = json.dumps(
        {
            "model": model,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "temperature": 0.6,
            "max_tokens": 550,
        }
    ).encode("utf-8")
    req = urllib.request.Request(
        "https://api.openai.com/v1/chat/completions",
        data=payload,
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=6) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            return data["choices"][0]["message"]["content"].strip()
    except Exception:
        return None


def generate_seasonal_briefing(
    market_name: str,
    category_type: str,
    detections: list[dict],
    total_today_vol: float,
    total_avg_vol: float,
    top_origin_region: str = "",
    origin_share: float = 0.0,
    optimal_buy_comment: str = "",
) -> str:
    if not detections:
        return f"{market_name}의 오늘 경매 출하량 및 딥러닝 예측 데이터를 집계 중입니다."

    top = detections[0]
    item_name = top["item_name"]
    surge = round(top["surge_ratio"])
    today_p = top["today_price_per_kg"]
    avg_p = max(top["avg_30d_price_per_kg"], 1.0)
    price_diff_pct = round(((today_p - avg_p) / avg_p) * 100.0)
    pairing_info = COMPANION_PAIRINGS.get(item_name)
    partner = pairing_info["partner"] if pairing_info else "국내산 제철 채소·곁들임"

    if os.environ.get("OPENAI_API_KEY"):
        ai_text = _call_openai_chat(
            system_prompt="너는 한국 전국 도매시장 농수산물 빅데이터 AI 큐레이터다. 소비자에게 친근하고 생생한 2~3문장 브리핑을 작성하라.",
            user_prompt=(
                f"시장:{market_name}, 카테고리:{category_type}, 1위 품목:{item_name}, "
                f"주요 산지:{top_origin_region}({origin_share}%), 30일 평균 대비 출하:{surge}%, "
                f"가격변동:{price_diff_pct}%, 추천 페어링:{partner}, 7일 예측:{optimal_buy_comment}"
            ),
        )
        if ai_text:
            return ai_text

    origin_tag = f"{top_origin_region}발 " if top_origin_region else ""
    if category_type == CategoryType.VEGETABLE:
        place_hint = "시장 인근 신선한 쌈밥·나물 정식 맛집과 산지직송 생채소 특가를 함께 만나보세요."
    elif category_type == CategoryType.FRUIT:
        place_hint = "당일 수확 생과일 디저트·타르트 카페와 산지직송 반값 혜택을 놓치지 마세요."
    else:
        place_hint = f"{partner}을 곁들인 제철 미식 궁합과 인근 횟집 큐레이션을 바로 확인해 보세요."

    if surge >= 250:
        price_phrase = (
            f"경락 단가도 평월 대비 {abs(price_diff_pct)}% 하락해 지금이 가장 신선하고 가성비가 최고조이며,"
            if price_diff_pct <= -5
            else "시세까지 안정세를 유지해 최상의 가성비를 보이고 있으며,"
        )
        second_hint = ""
        if len(detections) > 1 and detections[1]["surge_ratio"] >= 180:
            second_hint = f" '{detections[1]['item_name']}'({round(detections[1]['surge_ratio'])}%) 역시 동반 출하 절정입니다."
        return (
            f"오늘 {market_name}에 {origin_tag}'{item_name}' 출하량이 평월 대비 {surge}% 쏟아졌습니다! "
            f"{price_phrase} {place_hint}{second_hint}"
        )

    if surge >= 150:
        return (
            f"{market_name}에 {origin_tag}'{item_name}' 출하량이 평월 대비 {surge}% 증가하며 "
            f"본격적인 제철 소비 구간에 진입했습니다. {place_hint}"
        )

    overall_pct = round((total_today_vol / max(total_avg_vol, 1.0)) * 100.0)
    return (
        f"오늘 {market_name} 총 경매량은 {round(total_today_vol):,}kg(평년 대비 {overall_pct}%)이며 "
        f"{origin_tag}'{item_name}' 물량이 가장 활발합니다. {place_hint}"
    )


def generate_pairing_recipe(
    item_name: str,
    origin_region: str = "",
    style: str = "home",
    category_type: str = "",
    market_name: str = "",
    save_to_db: bool = True,
) -> dict:
    clean_item = item_name.strip()
    clean_style = style if style in ("home", "camping", "biz") else "home"
    origin_prefix = f"{origin_region} " if origin_region else ""

    preset = COMPANION_PAIRINGS.get(clean_item)
    if preset:
        partner_item = preset["partner"]
        title_map = {
            "home": preset["home_title"],
            "camping": preset["camping_title"],
            "biz": preset["biz_title"],
        }
        title = title_map[clean_style]
        pairing_summary = preset["pairing_summary"]
        ingredients = list(preset["ingredients"])
        steps = list(preset["steps"])
        storage_tip = preset["storage_tip"]
        marketing_copy = preset["marketing_copy"]
    else:
        if category_type == CategoryType.FRUIT:
            partner_item = "마스카포네 크림 & 바삭한 그래놀라"
            title = f"{origin_prefix}{clean_item} 제철 과일 볼 & 수제 크림 디저트"
            ingredients = [
                f"{origin_prefix}당일 수확 제철 {clean_item} 350g",
                "그릭요거트 또는 마스카포네 크림 150g",
                "허니 그래놀라 1컵 · 민트 잎 & 레몬즙 약간",
            ]
            steps = [
                f"1단계(손질): 신선한 {clean_item}은 흐르는 찬물에 가볍게 헹궈 물기를 완전히 제거한 뒤 한입 크기로 썰어둡니다.",
                "2단계(크림 레이어링): 볼 바닥에 차가운 그릭요거트와 마스카포네 크림을 깔고 손질한 과일을 넉넉히 올립니다.",
                "3단계(피니시): 허니 그래놀라와 레몬즙·민트를 곁들이면 홈카페 수준의 제철 브런치·디저트가 완성됩니다.",
            ]
            storage_tip = f"{clean_item}은 세척하지 않은 채 키친타월을 깐 밀폐용기에 담아 2~4℃ 냉장 보관 시 본연의 당도가 오래 유지됩니다."
            pairing_summary = f"오늘 경매 반입량이 급증한 {origin_prefix}{clean_item} 본연의 산뜻한 단맛에 부드러운 유제품 크림이 어우러져 별도 설탕 없이도 깊은 풍미를 냅니다."
            marketing_copy = f"🍓 산지직송 {origin_prefix}{clean_item} 대량 입고! 오늘 갓 경매된 신선 제철 원물로 만든 스페셜 디저트를 매장 특가로 만나보세요."
        elif category_type == CategoryType.VEGETABLE:
            partner_item = "들기름·된장 쌈장 & 구운 두부"
            title = f"{origin_prefix}{clean_item} 향긋 들기름 무침 & 제철 쌈밥 한상"
            ingredients = [
                f"{origin_prefix}산지직송 제철 {clean_item} 300g",
                "국산 들기름 1.5T · 다진 마늘 0.5T · 국간장 1T",
                "부친 두부 반 모 · 통깨 듬뿍",
            ]
            steps = [
                f"1단계(전처리): {clean_item}은 뿌리와 시든 겉잎을 다듬고 흐르는 물에 두 번 헹군 뒤 아삭한 식감을 위해 물기를 털어냅니다.",
                "2단계(향긋 양념): 국간장과 다진 마늘로 기본 간을 맞추고 마지막에 향긋한 생들기름과 통깨를 넣어 손끝으로 살살 버무립니다.",
                "3단계(상생 한상): 노릇하게 구운 두부 또는 수육 한 점과 함께 곁들이면 영양 균형과 제철 향이 살아있는 로컬 밥상이 완성됩니다.",
            ]
            storage_tip = f"{clean_item}은 젖은 키친타월로 뿌리·줄기를 감싼 뒤 지퍼백에 세워 야채칸에 보관하면 수분 증발을 막을 수 있습니다."
            pairing_summary = f"제철이 절정에 오른 {origin_prefix}{clean_item}의 풍부한 무기질과 향기가 고소한 생들기름·단백질 반찬과 최상의 밸런스를 이룹니다."
            marketing_copy = f"🥬 오늘 도매시장 반입량 급상승 중인 {origin_prefix}{clean_item}! 아삭아삭 살아있는 제철 채소 정식으로 건강한 한 끼를 경험해 보세요."
        else:
            partner_item = "무 · 대파 · 청양고추 맑은 육수"
            title = f"{origin_prefix}{clean_item} 제철 맑은 탕(지리) & 산초 양념 구이"
            ingredients = [
                f"{origin_prefix}당일 위판 {clean_item} 500g",
                "나박 썬 무 150g · 대파 1대 · 다진 마늘 1T",
                "멸치다시마 육수 800ml · 청양고추 1개 · 국간장",
            ]
            steps = [
                f"1단계(육수 내기): 냄비에 무와 멸치다시마 육수를 넣고 무가 반쯤 투명해질 때까지 10분간 먼저 끓여 깊은 감칠맛을 냅니다.",
                f"2단계(주재료 투입): 손질한 {clean_item}을 넣고 센 불에서 한소끔 끓이며 떠오르는 거품을 깔끔하게 걷어냅니다.",
                "3단계(풍미 완성): 송송 썬 대파와 다진 마늘·국간장으로 간을 맞추고 청양고추를 살짝 더해 시원 칼칼한 제철 한 그릇을 완성하세요.",
            ]
            storage_tip = f"당일 위판된 {clean_item}은 핏물과 내장을 깨끗이 손질해 소금물에 한 번 헹군 뒤 냉장 0℃ 보관 또는 소분 급속 냉동하세요."
            pairing_summary = f"오늘 출하량이 폭증한 {origin_prefix}{clean_item}은 별다른 양념 없이 맑은 무 육수와 대파만 더해도 바다 본연의 시원한 감칠맛이 폭발합니다."
            marketing_copy = f"🐟 새벽 위판장 직송 {origin_prefix}{clean_item} 초특가 입하! 오늘 들어온 활어·생물 원물만의 압도적인 신선함을 지금 매장에서 경험하세요."

    if clean_style == "camping" and not preset:
        title = f"[캠핑 바베큐 추천] 그리들 {origin_prefix}{clean_item} 버터 구이 & 곁들임"
        steps[1] = f"2단계(그리들 조리): 중약불로 달군 캠핑 그리들에 버터 또는 올리브오일을 두르고 {clean_item}을 앞뒤로 노릇하게 구워 풍미를 응축합니다."
    elif clean_style == "biz" and not preset:
        title = f"[매장 특선 POP] 오늘 산지직송 {origin_prefix}{clean_item} 스페셜 메뉴"

    engine_name = "agrisea-llm-curator-v1"
    if os.environ.get("OPENAI_API_KEY"):
        ai_json = _call_openai_chat(
            system_prompt=(
                "너는 한국 제철 식재료 전문 셰프 겸 F&B 마케터다. 반드시 JSON만 반환하라. "
                '키: "title", "pairing_summary", "ingredients"(문자열 리스트), '
                '"steps"(3개 문자열 리스트), "storage_tip", "marketing_copy".'
            ),
            user_prompt=(
                f"식재료:{origin_prefix}{clean_item}, 추천페어링:{partner_item}, "
                f"스타일:{clean_style}, 기준시장:{market_name}"
            ),
        )
        if ai_json:
            try:
                parsed = json.loads(ai_json.strip().removeprefix("```json").removesuffix("```"))
                title = parsed.get("title", title)
                pairing_summary = parsed.get("pairing_summary", pairing_summary)
                ingredients = parsed.get("ingredients", ingredients)
                steps = parsed.get("steps", steps)
                storage_tip = parsed.get("storage_tip", storage_tip)
                marketing_copy = parsed.get("marketing_copy", marketing_copy)
                engine_name = "openai-gpt-curator"
            except Exception:
                pass

    if save_to_db:
        PairingRecipeLog.objects.create(
            item_name=clean_item,
            origin_region=origin_region,
            partner_item=partner_item,
            style=clean_style,
            title=title,
            pairing_summary=pairing_summary,
            ingredients=ingredients,
            steps=steps,
            storage_tip=storage_tip,
            marketing_copy=marketing_copy,
            engine_name=engine_name,
        )

    return {
        "item_name": clean_item,
        "origin_region": origin_region,
        "partner_item": partner_item,
        "style": clean_style,
        "title": title,
        "pairing_summary": pairing_summary,
        "ingredients": ingredients,
        "steps": steps,
        "storage_tip": storage_tip,
        "marketing_copy": marketing_copy,
        "engine_name": engine_name,
    }
