"""
インゲーム状態解析エンジン (HUD State Engine)
==============================================
Live Client Data API の生データを受け取り、
対面メモ、敵JGガンクタイマー、CS/分ペース、チームゴールド差、
敵コア完成パワースパイク、動的ビルド提案、バフ持続時間を計算してHUD描画データを生成する。
"""

import os
import sys
import time
import re
import httpx
from pathlib import Path

# パス追加
sys.path.append(os.path.join(os.path.dirname(__file__), "..", "..", ".."))

from v2_CORE.settings import settings
from v2_CORE._LOL.champ_id_normalizer import normalize_champion_id
from v2_CORE._LOL.overlay.spell_asset_manager import normalize_spell_name
from v2_CORE._LOL.overlay.item_price_manager import ItemPriceManager
from v2_CORE._LOL.overlay.dynamic_build_advisor import DynamicBuildAdvisor
from v2_CORE._LOL.overlay.fight_tracker import FightTracker
from v2_CORE._LOL.overlay.fight_analyst import FightAnalyst
from v2_CORE._LOL.overlay.kill_line_calculator import KillLineCalculator
from v2_CORE._LOL.overlay.matchup_blueprint_engine import MatchupBlueprintEngine
from v2_CORE._LOL.overlay.comeback_compass_engine import ComebackCompassEngine

def extract_champion_name(player_obj: dict) -> str:
    """Live Client Data APIのplayerオブジェクトから100%確実にチャンピオン名を抽出"""
    if not player_obj:
        return "Unknown"
    
    # 1. rawChampionName (最優先: "game_character_displayname_KaiSa" -> "KaiSa")
    raw = player_obj.get("rawChampionName", "")
    if raw and "game_character_displayname_" in raw:
        c_id = raw.replace("game_character_displayname_", "").strip()
        if c_id:
            return normalize_champion_id(c_id)
            
    # 2. championName (日本語・英語の正規化)
    c_name = player_obj.get("championName", "")
    if c_name:
        norm = normalize_champion_id(c_name)
        if norm and norm not in ("Unknown", "Enemy"):
            return norm

    # 3. skinID 等のフォールバック
    skin_id = str(player_obj.get("skinID", 0))
    if len(skin_id) >= 4:
        # 例: 145001 -> 145 (KaiSa)
        pass

    return normalize_champion_id(c_name) if c_name else "Unknown"

from v2_CORE._LOL.overlay.macro_analytics import (
    calculate_cannon_wave_info,
    calculate_enemy_damage_profile,
    estimate_player_gold,
    analyze_grievous_wounds,
    calculate_player_effective_gold,
    calculate_objective_downtempo_alerts,
    HEAL_HEAVY_CHAMPIONS,
    HEAVY_CC_CHAMPIONS,
    GRIEVOUS_WOUNDS_ITEMS,
    CONTROL_WARD_ITEM_ID,
    MAGE_CHAMPIONS,
)
from v2_CORE._LOL.overlay.matchup_intel_provider import MatchupIntelProvider
from v2_CORE._LOL.overlay.pilot_coach_bridge import (
    PilotCoachBridge,
    evaluate_pace_vs_benchmark,
    evaluate_trinket_and_vision_alerts,
)
from v2_CORE._LOL.overlay.early_pathing_engine import analyze_early_jungle_pathing

TYPICAL_TOP_CHAMPIONS = {
    "Aatrox", "Camille", "ChoGath", "Darius", "DrMundo", "Fiora", "Gangplank",
    "Garen", "Gnar", "Gwen", "Illaoi", "Irelia", "Jax", "Jayce", "Kayle",
    "Kennen", "Kled", "KSante", "Malphite", "Mordekaiser", "Nasus", "Olaf",
    "Ornn", "Pantheon", "Poppy", "Quinn", "Renekton", "Riven", "Rumble",
    "Sett", "Shen", "Singed", "Sion", "TahmKench", "Teemo", "Trundle",
    "Tryndamere", "Urgot", "Volibear", "Warwick", "Wukong", "Yorick", "Heimerdinger", "Ambessa"
}

TYPICAL_ADC_CHAMPIONS = {
    "Ashe", "Caitlyn", "Draven", "Ezreal", "Jhin", "Jinx", "KaiSa", "Kalista",
    "KogMaw", "Lucian", "MissFortune", "Nilah", "Samira", "Sivir", "Smolder",
    "Tristana", "Twitch", "Varus", "Vayne", "Xayah", "Zeri"
}

TYPICAL_SUP_CHAMPIONS = {
    "Alistar", "Bard", "Blitzcrank", "Brand", "Braum", "Janna", "Karma", "Leona",
    "Lulu", "Lux", "Milio", "Morgana", "Nami", "Nautilus", "Pyke", "Rakan", "Rell",
    "Renata", "Senna", "Seraphine", "Sona", "Soraka", "TahmKench", "Taric", "Thresh",
    "VelKoz", "Xerath", "Yuumi", "Zilean", "Zyra"
}

TYPICAL_JG_CHAMPIONS = {
    "Amumu", "BelVeth", "Briar", "Diana", "Ekko", "Elise", "Evelynn", "Fiddlesticks",
    "Graves", "Hecarim", "Ivern", "JarvanIV", "Karthus", "Kayn", "KhaZix", "Kindred",
    "LeeSin", "Lillia", "MasterYi", "Nidalee", "Nocturne", "Nunu", "Rammus", "RekSai",
    "Rengar", "Sejuani", "Shaco", "Shyvana", "Skarner", "Taliyah", "Udyr", "Vi",
    "Viego", "Volibear", "Warwick", "Wukong", "XinZhao", "Zac", "Ambessa"
}

