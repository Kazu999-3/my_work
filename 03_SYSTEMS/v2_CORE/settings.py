import os
from pathlib import Path
from typing import Optional
from pydantic_settings import BaseSettings, SettingsConfigDict

class SovereignSettings(BaseSettings):
    """
    Antigravity Sovereign OS v2.0: 統治環境設定 (Uniform Context)
    全ての絶対パスと環境変数をここで一元的に定義し、デグレードを防止する。
    """
    # 基本ルートパス (クロスプラットフォーム対応)
    ROOT_DIR: Path = Path(__file__).resolve().parent.parent.parent
    
    # 聖域の各部パス (Sovereign Rebuilt)
    THRONE_DIR: Path = ROOT_DIR 
    NEXUS_DIR: Path = ROOT_DIR / "01_INTEL"
    WORKSHOP_DIR: Path = ROOT_DIR / "03_SYSTEMS"
    FORGE_DIR: Path = ROOT_DIR / "02_FACTORY"
    CITADEL_DIR: Path = ROOT_DIR / ".agent/skills"
    LOG_DIR: Path = ROOT_DIR / "00_LOGS"
    
    # 記憶とデータベース
    VAULT_DIR: Path = NEXUS_DIR / "vault"
    CHROMA_DB_DIR: Path = VAULT_DIR / "chroma"
    NEXUS_ARCHIVE_PATH: Path = VAULT_DIR / "NEXUS_ARCHIVE.json"
    
    # エージェント・インフラ
    LEGACY_AGENTS_DIR: Path = WORKSHOP_DIR / "agents"
    V2_CORE_DIR: Path = WORKSHOP_DIR / "v2_CORE"
    SCRIPTS_DIR: Path = WORKSHOP_DIR / "INFRA/scripts"
    
    # 環境変数 (.env から読み込み)
    GAS_DEPLOYMENT_URL: Optional[str] = None
    ANTIGRAVITY_API_KEY: Optional[str] = None
    DISCORD_WEBHOOK: Optional[str] = None
    GEMINI_API_KEY: Optional[str] = None
    GEMINI_API_KEY_FREE: Optional[str] = None
    GROQ_API_KEY: Optional[str] = None
    DISCORD_BOT_TOKEN: Optional[str] = None
    KTM_GUILD_ID: str = "1485636149379858567"
    # 統治者 (ユーザー) 設定
    KING_RIOT_ID: str = "Kazurin#4036"
    RIOT_API_KEY: Optional[str] = None

    # Supabase Cloud Sync Settings
    SUPABASE_URL: Optional[str] = None
    SUPABASE_KEY: Optional[str] = None

    # 05_PILOT AIコーチ 共通ブリッジAPI設定
    PILOT_BASE_URL: str = "https://ktm-pilot.vercel.app"
    PILOT_SECRET_TOKEN: Optional[str] = None
    
    # PULSE: Lolalytics 監視設定
    WATCH_CHAMPIONS: list[str] = ["JarvanIV", "MonkeyKing", "Zyra", "Lillia", "Nocturne"]
    LOLALYTICS_ENABLED: bool = True

    # モデル設定
    DEFAULT_MODEL: str = "ollama/gemma3:12b"
    # OLE（動画解析）専用モデル
    OLE_MODEL: str = "ollama/gemma3:12b"
    
    # Ollama（ローカルLLM）設定: 記事生成・リライト等のローカル処理用
    OLLAMA_BASE_URL: str = "http://localhost:11434"
    OLLAMA_MODEL: str = "gemma3:12b"  # gemma3, qwen3, llama3 等
    OLLAMA_ENABLED: bool = True  # Falseの場合はすべてGeminiにフォールバック
    
    # クォータ（1日あたりのAPI実行回数）制限。
    # oracleは元々「実質無制限」の2000だったが、Google側の実クォータ(APIキー×モデル単位、
    # feature_nameとは無関係に共有される)より遥かに緩く、辞典一括更新(168体×最大2リクエスト
    # 程度=最大300強)を1回フルで回しきれる余裕を残しつつ他の自動ジョブとの共食いを防ぐ
    # 現実的な値へ引き下げた(2026-08-10)。
    DAILY_QUOTA_LIMITS: dict = {
        "kingdom_cycle": 50,   # 記事作成、リライト、SNSフック等の合計 (制限)
        "draft_analyzer": 20,  # ライブドラフトの分析 (制限)
        "news_scout": 20,      # 海外ニュースの翻訳・要約 (制限)
        "oracle": 300,         # 隠れメタの調査/チャンピオン辞典 (一括更新1回分の余裕を残した現実的な上限)
        # google_searchグラウンディング無しの再試行専用の枠(2026-09-30追加)。
        # グラウンディング有りの呼び出しはGoogle側で「検索リクエスト/日」という
        # モデル本体とは別の(はるかに小さい)上限を持つため、そこで出た429を
        # "oracle" と同じカウンタに積むと、サーキットブレーカーが同じ実行内の
        # 「検索ツール無しリトライ」を即座にブロックしてしまい、コード上は用意されて
        # いるフォールバックが一度も実行されないまま丸1日進まなくなっていた。
        # (実測: oracleは300枠中4件しか消費していないのにerror_429:oracleが46件)
        "oracle_nosearch": 300,
        "video_forge": 200,    # 動画台本の作成 (制限)
        "bounty_hunter": 10,   # 競合noteのハンティング (制限)
        "magazine_forge": 10,  # マガジン生成 (制限)
        "bible_forge": 50,     # バイブルの生成 (制限)
        "x_analyzer": 20,      # Xのトレンド解析 (制限)
    }

    # サーキットブレーカー: quota_manager.consume_quota()は呼び出し成功時にしか
    # インクリメントされないため、429が連発している間は上限チェック(current_usage<limit)を
    # 延々とすり抜け続けてしまう。5分おきのedge-cloud-worker.yml等の自動巡回が丸1日
    # 失敗し続け429を240件積み上げた実例(2026-08-07)があったため、当日のerror_429回数が
    # この値を超えたら成功回数に関わらず全機能を一律でスキップする。
    DAILY_ERROR_CIRCUIT_BREAKER: int = 10

    # 上のサーキットブレーカーは「日付が変わるまで」しか解除されない設計だったため、
    # 分単位のレート制限(RPM)バーストで短時間に10件エラーが積み上がっただけでも、
    # 実際の日次予算(DAILY_QUOTA_LIMITS)にまだ大きく余裕があるのに丸1日ブロックされて
    # いた(2026-08-14発覚。oracleが300件中4件しか消費していないのに429を10件出しただけで
    # 打ち止めになった実例)。最後のエラーからこの時間(分)静かであれば、日次カウントに
    # 関わらずブロックを解除し再試行を許可する。本当にクォータが尽きている場合は
    # 再試行してもまた失敗しクールダウンが再度かかるだけなので実害は小さい。
    DAILY_ERROR_COOLDOWN_MINUTES: int = 15

    model_config = SettingsConfigDict(
        env_file=str(ROOT_DIR / ".env"),
        env_file_encoding='utf-8',
        extra='ignore'
    )

# グローバルな実行コンテキストの提供
settings = SovereignSettings()

def get_settings() -> SovereignSettings:
    return settings

if __name__ == "__main__":
    print(f"🏰 Sovereign Context Initialized at: {settings.ROOT_DIR}")
    print(f"🔮 Chroma DB Path: {settings.CHROMA_DB_DIR}")
    if settings.GAS_DEPLOYMENT_URL:
        print("✅ GAS Connectivity Configured.")
    else:
        print("⚠️ GAS_DEPLOYMENT_URL not found in .env")
