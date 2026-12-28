import { supabaseAdmin as supabase } from './supabaseAdmin';
import { DEFAULT_PARTY_RULES, type PartyChaosRule } from './partyRulesData';

export { DEFAULT_PARTY_RULES, type PartyChaosRule };

const SETTINGS_KEY = 'party_custom_rules';

/**
 * DBからお祭りカスタムルール一覧を取得（未設定ならデフォルトを初期登録して返す）
 */
export async function getPartyRules(): Promise<PartyChaosRule[]> {
  try {
    if (!supabase) return DEFAULT_PARTY_RULES;

    const { data, error } = await supabase
      .from('ktm_settings')
      .select('value')
      .eq('key', SETTINGS_KEY)
      .maybeSingle();

    if (error) {
      console.warn('[partyRules] getPartyRules error:', error);
      return DEFAULT_PARTY_RULES;
    }

    if (data && Array.isArray(data.value) && data.value.length > 0) {
      return data.value as PartyChaosRule[];
    }

    // 初回初期化
    await supabase
      .from('ktm_settings')
      .upsert({
        key: SETTINGS_KEY,
        value: DEFAULT_PARTY_RULES,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'key' });

    return DEFAULT_PARTY_RULES;
  } catch (err) {
    console.error('[partyRules] Fetch failed:', err);
    return DEFAULT_PARTY_RULES;
  }
}

/**
 * DBにお祭りカスタムルール一覧を保存
 */
export async function savePartyRules(rules: PartyChaosRule[]): Promise<boolean> {
  try {
    if (!supabase) return false;

    const { error } = await supabase
      .from('ktm_settings')
      .upsert({
        key: SETTINGS_KEY,
        value: rules,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'key' });

    if (error) {
      console.error('[partyRules] savePartyRules error:', error);
      return false;
    }

    return true;
  } catch (err) {
    console.error('[partyRules] Save failed:', err);
    return false;
  }
}
