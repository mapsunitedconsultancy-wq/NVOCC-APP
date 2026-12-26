import { safeWriteText, safeWriteJson } from '../../lib/safeStorage';
import React, { useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { buildAlerts } from '../../lib/alertsView';
import { getSystemDate } from '../../utils/systemClock';
import { getToday } from '../../lib/time';
import {
  Bell,
  Check,
  CheckCheck,
  Clock,
  AlertTriangle,
  Ship,
  Receipt,
  MessageSquare,
  FileBox,
  CreditCard,
  Settings,
  ChevronRight,
  VolumeX,
  X
} from 'lucide-react';

export interface NotificationItem {
  id: string;
  type: 'shipment' | 'invoice' | 'agent' | 'document' | 'payment';
  title: string;
  description: string;
  timestamp: string;
  read: boolean;
  snoozed?: boolean;
  priority: 'critical' | 'high' | 'normal';
  route: { view: string; param?: string };
}

interface NotificationsCenterProps {
  isOpen: boolean;
  onClose: () => void;
}

export const NotificationsCenter: React.FC<NotificationsCenterProps> = ({ isOpen, onClose }) => {
  const { setActiveView, setViewParam, showToast, shipments, invoices, auditLogs } = useApp();
  // Alerts are built from the company's own records, each with its stored time. Read / snoozed marks live here.
  const [readIds, setReadIds] = useState<string[]>([]);
  const [snoozedIds, setSnoozedIds] = useState<string[]>([]);
  const builtAlerts = useMemo(
    () => buildAlerts({ shipments, invoices, auditLogs, now: getSystemDate(), today: getToday() }),
    [shipments, invoices, auditLogs, isOpen]
  );
  const notifications: NotificationItem[] = builtAlerts.map(a => ({
    id: a.id, type: a.type, title: a.title, description: a.description, timestamp: a.ago, priority: a.priority, route: a.route,
    read: readIds.includes(a.id), snoozed: snoozedIds.includes(a.id),
  }));
  const [filterType, setFilterType] = useState<string>('all');
  const [showPrefs, setShowPrefs] = useState(false);
  const [mutedCategories, setMutedCategories] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('maps_muted_notif_cats');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [dailyDigestEnabled, setDailyDigestEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('maps_notif_digest') !== 'false';
    } catch {
      return true;
    }
  });

  const toggleMuteCategory = (cat: string) => {
    setMutedCategories(prev => {
      const next = prev.includes(cat) ? prev.filter(c => c !== cat) : [...prev, cat];
      try { safeWriteJson('maps_muted_notif_cats', next); } catch {}
      return next;
    });
  };

  const unreadCount = notifications.filter(n => !n.read && !n.snoozed).length;

  const markAsRead = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setReadIds(prev => (prev.includes(id) ? prev : [...prev, id]));
  };

  const markAllAsRead = () => {
    setReadIds(notifications.map(n => n.id));
    showToast('success', 'All notifications marked as read');
  };

  const snoozeNotification = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSnoozedIds(prev => (prev.includes(id) ? prev : [...prev, id]));
    showToast('info', 'Alert Snoozed', 'Notification muted for 4 hours');
  };

  const handleNotificationClick = (item: NotificationItem) => {
    setReadIds(prev => (prev.includes(item.id) ? prev : [...prev, item.id]));
    setActiveView(item.route.view);
    if (item.route.param) {
      setViewParam(item.route.param);
    }
    onClose();
  };

  const filtered = notifications.filter(n => {
    if (n.snoozed) return false;
    if (mutedCategories.includes(n.type)) return false;
    if (filterType === 'all') return true;
    return n.type === filterType;
  });

  if (!isOpen) return null;

  return (
    <div 
      className="absolute right-0 mt-2 w-80 sm:w-[420px] bg-[#0F1D33] border border-[#26395A] rounded-2xl shadow-2xl overflow-hidden z-50 animate-in fade-in zoom-in-95 duration-100"
      onClick={e => e.stopPropagation()}
    >
      {/* Header */}
      <div className="p-3.5 bg-[#0A1628] border-b border-[#1C2D4A] flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-[#E88B2A]/20 flex items-center justify-center">
            <Bell className="w-4 h-4 text-[#E88B2A]" />
          </div>
          <div>
            <h3 className="font-bold text-xs sm:text-sm text-[#F4EFE6] flex items-center gap-2">
              Notifications & Alerts
              {unreadCount > 0 && (
                <span className="px-1.5 py-0.2 text-[10px] font-bold rounded-full bg-[#E88B2A] text-[#0A1628]">
                  {unreadCount} new
                </span>
              )}
            </h3>
            <p className="text-[10px] text-[#A8A299]">From your jobs, invoices and documents</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {unreadCount > 0 && (
            <button
              onClick={markAllAsRead}
              className="text-[11px] text-[#E88B2A] hover:underline flex items-center gap-1 font-semibold"
              title="Mark all as read"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              Mark read
            </button>
          )}
          <button
            onClick={onClose}
            className="p-1 rounded-md text-[#A8A299] hover:text-[#F4EFE6] hover:bg-[#16263F]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex items-center gap-1 p-2 bg-[#0A1628]/50 border-b border-[#1C2D4A] overflow-x-auto text-[11px]">
        {[
          { id: 'all', label: 'All' },
          { id: 'shipment', label: 'Shipments' },
          { id: 'invoice', label: 'Invoices' },
          { id: 'payment', label: 'Payments' },
          { id: 'agent', label: 'Agents' },
          { id: 'document', label: 'Docs' }
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => setFilterType(tab.id)}
            className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors ${
              filterType === tab.id
                ? 'bg-[#16263F] text-[#E88B2A] border border-[#E88B2A]/40 font-semibold'
                : 'text-[#A8A299] hover:text-[#F4EFE6]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Notifications List */}
      <div className="max-h-[360px] overflow-y-auto divide-y divide-[#1C2D4A]/60">
        {filtered.length > 0 ? (
          filtered.map(item => (
            <div
              key={item.id}
              onClick={() => handleNotificationClick(item)}
              className={`p-3 cursor-pointer transition-colors flex items-start gap-3 ${
                !item.read ? 'bg-[#16263F]/40 hover:bg-[#16263F]/70' : 'hover:bg-[#16263F]/30'
              }`}
            >
              {/* Type Icon */}
              <div
                className={`w-8 h-8 rounded-lg shrink-0 flex items-center justify-center mt-0.5 ${
                  item.priority === 'critical'
                    ? 'bg-rose-950 text-rose-400 border border-rose-800/60'
                    : item.type === 'shipment'
                    ? 'bg-[#E88B2A]/20 text-[#E88B2A]'
                    : item.type === 'invoice'
                    ? 'bg-amber-950 text-amber-400'
                    : item.type === 'payment'
                    ? 'bg-emerald-950 text-emerald-400'
                    : item.type === 'agent'
                    ? 'bg-sky-950 text-sky-400'
                    : 'bg-purple-950 text-purple-400'
                }`}
              >
                {item.type === 'shipment' && <Ship className="w-4 h-4" />}
                {item.type === 'invoice' && <Receipt className="w-4 h-4" />}
                {item.type === 'payment' && <CreditCard className="w-4 h-4" />}
                {item.type === 'agent' && <MessageSquare className="w-4 h-4" />}
                {item.type === 'document' && <FileBox className="w-4 h-4" />}
              </div>

              {/* Content */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-1">
                  <h4 className={`text-xs font-semibold truncate ${!item.read ? 'text-[#F4EFE6]' : 'text-slate-300'}`}>
                    {item.title}
                  </h4>
                  <span className="text-[10px] text-[#6E6A64] whitespace-nowrap shrink-0">
                    {item.timestamp}
                  </span>
                </div>
                <p className="text-[11px] text-[#A8A299] line-clamp-2 mt-0.5">
                  {item.description}
                </p>

                {/* Actions Row */}
                <div className="flex items-center gap-3 mt-2 text-[10px]">
                  {!item.read && (
                    <button
                      onClick={e => markAsRead(item.id, e)}
                      className="text-[#E88B2A] hover:underline flex items-center gap-0.5"
                    >
                      <Check className="w-3 h-3" /> Mark read
                    </button>
                  )}
                  <button
                    onClick={e => snoozeNotification(item.id, e)}
                    className="text-[#A8A299] hover:text-[#F4EFE6] flex items-center gap-0.5"
                  >
                    <Clock className="w-3 h-3" /> Snooze 4h
                  </button>
                </div>
              </div>

              {/* Status Indicator */}
              <div className="shrink-0 flex items-center self-center">
                {!item.read ? (
                  <span className="w-2 h-2 rounded-full bg-[#E88B2A]"></span>
                ) : (
                  <ChevronRight className="w-4 h-4 text-[#6E6A64]" />
                )}
              </div>
            </div>
          ))
        ) : (
          <div className="p-8 text-center text-xs text-[#A8A299]">
            <CheckCheck className="w-8 h-8 mx-auto text-emerald-400 mb-2 opacity-80" />
            <p className="font-semibold text-[#F4EFE6]" data-no-alerts>No alerts</p>
            <p className="text-[11px] text-[#6E6A64] mt-0.5">Cut-offs, overdue invoices and new HBL / MBL entries appear here.</p>
          </div>
        )}
      </div>

      {/* Footer Preferences & Scaling Routing (L24) */}
      {showPrefs && (
        <div className="p-3 bg-[#0C182C] border-t border-[#1C2D4A] space-y-2 text-[11px]">
          <div className="flex items-center justify-between">
            <span className="font-bold text-[#F4EFE6]">Mute Categories &amp; Routing Digest</span>
            <label className="flex items-center gap-1.5 text-[#A8A299] cursor-pointer">
              <input
                type="checkbox"
                checked={dailyDigestEnabled}
                onChange={e => {
                  setDailyDigestEnabled(e.target.checked);
                  try { safeWriteText('maps_notif_digest', String(String(e.target.checked))); } catch {}
                }}
                className="rounded bg-[#16263F] border-[#26395A] text-[#E88B2A]"
              />
              <span>Daily Digest</span>
            </label>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(['shipment', 'invoice', 'payment', 'agent', 'document'] as const).map(cat => {
              const isMuted = mutedCategories.includes(cat);
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => toggleMuteCategory(cat)}
                  className={`px-2 py-0.5 rounded border text-[10px] font-semibold capitalize flex items-center gap-1 ${
                    isMuted
                      ? 'bg-rose-950/60 text-rose-300 border-rose-800/60'
                      : 'bg-[#16263F] text-[#A8A299] border-[#26395A]'
                  }`}
                >
                  {isMuted && <VolumeX className="w-2.5 h-2.5" />}
                  {cat} {isMuted ? '(Muted)' : '(Active)'}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Footer Link to Settings */}
      <div className="p-2.5 bg-[#0A1628] border-t border-[#1C2D4A] flex items-center justify-between text-xs">
        <button
          type="button"
          onClick={() => setShowPrefs(prev => !prev)}
          className="text-[#A8A299] hover:text-[#F4EFE6] flex items-center gap-1.5 text-[11px] font-medium"
        >
          <Settings className="w-3.5 h-3.5" />
          Notification Preferences {mutedCategories.length > 0 ? `(${mutedCategories.length} muted)` : ''}
        </button>
        <span className="text-[10px] text-[#6E6A64] font-mono">
          {dailyDigestEnabled ? 'Daily digest on' : 'Daily digest off'}
        </span>
      </div>
    </div>
  );
};
