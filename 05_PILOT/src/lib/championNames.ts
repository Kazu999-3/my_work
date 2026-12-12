import { formatChampId } from './ddragonClient';

export function normalizeChampionName(name: string | null | undefined): string {
  if (!name) return '';
  return formatChampId(name);
}

export function getChampionSearchVariations(name: string): string[] {
  const normalized = normalizeChampionName(name);
  const variations = normalized ? [normalized] : [];

  if (normalized === 'Khazix') variations.push("Kha'Zix", 'Kha Zix');
  if (normalized === 'LeeSin') variations.push('Lee Sin');
  if (normalized === 'XinZhao') variations.push('Xin Zhao');
  if (normalized === 'JarvanIV') variations.push('Jarvan IV', 'Jarvan');
  if (normalized === 'DrMundo') variations.push('Dr. Mundo', 'Dr Mundo', 'Mundo');
  if (normalized === 'MonkeyKing') variations.push('Wukong', 'Monkey King');
  if (normalized === 'TahmKench') variations.push('Tahm Kench');
  if (normalized === 'TwistedFate') variations.push('Twisted Fate', 'TF');
  if (normalized === 'Nunu') variations.push('Nunu & Willump', 'Nunu and Willump');

  return variations;
}
