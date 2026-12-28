import { supabaseAdmin as supabase } from './supabaseAdmin';
import { DEFAULT_SUNDAY_THEMES, type SundayFestivalTheme } from './sundayFestivalThemeData';

export { DEFAULT_SUNDAY_THEMES, type SundayFestivalTheme };

const SETTINGS_KEY = 'sunday_festival_theme';

export async function getSundayFestivalTheme(): Promise<SundayFestivalTheme> {
  try {
    if (!supabase) return DEFAULT_SUNDAY_THEMES[0];

    const { data, error } = await supabase
      .from('ktm_settings')
      .select('value')
      .eq('key', SETTINGS_KEY)
      .maybeSingle();

    if (error) {
      console.warn('[sundayFestivalTheme] fetch error:', error);
      return DEFAULT_SUNDAY_THEMES[0];
    }

    if (data && data.value && typeof data.value === 'object' && (data.value as any).title) {
      return data.value as SundayFestivalTheme;
    }

    return DEFAULT_SUNDAY_THEMES[0];
  } catch (err) {
    console.error('[sundayFestivalTheme] get failed:', err);
    return DEFAULT_SUNDAY_THEMES[0];
  }
}

export async function saveSundayFestivalTheme(theme: SundayFestivalTheme): Promise<boolean> {
  try {
    if (!supabase) return false;

    const { error } = await supabase
      .from('ktm_settings')
      .upsert({
        key: SETTINGS_KEY,
        value: {
          ...theme,
          updated_at: new Date().toISOString(),
        },
        updated_at: new Date().toISOString(),
      }, { onConflict: 'key' });

    if (error) {
      console.error('[sundayFestivalTheme] save error:', error);
      return false;
    }

    return true;
  } catch (err) {
    console.error('[sundayFestivalTheme] save failed:', err);
    return false;
  }
}
