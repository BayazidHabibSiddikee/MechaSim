import React from 'react';

export interface RoboSimLogoIconProps {
  className?: string;
  size?: number;
}

export const RoboSimLogoIcon: React.FC<RoboSimLogoIconProps> = ({
  className = 'w-7 h-7',
  size = 28,
}) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 512 512"
    width={size}
    height={size}
    role="img"
    aria-label="RoboSim Application Icon"
    data-testid="robosim-app-icon"
    className={className}
  >
    <defs>
      <linearGradient id="rsHeaderBg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#0f172a" />
        <stop offset="52%" stopColor="#0c4a6e" />
        <stop offset="100%" stopColor="#0284c7" />
      </linearGradient>
      <linearGradient id="rsHeaderGear" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#e0f2fe" />
        <stop offset="100%" stopColor="#7dd3fc" />
      </linearGradient>
      <linearGradient id="rsHeaderGold" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#fde047" />
        <stop offset="100%" stopColor="#f59e0b" />
      </linearGradient>
    </defs>

    {/* Rounded Squircle Chassis */}
    <rect
      x="16"
      y="16"
      width="480"
      height="480"
      rx="108"
      fill="url(#rsHeaderBg)"
      stroke="#38bdf8"
      strokeWidth="14"
    />

    {/* Precision Mechatronic Gear Ring */}
    <g transform="translate(256,256)">
      <g fill="url(#rsHeaderGear)">
        <rect x="-22" y="-194" width="44" height="36" rx="8" />
        <rect x="-22" y="158" width="44" height="36" rx="8" />
        <rect x="-194" y="-22" width="36" height="44" rx="8" />
        <rect x="158" y="-22" width="36" height="44" rx="8" />
        <rect x="-22" y="-194" width="44" height="36" rx="8" transform="rotate(45)" />
        <rect x="-22" y="158" width="44" height="36" rx="8" transform="rotate(45)" />
        <rect x="-22" y="-194" width="44" height="36" rx="8" transform="rotate(135)" />
        <rect x="-22" y="158" width="44" height="36" rx="8" transform="rotate(135)" />
      </g>
      <circle r="164" fill="none" stroke="url(#rsHeaderGear)" strokeWidth="24" />
      <circle r="140" fill="#082f49" />
    </g>

    {/* Gold MCU Circuit Nodes */}
    <g
      fill="none"
      stroke="url(#rsHeaderGold)"
      strokeWidth="10"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polyline points="82,190 128,190 152,214 176,214" />
      <polyline points="82,322 128,322 152,298 176,298" />
      <polyline points="430,190 384,190 360,214 336,214" />
      <polyline points="430,322 384,322 360,298 336,298" />
    </g>
    <g fill="url(#rsHeaderGold)">
      <circle cx="80" cy="190" r="14" />
      <circle cx="80" cy="322" r="14" />
      <circle cx="432" cy="190" r="14" />
      <circle cx="432" cy="322" r="14" />
    </g>

    {/* Central Hydraulic/Pneumatic Actuator Cylinder */}
    <rect x="242" y="96" width="28" height="78" rx="6" fill="#e2e8f0" />
    <circle cx="256" cy="96" r="22" fill="#0f172a" stroke="#38bdf8" strokeWidth="12" />
    <rect
      x="176"
      y="168"
      width="160"
      height="196"
      rx="22"
      fill="#f0f9ff"
      stroke="#0284c7"
      strokeWidth="10"
    />
    <rect x="192" y="186" width="128" height="62" rx="10" fill="#0284c7" />
    <rect x="192" y="284" width="128" height="62" rx="10" fill="#0f172a" />
    <rect x="184" y="252" width="144" height="28" rx="6" fill="url(#rsHeaderGold)" />
  </svg>
);
