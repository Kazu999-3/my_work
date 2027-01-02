import test from 'node:test';
import assert from 'node:assert/strict';
import { getLaneTempoMetrics, getStageTactics } from '../tempoMetrics';

test('getLaneTempoMetrics - 主要5ロールと空IDでも指標オブジェクトを安全に返す', () => {
  const roles = ['JG', 'TOP', 'MID', 'BOT', 'SUP'];
  for (const role of roles) {
    const res = getLaneTempoMetrics({
      id: role === 'JG' ? 'Zyra' : 'Ahri',
      jpName: role === 'JG' ? 'ザイラ' : 'アーリ',
      archetype: role === 'JG' ? 'ap_mage' : 'ad_fighter',
      role,
      spikeValues: { early: 7, mid: 8, late: 7 },
    });
    assert.ok(res.title.length > 0, `${role}: titleあり`);
    assert.ok(res.metric1.label && res.metric1.value, `${role}: metric1あり`);
    assert.ok(res.metric2.label && res.metric2.value, `${role}: metric2あり`);
  }

  const emptyId = getLaneTempoMetrics({
    id: '',
    archetype: 'ad_fighter',
    role: '',
    spikeValues: { early: 5, mid: 5, late: 5 },
  });
  assert.ok(emptyId.title.length > 0);
});

test('getStageTactics - 序盤・中盤・終盤を返しバイブル本文が反映される', () => {
  const res = getStageTactics({
    id: 'JarvanIV',
    jpName: 'ジャーヴァンIV',
    role: 'JG',
    archetype: 'ad_fighter',
    bibleStages: {
      early: 'Lv3でスカトルを巡って主導権を取る。',
      mid: 'サイドレーンの押し込みに合わせてEQで仕掛ける。',
      late: 'Rで敵キャリーを隔離して集団戦を制す。',
    },
  });
  assert.ok(res.early.includes('Lv3'));
  assert.ok(res.mid.includes('EQ'));
  assert.ok(res.late.includes('隔離'));

  const fallback = getStageTactics({
    id: 'TestChamp',
    role: 'MID',
    archetype: 'ap_mage',
  });
  assert.ok(fallback.early.length > 10);
  assert.ok(fallback.mid.length > 10);
  assert.ok(fallback.late.length > 10);
});
