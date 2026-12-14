import React from 'react';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  inverted?: boolean;
  showWordmark?: boolean;
}

/**
 * Locked BesideMall Twin-Arch Shopping Bag mark + title-case "BesideMall" wordmark.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 'md',
  inverted = false,
  showWordmark = true,
}) => {
  const iconSize = size === 'sm' ? 28 : size === 'lg' ? 40 : 34;
  const textSize = size === 'sm' ? 'text-lg' : size === 'lg' ? 'text-2xl' : 'text-[21px]';
  const strokeColor = inverted ? '#FFFFFF' : '#0F3D3E';

  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <svg
        width={iconSize}
        height={iconSize}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <path
          d="M12.5 15V11.8C12.5 8.9 14.9 6.5 17.8 6.5C20.4 6.5 22.5 8.4 22.9 10.9"
          stroke={strokeColor}
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <path
          d="M27.5 15V11.8C27.5 8.9 25.1 6.5 22.2 6.5C19.6 6.5 17.5 8.4 17.1 10.9"
          stroke={strokeColor}
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <path
          d="M9.8 15.2C9.8 14.3 10.5 13.6 11.4 13.6H28.6C29.5 13.6 30.2 14.3 30.2 15.2L32 29.8C32.2 31.8 30.7 33.5 28.7 33.5H11.3C9.3 33.5 7.8 31.8 8 29.8L9.8 15.2Z"
          stroke={strokeColor}
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        <path
          d="M20 14.8C17.1 17.4 15.2 20.6 15.2 23.6C15.2 26.4 17.3 28.6 20 28.6C22.7 28.6 24.8 26.4 24.8 23.6C24.8 20.6 22.9 17.4 20 14.8Z"
          stroke={strokeColor}
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <circle cx="20" cy="23.6" r="2.5" fill="#EA580C" />
      </svg>
      {showWordmark && (
        <span className={`font-sans font-bold tracking-tight ${textSize}`}>
          <span className={inverted ? 'text-white' : 'text-brand'}>Beside</span>
          <span className="font-medium text-accent">Mall</span>
        </span>
      )}
    </span>
  );
};
