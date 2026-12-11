import React from 'react';

export interface MechaSimLogoIconProps {
  className?: string;
  size?: number;
}

export const MechaSimLogoIcon: React.FC<MechaSimLogoIconProps> = ({
  className = 'w-7 h-7',
  size = 28,
}) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 512 512"
    width={size}
    height={size}
    role="img"
    aria-label="MechaSim Application Icon"
    data-testid="mechasim-app-icon"
    className={className}
  >
    <defs>
      <linearGradient id="rsHeaderBg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#070d19" />
        <stop offset="42%" stopColor="#0b2545" />
        <stop offset="78%" stopColor="#0369a1" />
        <stop offset="100%" stopColor="#0284c7" />
      </linearGradient>
      <radialGradient id="rsHeaderGlow" cx="50%" cy="48%" r="48%">
        <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.38" />
        <stop offset="60%" stopColor="#0284c7" stopOpacity="0.12" />
        <stop offset="100%" stopColor="#070d19" stopOpacity="0" />
      </radialGradient>
      <linearGradient id="rsHeaderBorder" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#7dd3fc" />
        <stop offset="50%" stopColor="#0ea5e9" />
        <stop offset="100%" stopColor="#38bdf8" />
      </linearGradient>
      <linearGradient id="rsHeaderGear" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#f0f9ff" />
        <stop offset="50%" stopColor="#bae6fd" />
        <stop offset="100%" stopColor="#38bdf8" />
      </linearGradient>
      <linearGradient id="rsHeaderBody" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#ffffff" />
        <stop offset="60%" stopColor="#e0f2fe" />
        <stop offset="100%" stopColor="#93c5fd" />
      </linearGradient>
      <linearGradient id="rsHeaderGold" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#fef08a" />
        <stop offset="45%" stopColor="#facc15" />
        <stop offset="100%" stopColor="#d97706" />
      </linearGradient>
      <linearGradient id="rsHeaderSignal" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stopColor="#34d399" />
        <stop offset="50%" stopColor="#38bdf8" />
        <stop offset="100%" stopColor="#a855f7" />
      </linearGradient>
    </defs>

    {/* Rounded Squircle Chassis (Windows, Linux & macOS Adaptive Badge) */}
    <rect
      x="16"
      y="16"
      width="480"
      height="480"
      rx="112"
      fill="url(#rsHeaderBg)"
      stroke="url(#rsHeaderBorder)"
      strokeWidth="12"
    />
    <rect
      x="28"
      y="28"
      width="456"
      height="456"
      rx="102"
      fill="url(#rsHeaderGlow)"
      stroke="#38bdf8"
      strokeOpacity="0.24"
      strokeWidth="2"
    />

    {/* 12-Tooth CNC Mechatronic Gear Ring & Encoder Core */}
    <g transform="translate(256,252)">
      <g fill="url(#rsHeaderGear)">
        <rect x="-18" y="-196" width="36" height="34" rx="7" />
        <rect x="-18" y="162" width="36" height="34" rx="7" />
        <rect x="-18" y="-196" width="36" height="34" rx="7" transform="rotate(30)" />
        <rect x="-18" y="162" width="36" height="34" rx="7" transform="rotate(30)" />
        <rect x="-18" y="-196" width="36" height="34" rx="7" transform="rotate(60)" />
        <rect x="-18" y="162" width="36" height="34" rx="7" transform="rotate(60)" />
        <rect x="-18" y="-196" width="36" height="34" rx="7" transform="rotate(90)" />
        <rect x="-18" y="162" width="36" height="34" rx="7" transform="rotate(90)" />
        <rect x="-18" y="-196" width="36" height="34" rx="7" transform="rotate(120)" />
        <rect x="-18" y="162" width="36" height="34" rx="7" transform="rotate(120)" />
        <rect x="-18" y="-196" width="36" height="34" rx="7" transform="rotate(150)" />
        <rect x="-18" y="162" width="36" height="34" rx="7" transform="rotate(150)" />
      </g>
      <circle r="166" fill="none" stroke="url(#rsHeaderGear)" strokeWidth="22" />
      <circle r="144" fill="#06182c" stroke="#38bdf8" strokeWidth="4" />
    </g>

    {/* Electronic PCB Traces, Plated Vias & Current Flow Nodes */}
    <g
      fill="none"
      stroke="url(#rsHeaderGold)"
      strokeWidth="9"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polyline points="68,180 118,180 146,208 178,208" />
      <polyline points="56,252 132,252 178,252" />
      <polyline points="68,324 118,324 146,296 178,296" />
      <polyline points="444,180 394,180 366,208 334,208" />
      <polyline points="456,252 380,252 334,252" />
      <polyline points="444,324 394,324 366,296 334,296" />
    </g>
    <g fill="#070d19" stroke="url(#rsHeaderGold)" strokeWidth="6">
      <circle cx="66" cy="180" r="11" />
      <circle cx="54" cy="252" r="11" />
      <circle cx="66" cy="324" r="11" />
      <circle cx="446" cy="180" r="11" />
      <circle cx="458" cy="252" r="11" />
      <circle cx="446" cy="324" r="11" />
    </g>

    {/* Central Mechatronic Servo Cylinder & Live Oscilloscope Core */}
    <rect x="241" y="88" width="30" height="78" rx="7" fill="#f1f5f9" stroke="#0284c7" strokeWidth="4" />
    <circle cx="256" cy="86" r="22" fill="#070d19" stroke="url(#rsHeaderGear)" strokeWidth="10" />
    <rect
      x="176"
      y="160"
      width="160"
      height="196"
      rx="22"
      fill="url(#rsHeaderBody)"
      stroke="#0284c7"
      strokeWidth="8"
    />
    <rect x="192" y="176" width="128" height="62" rx="10" fill="#0284c7" />
    <rect x="192" y="274" width="128" height="66" rx="10" fill="#070d19" />
    <rect x="184" y="242" width="144" height="26" rx="6" fill="url(#rsHeaderGold)" />
    <path
      d="M 200 318 C 212 284, 224 284, 236 308 C 248 332, 258 332, 268 308 L 268 292 L 286 292 L 286 322 L 302 322 L 302 296 L 312 296"
      fill="none"
      stroke="url(#rsHeaderSignal)"
      strokeWidth="7"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);


/** @deprecated Use MechaSimLogoIcon. */
export const RoboSimLogoIcon = MechaSimLogoIcon;
