'use client';

import { useI18n } from '@/i18n/context';
import type { ReplayReportPayload } from '@/lib/replay-engine/types';
import { fmtNum, RelicList } from '../components/ReplayPrimitives';

export function PlayersTab({ report }: { report: ReplayReportPayload }) {
  const { ts } = useI18n();
  const players = report.players ?? [];

  return (
    <div className="replay-view">
      <div className="players-page-intro">
        {ts('结算快照中的完整属性与行动统计，记录本局关键数据指标。')}
      </div>
      <div className="players-cards-stack">
        {players.map((p) => (
          <article key={String(p.id)} className="player-card">
            <div className="player-head">
              <div className="player-avatar-box">
                {p.avatar ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.avatar} alt="" />
                ) : null}
              </div>
              <div className="player-titles">
                <h4>
                  {p.nickname}{' '}
                  <span className="replay-badge update">{p.finalStatus || '—'}</span>
                </h4>
                <small>
                  {p.heroName} · ID: {p.id}
                </small>
              </div>
            </div>
            <div className="player-stats-box">
              <div className="player-stat-item">
                <small>{ts('生命')}</small>
                <div>{p.hpText || '—'}</div>
              </div>
              <div className="player-stat-item">
                <small>{ts('星币')}</small>
                <div style={{ color: 'var(--gp-gold)' }}>{fmtNum(p.gold)}</div>
              </div>
              <div className="player-stat-item">
                <small>{ts('转出 / 收到星币')}</small>
                <div style={{ color: 'var(--gp-gold)' }}>
                  {fmtNum(p.transferGold ?? 0)} / {fmtNum(p.receivedTransferGold ?? 0)}
                </div>
              </div>
              <div className="player-stat-item">
                <small>{ts('攻击 / 防御')}</small>
                <div>
                  {p.attack ?? 0} / {p.defense ?? 0}
                </div>
              </div>
              <div className="player-stat-item">
                <small>{ts('输出 / 有效伤害')}</small>
                <div style={{ color: '#f87171' }}>
                  {fmtNum(p.damage)} / {fmtNum(p.effectiveDamage ?? 0)}
                </div>
              </div>
              <div className="player-stat-item">
                <small>{ts('承受伤害')}</small>
                <div>{fmtNum(p.injured)}</div>
              </div>
              <div className="player-stat-item">
                <small>{ts('击杀 / 倒地')}</small>
                <div>
                  {fmtNum(p.kills ?? 0)} / {fmtNum(p.deaths ?? 0)}
                </div>
              </div>
              <div className="player-stat-item">
                <small>{ts('治疗量')}</small>
                <div style={{ color: '#34d399' }}>{fmtNum(p.healing ?? 0)}</div>
              </div>
              <div className="player-stat-item">
                <small>{ts('移动点数')}</small>
                <div>{fmtNum(p.movePoints)}</div>
              </div>
              <div className="player-stat-item">
                <small>{ts('卡牌使用')}</small>
                <div>{fmtNum(p.usedCards)}</div>
              </div>
              <div className="player-stat-item">
                <small>{ts('技能使用')}</small>
                <div>{fmtNum(p.usedSkills)}</div>
              </div>
            </div>
            <div className="player-relics-row">
              <b>
                {ts('已持有')} {p.selectedRelicCount ?? 0} {ts('个筹码：')}
              </b>
              <RelicList relics={p.selectedRelics} fallback={ts('无')} iconOnly />
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
