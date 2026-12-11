import { useEffect, useState } from 'react';
import { Bell, Check } from 'lucide-react';
import { markAllNotificationsRead, type NotificationItem } from '@/store';
import { Sheet } from '@/components/Sheet';
import { timeAgo } from '@/utils/format';
import {
  getDeviceNotificationPermission,
  isDeviceNotificationSupported,
  requestDeviceNotificationPermission,
  type DevicePermissionState,
} from '@/utils/deviceNotifications';

interface NotificationsSheetProps {
  open: boolean;
  onClose: () => void;
  currentUserId: string;
  notifications: NotificationItem[];
  onRefresh: () => void;
}

export function NotificationsSheet({
  open,
  onClose,
  currentUserId,
  notifications,
  onRefresh,
}: NotificationsSheetProps) {
  const [filter, setFilter] = useState<'all' | 'following' | 'comment'>('all');
  const [devicePerm, setDevicePerm] = useState<DevicePermissionState>(() =>
    getDeviceNotificationPermission()
  );

  useEffect(() => {
    if (open) setDevicePerm(getDeviceNotificationPermission());
  }, [open]);

  const visible = notifications.filter((n) => {
    if (filter === 'all') return true;
    return n.category === filter;
  });

  return (
    <Sheet open={open} onClose={onClose} title="Notificações">
      <div className="space-y-3 p-4 pb-8">
        {isDeviceNotificationSupported() && devicePerm !== 'granted' && (
          <div className="flex items-center justify-between gap-3 rounded-2xl bg-surface-2 px-3.5 py-2.5 hairline">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-text">Alertas no dispositivo</div>
              <div className="text-[11px] text-text-3">
                {devicePerm === 'denied'
                  ? 'Permissão bloqueada nas configurações do navegador ou celular.'
                  : 'Receba avisos de mensagens, interações e chamadas.'}
              </div>
            </div>
            {devicePerm === 'default' && (
              <button
                type="button"
                onClick={async () => {
                  const res = await requestDeviceNotificationPermission();
                  setDevicePerm(res);
                }}
                className="liquid-glass-light shrink-0 rounded-full px-3 py-1.5 text-[11px] font-semibold whitespace-nowrap"
              >
                Ativar
              </button>
            )}
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <div className="flex gap-1 rounded-xl bg-surface-2 p-1 hairline">
            {(
              [
                { key: 'all', label: 'Todas' },
                { key: 'following', label: 'Seguindo' },
                { key: 'comment', label: 'Comentários' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setFilter(tab.key)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition whitespace-nowrap shrink-0 ${
                  filter === tab.key ? 'bg-cta text-cta-text' : 'text-text-2 hover:text-text'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              markAllNotificationsRead(currentUserId);
              onRefresh();
            }}
            className="flex items-center gap-1 text-xs font-medium text-text-2 hover:text-text"
          >
            <Check size={13} strokeWidth={1.5} />
            Marcar lidas
          </button>
        </div>

        {visible.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
            <Bell size={22} className="text-text-3" />
            <p className="text-xs text-text-3">Nenhuma notificação nesta categoria ainda.</p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--color-hairline)]">
            {visible.map((item) => (
              <div key={item.id} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className="text-xs leading-relaxed text-text">
                    <span className="mr-1.5 font-semibold text-text">{item.actorHandle}</span>
                    <span className="text-text-2">{item.text}</span>
                  </div>
                  <div className="mt-1 text-[11px] text-text-3">{timeAgo(item.createdAt)}</div>
                </div>
                {!item.read && (
                  <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-up" />
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </Sheet>
  );
}
