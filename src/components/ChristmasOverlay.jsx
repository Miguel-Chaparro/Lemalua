import React from 'react';

export const CHRISTMAS_SEASON_ACTIVE = true;

const BULBS = [
  { color: '#ffdea5', glow: 'rgba(255, 222, 165, 0.85)', delay: '0s', dur: '2.1s', drop: 'mt-1' },
  { color: '#ef4444', glow: 'rgba(239, 68, 68, 0.8)', delay: '0.35s', dur: '2.5s', drop: 'mt-2' },
  { color: '#10b981', glow: 'rgba(16, 185, 129, 0.8)', delay: '0.8s', dur: '2.2s', drop: 'mt-1.5' },
  { color: '#e9c176', glow: 'rgba(233, 193, 118, 0.85)', delay: '0.15s', dur: '2.7s', drop: 'mt-0.5' },
  { color: '#ffdea5', glow: 'rgba(255, 222, 165, 0.85)', delay: '1.1s', dur: '2.3s', drop: 'mt-2' },
  { color: '#ef4444', glow: 'rgba(239, 68, 68, 0.8)', delay: '0.55s', dur: '2.4s', drop: 'mt-1.5' },
  { color: '#10b981', glow: 'rgba(16, 185, 129, 0.8)', delay: '1.35s', dur: '2.1s', drop: 'mt-0.5' },
  { color: '#e9c176', glow: 'rgba(233, 193, 118, 0.85)', delay: '0.25s', dur: '2.8s', drop: 'mt-1' },
  { color: '#ffdea5', glow: 'rgba(255, 222, 165, 0.85)', delay: '0.9s', dur: '2.3s', drop: 'mt-2' },
  { color: '#ef4444', glow: 'rgba(239, 68, 68, 0.8)', delay: '1.45s', dur: '2.1s', drop: 'mt-1.5' },
  { color: '#10b981', glow: 'rgba(16, 185, 129, 0.8)', delay: '0.45s', dur: '2.6s', drop: 'mt-0.5' },
  { color: '#e9c176', glow: 'rgba(233, 193, 118, 0.85)', delay: '1.0s', dur: '2.2s', drop: 'mt-1.5' },
  { color: '#ffdea5', glow: 'rgba(255, 222, 165, 0.85)', delay: '0.7s', dur: '2.5s', drop: 'mt-2' },
  { color: '#ef4444', glow: 'rgba(239, 68, 68, 0.8)', delay: '1.2s', dur: '2.2s', drop: 'mt-1' },
];

const FLAKES = Array.from({ length: 34 }, (_, idx) => {
  const kind = idx % 4 === 0 ? '❄' : idx % 4 === 1 ? '❅' : idx % 4 === 2 ? '✦' : '•';
  return {
    id: idx,
    kind,
    left: ((idx * 29 + 3) % 94) + 3,
    sizePx: kind === '•' ? 8 + (idx % 4) * 2 : 12 + (idx % 4) * 3,
    opacity: kind === '•' ? 0.55 + (idx % 3) * 0.12 : 0.62 + (idx % 3) * 0.12,
    durSec: 8 + (idx % 7) * 1.3,
    delaySec: -((idx * 1.4) % 13),
    swayPx: (idx % 2 === 0 ? 1 : -1) * (18 + (idx % 5) * 7),
    rotDeg: (idx % 2 === 0 ? 1 : -1) * (100 + (idx % 4) * 45),
    isGold: kind === '✦' || idx % 5 === 1,
  };
});

/**
 * Capa navideña visible de Diciembre para toda la página de Lemalua.
 * z-[60] garantiza visibilidad por encima del Navbar (z-50) sin interceptar clics.
 */
export default function ChristmasOverlay({ active = CHRISTMAS_SEASON_ACTIVE }) {
  if (!active) return null;

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none z-[60] overflow-hidden select-none"
    >
      {/* Guirnalda superior de bombillos navideños */}
      <div
        className="relative w-full border-t border-[#e9c176]/35 flex justify-around items-start px-1 sm:px-3"
        style={{ marginTop: 'env(safe-area-inset-top, 0px)' }}
      >
        {BULBS.map((b, idx) => (
          <div key={idx} className={`flex flex-col items-center ${b.drop}`}>
            <span className="w-[1px] h-2 bg-[#e9c176]/45" />
            <span
              className="christmas-bulb w-2 h-3 sm:w-2.5 sm:h-3.5 rounded-full"
              style={{
                backgroundColor: b.color,
                boxShadow: `0 0 10px 2px ${b.glow}`,
                animationDelay: b.delay,
                '--bulb-dur': b.dur,
              }}
            />
          </div>
        ))}
      </div>

      {/* Copos de nieve y destellos dorados */}
      {FLAKES.map((f) => (
        <span
          key={f.id}
          className="christmas-snowflake"
          style={{
            left: `${f.left}%`,
            fontSize: `${f.sizePx}px`,
            lineHeight: 1,
            color: f.isGold ? '#ffdea5' : '#f4f4f5',
            textShadow: f.isGold
              ? '0 0 10px rgba(233, 193, 118, 0.8)'
              : '0 0 8px rgba(255, 255, 255, 0.65)',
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