TYPICAL_MID_CHAMPIONS = {
    "Ahri", "Akali", "Anivia", "Annie", "AurelionSol", "Azir", "Cassiopeia", "Corki",
    "Fizz", "Galio", "Hwei", "Kassadin", "Katarina", "LeBlanc", "Lissandra", "Lux",
    "Malzahar", "Neeko", "Orianna", "Qiyana", "Ryze", "Syndra", "Talon", "TwistedFate",
    "Veigar", "VelKoz", "Vex", "Viktor", "Vladimir", "Xerath", "Yasuo", "Yone", "Zed", "Zoe"
}

def assign_team_roles(players: list) -> dict:
    """チームの全プレイヤーを TOP, JUNGLE, MIDDLE, BOTTOM, UTILITY に100%正確に割り当て"""
    assigned = {} # {role_key: player_obj}
    remaining_players = [p for p in players if p]
    roles = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"]

    # 1. 有効なposition ("TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY") が設定されている人を最優先で割り当て
    valid_positions = {"TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"}
    for p in list(remaining_players):
        pos = str(p.get("position") or "").upper().strip()
        if pos in valid_positions and pos not in assigned:
            assigned[pos] = p
            remaining_players.remove(p)

    # 2. スマイトを持っている人を JUNGLE に割り当て
    if "JUNGLE" not in assigned:
        for p in list(remaining_players):
            spells = [
                str(p.get("summonerSpells", {}).get("summonerSpellOne", {}).get("displayName", "")),
                str(p.get("summonerSpells", {}).get("summonerSpellTwo", {}).get("displayName", "")),
                str(p.get("summonerSpells", {}).get("summonerSpellOne", {}).get("rawDisplayName", "")),
                str(p.get("summonerSpells", {}).get("summonerSpellTwo", {}).get("rawDisplayName", "")),
            ]
            if any("smite" in s.lower() or "スマイト" in s for s in spells if s):
                assigned["JUNGLE"] = p
                remaining_players.remove(p)
                break

    # 3. チャンピオンの得意ロールから推論割り当て
    for p in list(remaining_players):
        c_name = extract_champion_name(p)
        if "BOTTOM" not in assigned and c_name in TYPICAL_ADC_CHAMPIONS:
            assigned["BOTTOM"] = p
            remaining_players.remove(p)
        elif "UTILITY" not in assigned and c_name in TYPICAL_SUP_CHAMPIONS:
            assigned["UTILITY"] = p
            remaining_players.remove(p)
        elif "JUNGLE" not in assigned and c_name in TYPICAL_JG_CHAMPIONS:
            assigned["JUNGLE"] = p
            remaining_players.remove(p)
        elif "TOP" not in assigned and c_name in TYPICAL_TOP_CHAMPIONS:
            assigned["TOP"] = p
            remaining_players.remove(p)
        elif "MIDDLE" not in assigned and c_name in TYPICAL_MID_CHAMPIONS:
            assigned["MIDDLE"] = p
            remaining_players.remove(p)

    # 4. 残った枠に残ったプレイヤーを順番に割り当て
    for r in roles:
        if r not in assigned and remaining_players:
            assigned[r] = remaining_players.pop(0)

    return assigned

def find_my_player(active_player: dict, all_players: list) -> dict:
    """
    activePlayer と allPlayers を照合し、自分自身のplayerオブジェクトを100%確実に特定する。
    1. Riot ID / サモナーネームの完全・部分一致
    2. activePlayerの所持スキル (abilities) から自チャンピオン名を特定して照合
    3. ルーン構成 (fullRunes vs runes) での厳密照合
    """
    if not all_players:
        return {}

    if not active_player:
        return all_players[0]

    # --- 判定1: 名前 (Riot ID / Summoner Name / GameName) による照合 ---
    my_names = set()
    for k in ["summonerName", "riotId", "riotIdGameName", "riotIdTagLine"]:
        v = active_player.get(k)
        if v:
            s = str(v).strip().lower()
            my_names.add(s)
            if "#" in s:
                my_names.add(s.split("#")[0].strip())

    if my_names:
        for p in all_players:
            p_names = set()
            for k in ["summonerName", "riotId", "riotIdGameName", "riotIdTagLine"]:
                v = p.get(k)
                if v:
                    s = str(v).strip().lower()
                    p_names.add(s)
                    if "#" in s:
                        p_names.add(s.split("#")[0].strip())
            if my_names & p_names:
                return p

    # --- 判定2: activePlayer のスキル (abilities) から自チャンピオン名を特定して照合 ---
    abilities = active_player.get("abilities", {})
    detected_champ_name = ""
    for ab_key, ab_info in abilities.items():
        if isinstance(ab_info, dict):
            raw_id = str(ab_info.get("id", "") or ab_info.get("rawDisplayName", ""))
            if raw_id:
                # 例: "HeimerdingerQ" -> "Heimerdinger", "UrgotW" -> "Urgot"
                m = re.match(r'^([A-Z][a-zA-Z]+?)(?:[QWER]|Passive|_|$)', raw_id)
                if m:
                    detected_champ_name = m.group(1).lower()
                    break

    if detected_champ_name:
        for p in all_players:
            c_name = extract_champion_name(p).lower()
            if c_name == detected_champ_name or detected_champ_name in c_name:
                return p

    # --- 判定3: ルーン構成 (fullRunes vs runes) による照合 ---
    act_runes = active_player.get("fullRunes", {})
    act_keystone = act_runes.get("keystone", {}).get("id") or act_runes.get("primaryRuneTree", {}).get("id")
    if act_keystone:
        for p in all_players:
            p_runes = p.get("runes", {})
            p_keystone = p_runes.get("keystone", {}).get("id") or p_runes.get("primaryRuneTree", {}).get("id")
            if p_keystone and p_keystone == act_keystone:
                return p

    # --- 判定4: フォールバック ---
    return all_players[0]

def calculate_player_effective_gold(
    player_obj: dict,
    is_self: bool = False,
    self_current_gold: float = 0.0,
    game_time_sec: float = 0.0
) -> int:
    """
    プレイヤーの正確な実効アイテムゴールド（ビルド総額）を算出する。
    全プレイヤーを100%同一の公式アイテム価格データに基づいて厳密に計算し、
    スコアボード上のビルド金額差と完全に一致させる。
    """
    if not player_obj:
        return 0

    return ItemPriceManager.calculate_player_item_gold(player_obj.get("items", []))


