#!/usr/bin/env node
/**
 * packages/shared/src/lib/（SSoT）を 04_PORTAL/src/lib/ と 05_PILOT/src/lib/ へ
 * 決定論的に同期・ドリフト検証するスクリプト。
 *
 * 使い方:
 *   node scripts/sync_shared_lib.mjs          # 同期（書き出し）
 *   node scripts/sync_shared_lib.mjs --check  # ドリフト検知（CI用・ズレがあれば exit 1）
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const SOURCE_ROOT = path.join(REPO_ROOT, 'packages', 'shared', 'src', 'lib');
const TARGET_ROOTS = [
  { name: '04_PORTAL', dir: path.join(REPO_ROOT, '04_PORTAL', 'src', 'lib') },
  { name: '05_PILOT', dir: path.join(REPO_ROOT, '05_PILOT', 'src', 'lib') },
];

const isCheckMode = process.argv.includes('--check');

/** 改行コードを LF に正規化する（Windows / Linux CI 間の差分防止） */
function normalizeLf(text) {
  return text.replace(/\r\n/g, '\n');
}

/** 指定ディレクトリ配下の .ts / .tsx ファイルを相対パス（POSIX形式）で再帰列挙する */
function collectSourceFiles(dir, baseDir = dir) {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const results = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(fullPath, baseDir));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      const rel = path.relative(baseDir, fullPath).split(path.sep).join('/');
      results.push(rel);
    }
  }
  return results.sort();
}

/**
 * 自動生成ヘッダを付与した同期先コンテンツを生成する。
 * Next.js の "use client" / "use server" ディレクティブが先頭行にある場合は、
 * 仕様準拠のためディレクティブを1行目に維持し、その直後にヘッダを挿入する。
 */
function buildGeneratedContent(relPosixPath, rawSource) {
  const normalized = normalizeLf(rawSource);
  const header = [
    '// ============================================================================',
    `// AUTO-GENERATED FROM packages/shared/src/lib/${relPosixPath}`,
    '// このファイルを直接編集しないでください。',
    `// 修正は packages/shared/src/lib/${relPosixPath} を編集後、npm run sync:shared を実行してください。`,
    '// ============================================================================',
  ].join('\n');

  const directiveMatch = normalized.match(/^(['"]use (?:client|server)['"];?\n)/);
  if (directiveMatch) {
    const directive = directiveMatch[1];
    const rest = normalized.slice(directive.length).replace(/^\n+/, '');
    return `${directive}\n${header}\n\n${rest}`;
  }

  return `${header}\n\n${normalized}`;
}

function main() {
  if (!fs.existsSync(SOURCE_ROOT)) {
    console.error(`❌ 正本ディレクトリが見つかりません: ${SOURCE_ROOT}`);
    process.exit(1);
  }

  const files = collectSourceFiles(SOURCE_ROOT);
  if (files.length === 0) {
    console.error(`❌ 同期対象ファイルが0件です: ${SOURCE_ROOT}`);
    process.exit(1);
  }

  const drifts = [];
  let updatedCount = 0;

  for (const relPosix of files) {
    const srcPath = path.join(SOURCE_ROOT, ...relPosix.split('/'));
    const srcRaw = fs.readFileSync(srcPath, 'utf8');
    const expected = buildGeneratedContent(relPosix, srcRaw);

    for (const target of TARGET_ROOTS) {
      const destPath = path.join(target.dir, ...relPosix.split('/'));
      const exists = fs.existsSync(destPath);
      const current = exists ? normalizeLf(fs.readFileSync(destPath, 'utf8')) : null;

      if (current === expected) continue;

      if (isCheckMode) {
        drifts.push({
          app: target.name,
          rel: relPosix,
          reason: exists ? '内容不一致（ドリフト検知）' : 'ファイル欠落',
        });
      } else {
        fs.mkdirSync(path.dirname(destPath), { recursive: true });
        fs.writeFileSync(destPath, expected, 'utf8');
        updatedCount += 1;
        console.log(`🔄 同期完了: ${target.name}/src/lib/${relPosix}`);
      }
    }
  }

  if (isCheckMode) {
    if (drifts.length > 0) {
      console.error('❌ packages/shared と各アプリ間でドリフトを検知しました:');
      for (const d of drifts) {
        console.error(`   - [${d.app}] src/lib/${d.rel}: ${d.reason}`);
      }
      console.error('\n👉 リポジトリルートで `npm run sync:shared` を実行して同期してください。');
      process.exit(1);
    }
    console.log(
      `✅ 共通ライブラリ同期チェックOK（正本 ${files.length} ファイル × ${TARGET_ROOTS.length} アプリ＝計 ${files.length * TARGET_ROOTS.length} ファイル一致）`,
    );
    return;
  }

  console.log(
    `✅ 同期処理完了（正本 ${files.length} ファイル / 更新 ${updatedCount} ファイル）`,
  );
}

main();
