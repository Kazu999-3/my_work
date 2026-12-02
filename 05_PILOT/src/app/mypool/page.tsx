import type { Metadata } from 'next';
import MyPoolCountersClient from './_mypool/MyPoolCountersClient';

export const metadata: Metadata = {
  title: 'マイプール対策（JG 6体・苦手対面トップ3） | KTM PILOT',
  description: 'メインJG 6体（ザイラ・ウーコン・ジャーヴァンIV・リリア・シヴァーナ・ヴァイ）の苦手対面トップ3と対策要点・個人戦績を1画面で確認。',
};

export default function MyPoolPage() {
  return <MyPoolCountersClient />;
}
