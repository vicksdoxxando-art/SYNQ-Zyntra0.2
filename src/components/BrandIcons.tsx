import type { ConnectionPlatform } from '@/store';

export const PLATFORM_META: Record<
  ConnectionPlatform,
  {
    label: string;
    color: string;
    bgTint: string;
    placeholder: string;
    isMusic?: boolean;
  }
> = {
  spotify: {
    label: 'Spotify',
    color: '#1ED760',
    bgTint: 'rgba(30, 215, 96, 0.12)',
    placeholder: 'Conta conectada via Spotify',
    isMusic: true,
  },
  steam: {
    label: 'Steam',
    color: '#66C0F4',
    bgTint: 'rgba(102, 192, 244, 0.12)',
    placeholder: 'Seu ID ou Nick da Steam (ex: steamcommunity.com/id/...)',
  },
  playstation: {
    label: 'PlayStation',
    color: '#3B82F6',
    bgTint: 'rgba(59, 130, 246, 0.12)',
    placeholder: 'Sua PSN ID (ex: Jogador_BR)',
  },
  xbox: {
    label: 'Xbox',
    color: '#22C55E',
    bgTint: 'rgba(34, 197, 94, 0.12)',
    placeholder: 'Sua Gamertag do Xbox',
  },
  riot: {
    label: 'Riot Games',
    color: '#EB0029',
    bgTint: 'rgba(235, 0, 41, 0.12)',
    placeholder: 'Seu Riot ID (ex: Nome#BR1)',
  },
  roblox: {
    label: 'Roblox',
    color: '#FFFFFF',
    bgTint: 'rgba(255, 255, 255, 0.08)',
    placeholder: 'Seu @usuario do Roblox',
  },
};

export function PlatformIcon({
  platform,
  size = 18,
  className = '',
}: {
  platform: ConnectionPlatform;
  size?: number;
  className?: string;
}) {
  switch (platform) {
    case 'spotify':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="#1ED760"
          className={className}
          aria-hidden="true"
        >
          <path d="M12 1.5C6.2 1.5 1.5 6.2 1.5 12S6.2 22.5 12 22.5 22.5 17.8 22.5 12 17.8 1.5 12 1.5zm4.82 15.16a.66.66 0 0 1-.91.22c-2.5-1.53-5.64-1.87-9.35-1.02a.66.66 0 1 1-.3-1.29c4.05-.93 7.53-.53 10.34 1.18.31.19.41.6.22.91zm1.29-2.86a.83.83 0 0 1-1.14.27c-2.86-1.76-7.22-2.27-10.6-1.24a.83.83 0 0 1-.48-1.59c3.87-1.17 8.68-.6 11.96 1.41.39.24.51.75.26 1.15zm.11-2.98c-3.43-2.04-9.09-2.23-12.36-1.23a1 1 0 0 1-.58-1.91c3.76-1.14 10.02-.92 13.97 1.43a1 1 0 0 1-1.03 1.71z" />
        </svg>
      );

    case 'steam':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="#66C0F4"
          className={className}
          aria-hidden="true"
        >
          <path d="M11.98 2a10 10 0 0 0-9.9 8.61l5.33 2.2a2.84 2.84 0 0 1 1.6-.49l2.4-3.47v-.05a3.78 3.78 0 1 1 3.78 3.78h-.09l-3.42 2.44c0 .06 0 .12 0 .18a2.85 2.85 0 0 1-5.64.57L2.25 14.2A10 10 0 1 0 11.98 2zm-4.5 14.92-1.72-.71a2.14 2.14 0 0 0 3.91.21 2.14 2.14 0 0 0-2.19-2.74l1.79.74a1.57 1.57 0 1 1-1.79 2.5zm7.71-5.57a2.52 2.52 0 1 0 0-5.04 2.52 2.52 0 0 0 0 5.04zm0-4.08a1.56 1.56 0 1 1 0 3.12 1.56 1.56 0 0 1 0-3.12z" />
        </svg>
      );

    case 'playstation':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="#3B82F6"
          className={className}
          aria-hidden="true"
        >
          <path d="M9.6 4.1v14.8l3.5 1.1V7.6c0-.8.3-1.2.8-1 .6.2.8.8.8 1.5v4.9c2.2 1.1 3.9 0 3.9-2.9 0-3-1.1-4.3-4.3-5.4-1.2-.4-3.2-.8-4.7-1.1v.5zm-7.9 11.2c-1.5.5-1.7 1.4-.4 2.1 1.3.7 3.6.9 5.5.4l2.2-.7v-2.1l-3.1 1c-.9.3-1.8.2-2.2-.1-.5-.3-.3-.8.6-1.1l4.7-1.6v-2l-7.3 2.5zm14.1-2.5v2.1l4.3 1.5c.8.3.9.7.3 1-.6.3-1.5.3-2.4 0l-2.2-.8v2l1.8.6c2.1.7 4.4.4 5.8-.5 1.2-.8 1.1-1.8-.5-2.4l-7.1-2.5z" />
        </svg>
      );

    case 'xbox':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="#22C55E"
          className={className}
          aria-hidden="true"
        >
          <path d="M12 2a9.97 9.97 0 0 0-5.95 1.98c.08-.03.22-.04.41 0 1.48.34 3.43 1.42 5.54 3.04 2.11-1.62 4.06-2.7 5.54-3.04.19-.04.33-.03.41 0A9.97 9.97 0 0 0 12 2zm7.18 3.16c-.53.19-2.06.86-4.44 2.9 2.75 2.79 4.55 6.46 4.74 10.52A9.97 9.97 0 0 0 22 12c0-2.66-1.04-5.08-2.82-6.84zm-14.36 0A9.97 9.97 0 0 0 2 12c0 2.58.98 4.94 2.52 6.72.19-4.1 1.99-7.8 4.74-10.66-2.38-2.04-3.91-2.71-4.44-2.9zm7.18 5.26c-2.84 2.79-4.88 6.17-5.4 9.21A9.95 9.95 0 0 0 12 22a9.95 9.95 0 0 0 5.4-2.37c-.52-3.04-2.56-6.42-5.4-9.21z" />
        </svg>
      );

    case 'riot':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="#EB0029"
          className={className}
          aria-hidden="true"
        >
          <path d="M12.95 2 2.4 7.02l2.63 9.7 2.01-.24-.66-6.82.93-.41 1.15 7.05 3.35-.41-.66-7.79.93-.41 1.15 7.99 3.44-.42-.66-8.74.93-.41 1.15 8.94 2.86-.35L21.6 5.95 12.95 2zm-5.6 16.43.48 1.93L19.16 22l1.2-4.08-13.01.51z" />
        </svg>
      );

    case 'roblox':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="#FFFFFF"
          className={className}
          aria-hidden="true"
        >
          <path d="M6.44 2.18 2.18 17.56 17.56 21.82 21.82 6.44 6.44 2.18zm7.31 11.7-3.63-1 1-3.63 3.63 1-1 3.63z" />
        </svg>
      );
  }
}
