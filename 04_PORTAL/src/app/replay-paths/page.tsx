import { notFound } from 'next/navigation';

// 2026-12-24 廃止・撤去済み（リプレイ道筋マップ試作機能）。
// シェル解禁後にディレクトリごと物理削除（rm -rf 04_PORTAL/src/app/replay-paths）。
export default function ReplayPathsRemovedPage() {
  notFound();
}