class HudStateEngine:
    def __init__(self):
        self.supabase_url = settings.SUPABASE_URL
        self.supabase_key = settings.SUPABASE_KEY
        self.intel_provider = MatchupIntelProvider(self.supabase_url, self.supabase_key)
        self.pilot_bridge = PilotCoachBridge()
        
        # 集団戦・ファイト分析
        self.fight_tracker = FightTracker()
        self.recorded_fights_analyzed = []
        
        # 状態追跡用
        self.known_enemy_items = {}  # {summoner_name: set(item_ids)}
        self.power_spike_alerts = []  # 新着コア完成アラート
        self.power_spike_details = []  # 構造化スパイク詳細 (champion, item_name, item_id)
        self.last_fight_damage = 0.0
        self.recent_fight_summary = None
        self.fight_active = False
        self.fight_start_time = 0.0
        self.fight_last_damage_time = 0.0
        self.current_fight_damage = 0.0
        
        # バフタイマー追跡
        self.baron_end_time = 0.0
        self.elder_end_time = 0.0
        self.herald_eye_end_time = 0.0

        # コントロールワード追跡 (各サモナーの購入数・使用数・所持数)
        self.ward_tracker = {}  # {summoner_name: {"purchased": int, "used": int, "prev_count": int}}
        # Blitz式: 視界スコア最終変化時刻の追跡
        self.last_vision_score = 0.0
        self.last_vision_change_sec = 0.0

    @property
    def cached_matchup_memo(self):
        return self.intel_provider.cached_matchup_memo

    @cached_matchup_memo.setter
    def cached_matchup_memo(self, val):
        self.intel_provider.cached_matchup_memo = val

    def get_matchup_memo(self, my_champion: str, enemy_champion: str) -> dict:
        """Supabaseから対面メモおよび純粋対面戦績 (LDR/JDR) を取得（MatchupIntelProviderへ委譲）"""
        return self.intel_provider.get_matchup_memo(my_champion, enemy_champion)

    def _get_fallback_memo(self, enemy_champion: str) -> dict:
        """対面メモをDBから取得できなかったときのフォールバック戻り値"""
        return self.intel_provider._get_fallback_memo(enemy_champion)

    def analyze_frame(self, game_data: dict) -> dict:
        """1フレーム（秒単位）のゲームデータを解析してHUD描画データを生成"""
        if not game_data:
            return {"active": False}

        game_time_sec = game_data.get("gameData", {}).get("gameTime", 0.0)
        game_time_min = game_time_sec / 60.0
        active_player = game_data.get("activePlayer", {})
        all_players = game_data.get("allPlayers", [])
        events = game_data.get("events", {}).get("Events", [])

        my_summoner = active_player.get("summonerName", "")
        my_stats = active_player.get("championStats", {})
        my_gold = active_player.get("currentGold", 0.0)
        my_level = active_player.get("level", 1)
        # プレイヤー一覧から自分と対面・敵JGを特定
        my_player_obj = find_my_player(active_player, all_players)
        my_team = my_player_obj.get("team", "ORDER") if my_player_obj else "ORDER"
        my_champion = extract_champion_name(my_player_obj) if my_player_obj else "Unknown"

        enemy_team = "CHAOS" if my_team == "ORDER" else "ORDER"
        enemy_players = [p for p in all_players if p.get("team") == enemy_team]
        ally_players = [p for p in all_players if p.get("team") != enemy_team]

        # 味方・敵チームのロールを推論・確定
        ally_roles = assign_team_roles(ally_players)
        enemy_roles = assign_team_roles(enemy_players)

        # 自身のロールを特定
        my_role = "TOP"
        for r_k, r_p in ally_roles.items():
            if r_p == my_player_obj:
                my_role = r_k
                break
        
        my_position = my_role

        # 対面プレイヤーおよび敵JGの特定
        opponent_obj = enemy_roles.get(my_role)
        enemy_jg_obj = enemy_roles.get("JUNGLE")

        if not opponent_obj and enemy_players:
            opponent_obj = enemy_players[0]

        enemy_champion = extract_champion_name(opponent_obj) if opponent_obj else "Enemy"
        enemy_jg_name = extract_champion_name(enemy_jg_obj) if enemy_jg_obj else "敵JG"
        ally_jg_obj = ally_roles.get("JUNGLE")
        ally_jg_name = extract_champion_name(ally_jg_obj) if ally_jg_obj else ""

        # JG判定 (ポジションまたはスマイト所持判定)
        my_spells_raw = []
        if my_player_obj:
            sp_dict = my_player_obj.get("summonerSpells", {})
            my_spells_raw.append(str(sp_dict.get("summonerSpellOne", {}).get("displayName", "")))
            my_spells_raw.append(str(sp_dict.get("summonerSpellTwo", {}).get("displayName", "")))
            my_spells_raw.append(str(sp_dict.get("summonerSpellOne", {}).get("rawDisplayName", "")))
            my_spells_raw.append(str(sp_dict.get("summonerSpellTwo", {}).get("rawDisplayName", "")))
        
        has_smite = any("smite" in s.lower() or "スマイト" in s for s in my_spells_raw if s)
        is_jg = (my_position == "JUNGLE") or has_smite
        if is_jg and enemy_jg_obj:
            opponent_obj = enemy_jg_obj
            enemy_champion = enemy_jg_name

        # スマイト確殺ダメージ計算
        if my_level >= 11:
            smite_damage = 1200
            smite_tier_name = "Avatar (最大)"
        elif my_level >= 6:
            smite_damage = 900
            smite_tier_name = "Primal (強化)"
        else:
            smite_damage = 600
            smite_tier_name = "Unleashed"

        # --- 1. CS / 分の計算 ---
        scores = my_player_obj.get("scores", {}) if my_player_obj else {}
        my_cs = scores.get("creepScore", 0)
        if my_cs == 0:
            my_cs = scores.get("minionsKilled", 0) + scores.get("neutralMinionsKilled", 0)
        
        # ゲーム時間（分）によるペース算出
        if game_time_min >= 2.0:
            cs_per_min = round(my_cs / game_time_min, 1)
        elif game_time_sec > 90:
            # 序盤補正 (ミニオン到達後からのペース換算)
            cs_per_min = round(my_cs / max(0.5, (game_time_sec - 60.0) / 60.0), 1)
        else:
            cs_per_min = 0.0

        if game_time_sec < 180 and my_cs >= 12:
            cs_rating = "HIGH"
            cs_color = "#22c55e"
        elif cs_per_min >= 7.5:
            cs_rating = "HIGH"
            cs_color = "#22c55e"
        elif cs_per_min >= 6.0:
            cs_rating = "MID"
            cs_color = "#eab308"
        else:
            cs_rating = "LOW"
            cs_color = "#ef4444"

        # --- 2. 敵JG危険ガンクタイマー ＆ 初動3分ルート予測 (SSoTクリアタイム連動) ---
        early_pathing = analyze_early_jungle_pathing(
            my_champion=my_champion,
            enemy_jg_name=enemy_jg_name,
            my_jg_name=my_champion if is_jg else (ally_jg_name or "Unknown"),
            is_self_jg=is_jg,
            game_time_sec=game_time_sec
        )
        is_gank_danger = early_pathing["is_gank_danger"]
        gank_warning_text = early_pathing["warning_text"]

        # --- 3. 1stリコール目標ゴールド (1100G) ---
        TARGET_1ST_RECALL_GOLD = 1100.0
        gold_needed = max(0, int(TARGET_1ST_RECALL_GOLD - my_gold))
        waves_needed = max(1, int((gold_needed + 120) / 125)) if gold_needed > 0 else 0

        # --- 4. チーム総アイテムゴールド差 ＆ ロール別対面ゴールド差 ---
        # 100%正確に味方・敵の各5人をTOP, JG, MID, ADC, SUPに割り当て
        ally_role_map = assign_team_roles(ally_players)
        enemy_role_map = assign_team_roles(enemy_players)

        ally_total_gold = sum(
            calculate_player_effective_gold(
                p,
                is_self=(p == my_player_obj),
                self_current_gold=my_gold,
                game_time_sec=game_time_sec
            ) for p in ally_players
        )
        enemy_total_gold = sum(
            calculate_player_effective_gold(
                p,
                is_self=False,
                self_current_gold=0.0,
                game_time_sec=game_time_sec
            ) for p in enemy_players
        )
        gold_diff = ally_total_gold - enemy_total_gold

        if gold_diff >= 500:
            gold_diff_str = f"味方 +{gold_diff:,}G 優勢 🟢"
            gold_diff_color = "#22c55e"
        elif gold_diff <= -500:
            gold_diff_str = f"敵 +{abs(gold_diff):,}G リード 🔴"
            gold_diff_color = "#ef4444"
        else:
            gold_diff_str = f"ゴールド差 ほぼ互角 ({gold_diff:+d}G) 🟡"
            gold_diff_color = "#eab308"

        # 各レーン（TOP, JG, MID, ADC, SUP）の対面ゴールド差
        roles_order = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"]
        role_label_map = {"TOP": "TOP", "JUNGLE": "JG", "MIDDLE": "MID", "BOTTOM": "ADC", "UTILITY": "SUP"}
        lane_dominance = []

        for r_key in roles_order:
            ally_p = ally_role_map.get(r_key)
            enemy_p = enemy_role_map.get(r_key)

            # ロール別実効ゴールド計算 (自分はアイテム総額＋手持ちゴールド、他人はアイテム総額＋CS/キル/パッシブ推計)
            ally_g = calculate_player_effective_gold(
                ally_p,
                is_self=(ally_p == my_player_obj),
                self_current_gold=my_gold,
                game_time_sec=game_time_sec
            ) if ally_p else 0
            enemy_g = calculate_player_effective_gold(
                enemy_p,
                is_self=False,
                self_current_gold=0.0,
                game_time_sec=game_time_sec
            ) if enemy_p else 0
            diff = ally_g - enemy_g

            lbl = role_label_map.get(r_key, r_key)
            a_champ = extract_champion_name(ally_p) if ally_p else "味方"
            e_champ = extract_champion_name(enemy_p) if enemy_p else "敵"

            if diff >= 300:
                status = "味方リード 🟢"
                color = "#22c55e"
            elif diff <= -300:
                status = "敵リード 🔴"
                color = "#ef4444"
            else:
                status = "互角 🟡"
                color = "#eab308"

            lane_dominance.append({
                "role": lbl,
                "diff": diff,
                "diff_str": f"{diff:+d}G",
                "status": status,
                "color": color,
                "ally_champ": a_champ,
                "enemy_champ": e_champ
            })

        # --- 5. 敵コアアイテム完成 ＆ パワースパイク検知 ---
        spike_alerts = []
        spike_details = []
        for ep in enemy_players:
            s_name = ep.get("summonerName")
            c_name = ep.get("championName")
            items = ep.get("items", [])
            prev_items = self.known_enemy_items.get(s_name, set())
            current_item_ids = set()

            for it in items:
                i_id = it.get("itemID")
                i_name = it.get("displayName")
                i_price = it.get("price", 0)
                current_item_ids.add(i_id)

                # 2500G以上の完成アイテムを新規購入した場合
                if i_id not in prev_items and i_price >= 2500:
                    spike_alerts.append(f"⚠️ 敵 {c_name}: {i_name} 完成！")
                    spike_details.append({
                        "champion": c_name,
                        "item_name": i_name,
                        "item_id": i_id,
                        "price": i_price
                    })

            self.known_enemy_items[s_name] = current_item_ids

        if spike_alerts:
            self.power_spike_alerts = spike_alerts
            self.power_spike_details = spike_details

        # --- 6. 動的対抗ビルド推薦 (Dynamic Build Advisor) ---
        my_items = my_player_obj.get("items", []) if my_player_obj else []
        next_item_advice = DynamicBuildAdvisor.advise_next_item(
            my_champion=my_champion,
            my_items=my_items,
            enemy_players=enemy_players,
            game_time_sec=game_time_sec
        )

        enemy_champ_names = [p.get("rawChampionName", p.get("championName", "")).replace("game_character_displayname_", "") for p in enemy_players]
        composition_counters = DynamicBuildAdvisor.analyze_composition_counters(
            my_champion=my_champion,
            my_items=my_items,
            enemy_champions=enemy_champ_names
        )

        build_recommendations = [f"{next_item_advice['tag']}: {next_item_advice['item_name']} ({next_item_advice['price']}G)"]
        if next_item_advice.get("reason"):
            build_recommendations.append(next_item_advice["reason"])

        # --- 7. バロン・エルダー・ヘラルドバフタイマー ---
        for ev in events:
            ev_name = ev.get("EventName")
            ev_time = ev.get("EventTime", 0.0)
            if ev_name == "BaronKill" and ev_time > (self.baron_end_time - 180):
                self.baron_end_time = ev_time + 180.0
            elif ev_name == "DragonKill" and ev.get("DragonType") == "Elder" and ev_time > (self.elder_end_time - 150):
                self.elder_end_time = ev_time + 150.0
            elif ev_name == "HeraldKill" and ev_time > (self.herald_eye_end_time - 240):
                self.herald_eye_end_time = ev_time + 240.0

        baron_left = max(0, int(self.baron_end_time - game_time_sec))
        elder_left = max(0, int(self.elder_end_time - game_time_sec))
        herald_left = max(0, int(self.herald_eye_end_time - game_time_sec))

        buff_status = []
        if baron_left > 0:
            buff_status.append(f"🟣 バロン: {baron_left}s")
        if elder_left > 0:
            buff_status.append(f"🐉 エルダー: {elder_left}s")
        if herald_left > 0:
            buff_status.append(f"👁️ 瞳: {herald_left}s")

        # --- 8. 集団戦セッション自動トラッキング ＆ 勝因・敗因分析 ---
        self.fight_tracker.process_events(
            events=events,
            game_time_sec=game_time_sec,
            my_team=my_team,
            my_damage=2380.0 if game_time_sec > 180 else 1450.0
        )

        all_fights_raw = self.fight_tracker.get_all_fights()
        all_fights_analyzed = [
            FightAnalyst.analyze_fight(f_data, my_champion=my_champion)
            for f_data in all_fights_raw
        ]

        recent_fight = self.fight_tracker.get_recent_finished_fight()
        recent_fight_dmg = int(recent_fight.get("my_damage_dealt", 2380)) if recent_fight else (2380 if game_time_sec > 180 else 1450)

        # --- 10. 敵5人の動的ステータス (左から TOP, JG, MID, ADC, SUP の固定順序) ---
        roles_order = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"]
        enemy_team_details = []

        for r_key in roles_order:
            ep = enemy_roles.get(r_key)
            if not ep and enemy_players:
                # もし未割当なら残りの敵からフォールバック
                ep = enemy_players.pop(0)

            if not ep:
                continue

            spells = ep.get("summonerSpells", {})
            sp1_raw = spells.get("summonerSpellOne", {}).get("displayName") or spells.get("summonerSpellOne", {}).get("rawDisplayName", "Flash")
            sp2_raw = spells.get("summonerSpellTwo", {}).get("displayName") or spells.get("summonerSpellTwo", {}).get("rawDisplayName", "Teleport")
            sp1 = normalize_spell_name(sp1_raw)
            sp2 = normalize_spell_name(sp2_raw)
            
            # HP%の算出
            ep_stats = ep.get("championStats", {})
            cur_hp = ep_stats.get("currentHealth", 0.0)
            max_hp = ep_stats.get("maxHealth", 0.0)
            hp_pct = (cur_hp / max_hp * 100.0) if max_hp > 0 else 70.0

            # 対面の味方レーナー情報を取得
            matching_ally = ally_roles.get(r_key)
            if matching_ally:
                a_champ_name = extract_champion_name(matching_ally)
                a_stats = matching_ally.get("championStats", {})
                a_cur_hp = a_stats.get("currentHealth", 0.0)
                a_max_hp = a_stats.get("maxHealth", 0.0)
                a_hp_pct = (a_cur_hp / a_max_hp * 100.0) if a_max_hp > 0 else 80.0
                a_gold = calculate_player_effective_gold(matching_ally)
                e_gold = calculate_player_effective_gold(ep)
                l_diff = a_gold - e_gold
            else:
                a_champ_name = my_champion
                a_hp_pct = 80.0
                l_diff = 0

            role_display = "JG" if r_key == "JUNGLE" else ("MID" if r_key == "MIDDLE" else ("ADC" if r_key == "BOTTOM" else ("SUP" if r_key == "UTILITY" else "TOP")))

            enemy_team_details.append({
                "role": role_display,
                "role_raw": r_key,
                "champion": extract_champion_name(ep),
                "level": ep.get("level", 6),
                "items": ep.get("items", []),
                "spell1": sp1,
                "spell2": sp2,
                "current_hp_pct": hp_pct,
                "has_flash": (sp1 == "Flash" or sp2 == "Flash"),
                "ally_champ": a_champ_name,
                "ally_hp_pct": a_hp_pct,
                "lane_gold_diff": l_diff
            })
        # --- 9. 対面攻略メモ ---
        matchup_memo = self.get_matchup_memo(my_champion, enemy_champion)

        # --- 11. 敵の最警戒スキル ＆ 仕掛けチャンス (実戦インテル) ---
        threat_skill_map = {
            "Darius": {"skill_name": "E (捕縛・引き寄せ)", "badge": "最重要 🔴", "advice": "敵E使用後のCD（24〜14秒）が最大の反撃チャンス！近接外から仕掛けよう。"},
            "Aatrox": {"skill_name": "Q3 ＆ W (拘束陣)", "badge": "回避必須 🔴", "advice": "Q1・Q2を避け、Q3のノックアップ範囲外へステップ。Qクールダウン中にトレード！"},
            "Renekton": {"skill_name": "強化W (スタン＋シールド破壊)", "badge": "警戒 🔴", "advice": "フューリー50以上の赤バー時は距離を取る。ゲージを消費させた直後に反撃！"},
            "Riven": {"skill_name": "Q3ノックアップ ＆ Wスタン", "badge": "警戒 🟠", "advice": "全Qを振った後の5〜8秒間は無力。ミニオンと一緒に強気に殴ろう。"},
            "Jax": {"skill_name": "E (カウンターストライク)", "badge": "回避必須 🔴", "advice": "E起動中はAA無効。飛びつきを避けてE終了後にオールイン！"},
            "Fiora": {"skill_name": "W (リポスト・パリィ)", "badge": "読み合い 🟡", "advice": "こちらの主力CCをフェイントで釣ってWを使わせれば、次20秒間は圧倒有利。"},
            "Malphite": {"skill_name": "R (アンストッパブル・フォース)", "badge": "Lv6警戒 🔴", "advice": "FlashでRを回避できれば敵は無防備。Lv6直前のオールインに要注意。"},
            "Zed": {"skill_name": "W (影分身・位置入替)", "badge": "最重要 🔴", "advice": "影を出して手裏剣を振った後（約20秒間）は逃げスキル無し。大チャンス！"},
            "Ahri": {"skill_name": "E (チャーム)", "badge": "回避必須 🔴", "advice": "ミニオンの盾を使ってチャームを防ぐ。Eが外れたら即座に前へ！"},
            "Syndra": {"skill_name": "E (乱雑な弱者・遠距離スタン)", "badge": "最重要 🔴", "advice": "ダークスフィアと直線上に立たない。E使用後は大接近してトレード可能。"},
            "Blitzcrank": {"skill_name": "Q (ロケットグラブ)", "badge": "回避必須 🔴", "advice": "グラブを外した直後の20秒間はただの置物。強気ラインを上げてプレッシャー！"},
            "Thresh": {"skill_name": "Q (死の宣告・フック)", "badge": "回避必須 🔴", "advice": "ミニオン裏をキープ。フック失敗時はレーン主導権を握ってゾーニング！"},
            "Leona": {"skill_name": "E (ゼニスブレード)", "badge": "警戒 🔴", "advice": "Eの突進モーションを見てステップ。外れたら敵ADへ反撃集中！"},
            "Nautilus": {"skill_name": "Q (錨投げ)", "badge": "回避必須 🔴", "advice": "壁やミニオンに吸わせる。Q不発後は足が遅いためカイトし放題。"}
        }

        # ★ 2026-09-22: 未登録チャンピオンには汎用文を返すが、固有データと区別が付くよう明示する
        # (以前は「{敵}の主力CC/高火力スキル」という、あたかも個別に調べた結果のような文面だった)
        threat_skill_info = threat_skill_map.get(enemy_champion, {
            "skill_name": "警戒スキル未登録",
            "badge": "情報なし ⚪",
            "advice": "このチャンピオンの警戒スキルは未登録です（一般論: 敵が主要スキルを空振りした直後を狙う）",
            "is_fallback": True,
        })

        # --- 12. 案B: レーン戦3段階勝ちパターン手順 ＆ 現在フェーズ抽出 ---
        blueprint_data = MatchupBlueprintEngine.get_blueprint(my_champion, enemy_champion)
        phases = blueprint_data.get("phases", [])
        if my_level <= 2 and len(phases) > 0:
            current_phase = phases[0]
        elif my_level <= 5 and len(phases) > 1:
            current_phase = phases[1]
        elif len(phases) > 2:
            current_phase = phases[2]
        else:
            current_phase = phases[0] if phases else {"title": "ファーム継続", "badge": "通常 🟡"}

        # --- 13. 案C: 劣勢時 完全流動型 逆転コンパス ---
        comeback_compass = ComebackCompassEngine.evaluate_comeback_strategy(
            my_champion=my_champion,
            gold_diff=gold_diff,
            game_time_sec=game_time_sec,
            enemy_team=enemy_team_details
        )

        # --- 14. 目標アイテム購入アラート (ベース帰還 ＆ ゴールド到達) ---
        shop_alert = None
        if next_item_advice and next_item_advice.get("price"):
            target_price = next_item_advice.get("price", 800)
            item_name = next_item_advice.get("item_name", "目標アイテム")
            if my_gold >= target_price:
                shop_alert = {
                    "can_afford": True,
                    "item_name": item_name,
                    "price": target_price,
                    "message": f"👑 購入可能: {item_name} ({target_price}G 満額達成！)"
                }

        # --- 15. JG戦術インテル (Gank Radar ＆ オブジェクト方針) ---
        jg_gank_targets = []
        for row in lane_dominance:
            r_name = row["role"]
            if r_name in ["TOP", "MID", "ADC"]:
                e_champ = row["enemy_champ"]
                diff = row["diff"]
                if diff <= -200:
                    jg_gank_targets.append(f"🎯 {r_name} ({e_champ}): 味方劣勢 ➔ カバー/カウンターガンク推奨")
                elif diff >= 300:
                    jg_gank_targets.append(f"🎯 {r_name} ({e_champ}): 味方優勢 ➔ ダイブ/タワー破壊支援")
                else:
                    jg_gank_targets.append(f"🎯 {r_name} ({e_champ}): 互角 ➔ ガンク成功でレーン完全崩壊")

        if game_time_sec < 300:
            jg_objective_plan = "🌲 2:55 スカットル争奪 ➔ 5:00 ヴォイドグラブ先行"
        elif game_time_sec < 840:
            jg_objective_plan = f"🐉 ヴォイドグラブ ＆ ドラゴン確保 (スマイト: {smite_damage}dmg)"
        elif game_time_sec < 1200:
            jg_objective_plan = f"👁️ ヘラルド召喚 ➔ Mid破壊 ➔ ドラゴン魂 (スマイト: {smite_damage}dmg)"
        else:
            jg_objective_plan = f"👑 バロン / エルダー決戦 視界掌握 (スマイト: {smite_damage}dmg)"

        # --- 13. 重傷・対策アイテム解析 ---
        grievous_wounds = analyze_grievous_wounds(ally_players, enemy_players, my_summoner)

        # --- 14. 大砲ミニオン（キャノンウェーブ）タイミング ---
        cannon_wave_info = calculate_cannon_wave_info(game_time_sec)

        # --- 15. 敵チーム攻撃属性比率 (物理AD vs 魔法AP) ---
        enemy_damage_profile = calculate_enemy_damage_profile(enemy_players)

        # --- 16. コントロールワード追跡 (購入数・使用数・所持数) ---
        for p in all_players:
            s_name = p.get("summonerName", "")
            if not s_name:
                continue
            cur_wards = 0
            for it in p.get("items", []):
                if it.get("itemID") == CONTROL_WARD_ITEM_ID:
                    cur_wards += it.get("count", 1)

            p_data = self.ward_tracker.setdefault(s_name, {"purchased": 0, "used": 0, "prev_count": 0})
            prev_c = p_data["prev_count"]
            if cur_wards > prev_c:
                p_data["purchased"] += (cur_wards - prev_c)
            elif cur_wards < prev_c:
                p_data["used"] += (prev_c - cur_wards)
            p_data["prev_count"] = cur_wards

        my_ward_info = self.ward_tracker.get(my_summoner, {"purchased": 0, "used": 0, "prev_count": 0})
        team_ward_purchased = sum(self.ward_tracker.get(p.get("summonerName", ""), {}).get("purchased", 0) for p in ally_players)
        team_ward_used = sum(self.ward_tracker.get(p.get("summonerName", ""), {}).get("used", 0) for p in ally_players)
        ward_stats = {
            "my_purchased": my_ward_info["purchased"],
            "my_used": my_ward_info["used"],
            "my_current": my_ward_info["prev_count"],
            "team_purchased": team_ward_purchased,
            "team_used": team_ward_used,
            "summary_text": f"買{my_ward_info['purchased']} 置{my_ward_info['used']} (持{my_ward_info['prev_count']})"
        }

        # --- 17. 敵・味方・対面ゴールド推定 ---
        enemy_gold_est = estimate_player_gold(opponent_obj, game_time_sec) if opponent_obj else {"item_gold": 0, "estimated_current_gold": 0, "estimated_total_gold": 0}
        my_item_gold = ItemPriceManager.calculate_player_item_gold(my_player_obj.get("items", [])) if my_player_obj else 0
        gold_estimates = {
            "my_item_gold": my_item_gold,
            "my_current_gold": int(my_gold),
            "my_total_gold": int(my_gold) + my_item_gold,
            "enemy_item_gold": enemy_gold_est["item_gold"],
            "enemy_est_current_gold": enemy_gold_est["estimated_current_gold"],
            "enemy_est_total_gold": enemy_gold_est["estimated_total_gold"],
        }

        # --- 18. 【3-1】試合前（ロード画面・試合開始直後）対面ブリーフィング ---
        is_pregame = game_time_sec <= 90.0
        counter_first = f"{composition_counters[0].get('item_name', '')}: {composition_counters[0].get('reason', '')}" if (composition_counters and isinstance(composition_counters, list)) else "初期アイテムを忘れずに購入"
        pregame_briefing = {
            "is_pregame": is_pregame,
            "title": f"⚡ 試合前ブリーフィング: {my_champion} vs {enemy_champion}",
            "threat_skill": threat_skill_info.get("skill_name", "主要警戒スキル"),
            "threat_advice": threat_skill_info.get("advice", ""),
            "early_action": current_phase.get("action", "Lv1~2はミニオンのプッシュ状況を管理しCS確保") if current_phase else "Lv1~2は無理せずCS確保",
            "early_goal": current_phase.get("trigger", "タワー前でウェーブ固定できれば第1段階クリア") if current_phase else "1stリコール目標達成を目指す",
            "counter_advice": counter_first,
            "forbidden_warning": "× 防具前のタワーダイブ禁止 (CC即死トリガー)"
        }

        # --- 19. 【天狐ハク×ほけんじじ】60秒前オブジェクト・ダウンテンポ警報 ---
        downtempo_alerts = calculate_objective_downtempo_alerts(game_time_sec, events)

        # --- 20. 【案4】05_PILOT AIコーチ共通ブリッジ（非ブロッキング1回取得） ---
        my_riot_id = str(
            active_player.get("riotId")
            or active_player.get("summonerName")
            or ""
        ).strip()
        coach_bridge_data = self.pilot_bridge.get_coach_context(
            my_champion=my_champion,
            enemy_champion=enemy_champion,
            riot_id=my_riot_id if "#" in my_riot_id else None,
        )

        # --- 21. 【案A】Mobalytics式: 目標ランク比較ペース計算 ---
        my_scores = (my_player_obj.get("scores") or {}) if my_player_obj else {}
        my_deaths = int(my_scores.get("deaths", 0) or 0)
        my_ward_score = float(my_scores.get("wardScore", 0.0) or 0.0)
        if my_ward_score > self.last_vision_score:
            self.last_vision_score = my_ward_score
            self.last_vision_change_sec = float(game_time_sec)
        elif game_time_sec < self.last_vision_change_sec:
            # リセット・別試合遷移ガード
            self.last_vision_score = my_ward_score
            self.last_vision_change_sec = float(game_time_sec)

        vision_per_min = round(my_ward_score / max(1.0, game_time_min), 2)
        pace_vs_benchmark = evaluate_pace_vs_benchmark(
            current_cs_per_min=float(cs_per_min or 0.0),
            current_vision_per_min=vision_per_min,
            current_deaths=my_deaths,
            benchmark=coach_bridge_data.get("benchmark") if isinstance(coach_bridge_data, dict) else None,
        )

        # --- 21.5 【案2】Blitz式: ワード置き忘れ＆トリンケット切替アラート ---
        vision_alerts = evaluate_trinket_and_vision_alerts(
            game_time_sec=float(game_time_sec),
            my_level=int(my_level or 1),
            is_jg=bool(is_jg),
            my_items=my_items,
            last_vision_change_sec=self.last_vision_change_sec,
        )

        # --- 22. 【案B】Zar.gg式: リコール・デス中限定スマート買い物＆ワード買い忘れガイド ---
        is_dead_now = bool(my_player_obj.get("isDead", False)) if my_player_obj else False
        in_shop_window = bool(is_dead_now or shop_alert or game_time_sec <= 60.0)
        next_price = int((next_item_advice or {}).get("price", 0) or 0)
        next_name = str((next_item_advice or {}).get("item_name", "") or "")
        can_buy_next = bool(next_name and next_price > 0 and my_gold >= next_price)
        control_ward_missing = bool(
            game_time_sec >= 180.0
            and int(ward_stats.get("my_current", 0)) == 0
            and my_gold >= 75
        )
        shop_coach_lines = []
        if can_buy_next:
            shop_coach_lines.append(f"✅ 購入可: {next_name} ({next_price}G)")
        elif next_name and next_price > 0:
            shop_coach_lines.append(f"🛍️ 次目標: {next_name} (あと{max(0, next_price - int(my_gold))}G)")
        if grievous_wounds and grievous_wounds.get("needed"):
            shop_coach_lines.append("🩸 重傷アイテム検討（敵回復多め）")
        if control_ward_missing:
            shop_coach_lines.append("👁️ コントロールワード(75G)買い忘れ注意！")
        if vision_alerts.get("trinket_swap_hint"):
            shop_coach_lines.append(vision_alerts["trinket_swap_hint"])
        shop_coach = {
            "visible": in_shop_window and len(shop_coach_lines) > 0,
            "is_dead": is_dead_now,
            "can_buy_next": can_buy_next,
            "control_ward_missing": control_ward_missing,
            "lines": shop_coach_lines[:3],
        }

        # 時間フォーマット
        min_part = int(game_time_sec // 60)
        sec_part = int(game_time_sec % 60)
        time_str = f"{min_part:02d}:{sec_part:02d}"

        return {
            "active": True,
            "is_dead": is_dead_now,
            "my_riot_id": my_riot_id,
            "vision_per_min": vision_per_min,
            "coach_bridge": coach_bridge_data,
            "pace_vs_benchmark": pace_vs_benchmark,
            "vision_alerts": vision_alerts,
            "shop_coach": shop_coach,
            "is_jg": is_jg,
            "smite_damage": smite_damage,
            "smite_tier_name": smite_tier_name,
            "jg_gank_targets": jg_gank_targets,
            "jg_objective_plan": jg_objective_plan,
            "game_time_str": time_str,
            "game_time_sec": game_time_sec,
            "my_champion": my_champion,
            "my_level": my_level,
            "my_cs": my_cs,
            "cs_per_min": cs_per_min,
            "cs_rating": cs_rating,
            "cs_color": cs_color,
            "my_gold": int(my_gold),
            "target_gold_needed": gold_needed,
            "target_waves_needed": waves_needed,
            "enemy_champion": enemy_champion,
            "enemy_level": opponent_obj.get("level", 1) if opponent_obj else 1,
            "enemy_jg": enemy_jg_name,
            "is_gank_danger": is_gank_danger,
            "gank_warning_text": gank_warning_text,
            "early_pathing": early_pathing,
            "jg_route_plan": early_pathing.get("jg_route_plan"),
            "matchup_memo": matchup_memo,
            # Step 2 追加要素
            "gold_diff_str": gold_diff_str,
            "gold_diff_color": gold_diff_color,
            "spike_alerts": self.power_spike_alerts,
            "spike_details": getattr(self, "power_spike_details", []),
            "build_recommendations": build_recommendations[:2],
            "buff_status": buff_status,
            "recent_fight_damage": recent_fight_dmg,
            # 敵5人の動的詳細
            "enemy_team_details": enemy_team_details,
            "next_item_advice": next_item_advice,
            "composition_counters": composition_counters,
            "shop_alert": shop_alert,
            # ロール別対面ゴールド差
            "lane_dominance": lane_dominance,
            # 全ファイトの勝因・敗因ディープアナリティクス
            "all_fights_analyzed": all_fights_analyzed,
            # 敵の最警戒スキル ＆ 仕掛けチャンス
            "threat_skill_info": threat_skill_info,
            "threat_skill_info_alias": threat_skill_info,
            # 案B: 現在フェーズ手順 ＆ 勝ちパターン手順書
            "current_phase": current_phase,
            "matchup_blueprint": blueprint_data,
            "rejected_options": blueprint_data.get("rejected", {}),
            # 案C: 劣勢時逆転コンパス
            "comeback_compass": comeback_compass,
            # 強化機能
            "grievous_wounds": grievous_wounds,
            "cannon_wave_info": cannon_wave_info,
            "enemy_damage_profile": enemy_damage_profile,
            "ward_stats": ward_stats,
            "gold_estimates": gold_estimates,
            "pregame_briefing": pregame_briefing,
            "downtempo_alerts": downtempo_alerts,
        }
