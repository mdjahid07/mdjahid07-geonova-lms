export function Terrain({ warm = false }: { warm?: boolean }) {
  const colors = warm
    ? ['#492f34', '#864536', '#bc663e', '#e28e5f', '#ffd89b']
    : ['#082f3c', '#095059', '#087370', '#39a58b', '#93d9ad'];
  return (
    <svg
      aria-hidden="true"
      className="h-full w-full"
      viewBox="0 0 540 360"
      preserveAspectRatio="xMidYMid slice"
    >
      <rect width="540" height="360" fill={colors[0]} />
      {Array.from({ length: 44 }, (_, j) => {
        const r = 410 - j * 9;
        const d =
          Array.from({ length: 97 }, (_, i) => {
            const a = (i * Math.PI) / 48;
            const t =
              r *
              (1 +
                0.14 * Math.cos(3 * a + r / 180) +
                0.1 * Math.sin(5 * a + r / 120) +
                0.035 * Math.cos(9 * a));
            return (
              (i ? 'L' : 'M') +
              (314 + Math.cos(a) * t * 1.17).toFixed(1) +
              ' ' +
              (159 + Math.sin(a) * t * 0.83).toFixed(1)
            );
          }).join(' ') + 'Z';
        return (
          <path
            key={j}
            d={d}
            fill={colors[Math.floor(j / 9)]}
            stroke="#daf4da"
            strokeWidth={j % 5 ? 0.7 : 1.3}
            strokeOpacity={j % 5 ? 0.38 : 0.85}
          />
        );
      })}
      <path
        d="M0 312 Q140 335 175 251 T311 156 T505 39"
        fill="none"
        stroke="white"
        strokeWidth="2.5"
        strokeDasharray="6 6"
      />
      {[
        [175, 251],
        [311, 156],
        [505, 39],
      ].map(([x, y]) => (
        <circle
          key={x}
          cx={x}
          cy={y}
          r="7"
          fill="#f47243"
          stroke="white"
          strokeWidth="3"
        />
      ))}
    </svg>
  );
}
