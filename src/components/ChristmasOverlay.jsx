import React from 'react';

export const CHRISTMAS_SEASON_ACTIVE = true;

const BULBS = [
  { x: 4, y: 12, color: '#ffdea5', delay: '0s', dur: '2.2s' },
  { x: 11, y: 16, color: '#e11d48', delay: '0.4s', dur: '2.6s' },
  { x: 18, y: 13, color: '#10b981', delay: '0.9s', dur: '2.1s' },
  { x: 25, y: 11, color: '#e9c176', delay: '0.2s', dur: '2.7s' },
  { x: 32, y: 16, color: '#ffdea5', delay: '1.1s', dur: '2.3s' },
  { x: 39, y: 15, color: '#e11d48', delay: '0.6s', dur: '2.5s' },
  { x: 46, y: 11, color: '#10b981', delay: '1.3s', dur: '2.2s' },
  { x: 54, y: 12, color: '#e9c176', delay: '0.3s', dur: '2.8s' },
  { x: 61, y: 16, color: '#ffdea5', delay: '0.8s', dur: '2.4s' },
  { x: 68, y: 14, color: '#e11d48', delay: '1.4s', dur: '2.1s' },
  { x: 75, y: 11, color: '#10b981', delay: '0.5s', dur: '2.6s' },
  { x: 82, y: 15, color: '#e9c176', delay: '1.0s', dur: '2.3s' },
  { x: 89, y: 16, color: '#ffdea5', delay: '0.7s', dur: '2.5s' },
  { x: 96, y: 12, color: '#e11d48', delay: '1.2s', dur: '2.2s' },
];

const FLAKES = Array.from({ length: 24 }, (_, idx) => {
  const kind = idx % 5 === 0 ? '❄' : idx % 3 === 0 ? '✦' : '•';
  return {
    id: idx,
    kind,
    left: ((idx * 37 + 5) % 95) + 2,
    sizePx: kind === '•' ? 6 + (idx % 4) * 2 : 10 + (idx % 3) * 2,
    opacity: kind === '•' ? 0.34 + (idx % 3) * 0.12 : 0.42 + (idx % 3) * 0.14,
    durSec: 10 + (idx % 7) * 1.6,
    delaySec: -((idx * 1.9) % 14),
    swayPx: (idx % 2 === 0 ? 1 : -1) * (14 + (idx % 5) * 6),
    rotDeg: (idx % 2 === 0 ? 1 : -1) * (90 + (idx % 4) * 45),
    isGold: kind === '✦' || idx % 4 === 1,
  };
});

/**
 * Capa navideña sutil de Diciembre para toda la página de Lemalua.
 * No intercepta clics ni genera desbordamiento horizontal en móviles.
 */
export default function ChristmasOverlay({ active = CHRISTMAS_SEASON_ACTIVE }) {
  if (!active) return null;

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none z-40 overflow-hidden select-none"
    >
      {/* Guirnalda superior de luces cálidas y festivas */}
      <svg
        viewBox="0 0 100 22"
        preserveAspectRatio="none"
        className="w-full h-6 sm:h-7 opacity-85"
      >
        <path
          d="M 0,4 Q 12,18 25,8 T 50,10 T 75,9 T 100,6"
          fill="none"
          stroke="rgba(233, 193, 118, 0.32)"
          strokeWidth="0.35"
        />
        {BULBS.map((b) => (
          <g
            key={b.x}
            className="christmas-bulb"
            style={{ animationDelay: b.delay, '--bulb-dur': b.dur }}
          >
            <circle cx={b.x} cy={b.y} r="1.5" fill={b.color} opacity="0.22" />
            <circle cx={b.x} cy={b.y} r="0.72" fill={b.color} />
          </g>
        ))}
      </svg>

      {/* Copos de nieve y destellos dorados suaves */}
      {FLAKES.map((f) => (
        <span
          key={f.id}
          className="christmas-snowflake"
          style={{
            left: `${f.left}%`,
            fontSize: `${f.sizePx}px`,
            color: f.isGold ? '#ffdea5' : '#e3e2e2',
            textShadow: f.isGold
              ? '0 0 8px rgba(233, 193, 118, 0.55)'
              : '0 0 6px rgba(255, 255, 255, 0.35)',
            '--snow-opacity': f.opacity,
            '--snow-dur': `${f.durSec}s`,
            '--snow-sway': `${f.swayPx}px`,
            '--snow-rot': `${f.rotDeg}deg`,
            animationDelay: `${f.delaySec}s`,
          }}
        >
          {f.kind}
        </span>
      ))}
    </div>
  );
}
