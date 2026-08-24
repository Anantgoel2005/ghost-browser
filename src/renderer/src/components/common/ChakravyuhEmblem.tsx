
interface ChakravyuhEmblemProps {
  size?: number
  className?: string
  animated?: boolean
}

/**
 * Chakravyuh Emblem — Sacred Multi-Layered Labyrinth Wheel
 * Combines ancient geometric Mandala/Chakra with futuristic Cyberpunk Royal Blue & Solar Gold aesthetics.
 */
export default function ChakravyuhEmblem({
  size = 28,
  className = '',
  animated = false
}: ChakravyuhEmblemProps) {
  const s = size

  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`select-none ${className}`}
      style={{
        overflow: 'visible',
        filter: 'drop-shadow(0 0 10px rgba(245, 185, 66, 0.35))'
      }}
    >
      <defs>
        {/* Solar Gold Gradients */}
        <linearGradient id="goldGradPrimary" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fff2a8" />
          <stop offset="35%" stopColor="#f5b942" />
          <stop offset="70%" stopColor="#e59819" />
          <stop offset="100%" stopColor="#b4710a" />
        </linearGradient>

        <linearGradient id="goldGlow" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#ffd369" />
          <stop offset="50%" stopColor="#f5b942" />
          <stop offset="100%" stopColor="#ffd369" />
        </linearGradient>

        {/* Electric Sapphire Blue Gradients */}
        <linearGradient id="sapphireGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#7dd3fc" />
          <stop offset="40%" stopColor="#38bdf8" />
          <stop offset="80%" stopColor="#2563eb" />
          <stop offset="100%" stopColor="#1d4ed8" />
        </linearGradient>

        <linearGradient id="cyanRingGrad" x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="50%" stopColor="#60a5fa" />
          <stop offset="100%" stopColor="#818cf8" />
        </linearGradient>

        {/* Radial Core Glow */}
        <radialGradient id="coreGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fff8db" stopOpacity="1" />
          <stop offset="40%" stopColor="#f5b942" stopOpacity="0.8" />
          <stop offset="80%" stopColor="#2563eb" stopOpacity="0.3" />
          <stop offset="100%" stopColor="#1e3a8a" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* ── Layer 1: Ambient Core Glow ── */}
      <circle cx="50" cy="50" r="44" fill="url(#coreGlow)" opacity="0.35" />

      {/* ── Layer 2: Outer Defensive Chakra Gear (12 Spikes/Gate Teeth) ── */}
      <g
        style={{
          transformOrigin: '50px 50px',
          animation: animated ? 'chakra-spin-clockwise 30s linear infinite' : 'none'
        }}
      >
        {/* 12 Outer Teeth / Ray Gates */}
        {[...Array(12)].map((_, i) => {
          const angle = (i * 360) / 12
          return (
            <g key={i} transform={`rotate(${angle} 50 50)`}>
              {/* Outer fortress gate tooth */}
              <path
                d="M47 3.5 L50 1 L53 3.5 L52 7 L48 7 Z"
                fill="url(#goldGradPrimary)"
                stroke="#ffd369"
                strokeWidth="0.5"
              />
              {/* Outer node beacon */}
              <circle cx="50" cy="9.5" r="1.2" fill="#7dd3fc" />
            </g>
          )
        })}

        {/* Outer Ring Circle */}
        <circle
          cx="50"
          cy="50"
          r="43"
          stroke="url(#goldGradPrimary)"
          strokeWidth="1.8"
          strokeDasharray="18 4"
        />
        <circle
          cx="50"
          cy="50"
          r="39.5"
          stroke="url(#sapphireGrad)"
          strokeWidth="0.8"
          opacity="0.75"
        />
      </g>

      {/* ── Layer 3: Middle Labyrinth Orbit (8 Sacred Petals & Sapphire Circuit Nodes) ── */}
      <g
        style={{
          transformOrigin: '50px 50px',
          animation: animated ? 'chakra-spin-counter 20s linear infinite' : 'none'
        }}
      >
        {/* 8 Interlocking Diamond Shield Petals */}
        {[...Array(8)].map((_, i) => {
          const angle = (i * 360) / 8 + 22.5
          return (
            <g key={i} transform={`rotate(${angle} 50 50)`}>
              <path
                d="M50 15 L55 24 L50 31 L45 24 Z"
                fill="url(#sapphireGrad)"
                fillOpacity="0.25"
                stroke="url(#goldGlow)"
                strokeWidth="1"
              />
              <circle cx="50" cy="24" r="1.4" fill="url(#goldGradPrimary)" />
              <line x1="50" y1="15" x2="50" y2="22" stroke="#38bdf8" strokeWidth="0.8" />
            </g>
          )
        })}

        {/* Intermediate Protective Ring */}
        <circle
          cx="50"
          cy="50"
          r="32"
          stroke="url(#cyanRingGrad)"
          strokeWidth="1.2"
          strokeDasharray="6 3 2 3"
        />
        <circle
          cx="50"
          cy="50"
          r="26"
          stroke="url(#goldGradPrimary)"
          strokeWidth="1"
          strokeDasharray="3 3"
          opacity="0.85"
        />
      </g>

      {/* ── Layer 4: Inner Defensive Maze Rings (7 Concentric Layers of Chakravyuh) ── */}
      <g>
        <circle cx="50" cy="50" r="21" stroke="url(#sapphireGrad)" strokeWidth="1" opacity="0.9" />
        <circle
          cx="50"
          cy="50"
          r="16.5"
          stroke="url(#goldGradPrimary)"
          strokeWidth="1.2"
          strokeDasharray="4 2"
        />
        <circle cx="50" cy="50" r="12" stroke="#38bdf8" strokeWidth="0.8" opacity="0.7" />

        {/* 4 Cardinal Sacred Gate Bars */}
        {[0, 90, 180, 270].map((deg) => (
          <line
            key={deg}
            x1="50"
            y1="29"
            x2="50"
            y2="37"
            transform={`rotate(${deg} 50 50)`}
            stroke="url(#goldGradPrimary)"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
        ))}
      </g>

      {/* ── Layer 5: Central Solar Bindu / Core Power Jewel ── */}
      <g>
        {/* 8-pointed star in core */}
        <path
          d="M50 42 L52 48 L58 50 L52 52 L50 58 L48 52 L42 50 L48 48 Z"
          fill="url(#goldGradPrimary)"
        />
        {/* Center glowing golden bindu */}
        <circle cx="50" cy="50" r="4.5" fill="url(#goldGradPrimary)" />
        <circle cx="50" cy="50" r="2" fill="#ffffff" />
      </g>
    </svg>
  )
}
