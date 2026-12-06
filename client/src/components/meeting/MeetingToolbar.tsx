import React, { useState, useEffect, useRef } from 'react';
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  Monitor,
  MonitorOff,
  SlidersHorizontal,
  Lock,
  Unlock,
  Users,
  Clock,
  Settings,
  LogOut,
  PhoneOff,
  Loader2,
  MessageSquare,
  Smile,
  FolderDown,
  PenTool,
  MoreHorizontal,
  Gauge,
  Check,
} from 'lucide-react';
import { ReactionPicker } from './ReactionPicker';
import type { AllowedReaction } from '@/types/chat';
import type { BandwidthPreferenceMode } from '@/types/meeting';

interface MeetingToolbarProps {
  isLiveKitConnected: boolean;
  isMicEnabled: boolean;
  isCameraEnabled: boolean;
  isScreenSharing: boolean;
  isTogglingMic: boolean;
  isTogglingCamera: boolean;
  isTogglingScreenShare: boolean;
  isSwitchingDevice: boolean;
  isLocked: boolean;
  isTogglingLock: boolean;
  canToggleLock: boolean;
  canManageWaitingRoom: boolean;
  isHost: boolean;
  participantCount: number;
  waitingCount: number;
  bandwidthMode?: BandwidthPreferenceMode;
  isLowBandwidthMode?: boolean;
  onSetBandwidthMode?: (mode: BandwidthPreferenceMode) => void;
  onToggleLowBandwidth?: () => void;
  // Phase 12 Chat & Reactions
  isChatOpen: boolean;
  unreadChatCount: number;
  isReactionsOpen: boolean;
  onToggleChat: () => void;
  onToggleReactions: () => void;
  onSelectReaction: (emoji: AllowedReaction) => void;
  // Phase 13 File Sharing
  isFilesOpen?: boolean;
  filesCount?: number;
  onToggleFiles?: () => void;
  // Phase 14 Collaborative Whiteboard
  isWhiteboardOpen?: boolean;
  onToggleWhiteboard?: () => void;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onToggleScreenShare: () => void;
  onOpenDevices: () => void;
  onToggleLock: () => void;
  onOpenMobileParticipants: () => void;
  onOpenMobileWaiting: () => void;
  onOpenRoomSettings: () => void;
  onRequestLeave: () => void;
  onRequestEndMeeting: () => void;
}

/**
 * Phase 12 Meeting Control Bar.
 * Media controls for Microphone, Camera, Screen Sharing, Device Selection,
 * Real-Time Chat & Emoji Reactions, and Room Governance.
 */
export const MeetingToolbar: React.FC<MeetingToolbarProps> = ({
  isLiveKitConnected,
  isMicEnabled,
  isCameraEnabled,
  isScreenSharing,
  isTogglingMic,
  isTogglingCamera,
  isTogglingScreenShare,
  isSwitchingDevice,
  isLocked,
  isTogglingLock,
  canToggleLock,
  canManageWaitingRoom,
  isHost,
  participantCount,
  waitingCount,
  bandwidthMode = 'auto',
  isLowBandwidthMode = false,
  onSetBandwidthMode,
  onToggleLowBandwidth,
  isChatOpen,
  unreadChatCount,
  isReactionsOpen,
  onToggleChat,
  onToggleReactions,
  onSelectReaction,
  isFilesOpen = false,
  filesCount = 0,
  onToggleFiles,
  isWhiteboardOpen = false,
  onToggleWhiteboard,
  onToggleMic,
  onToggleCamera,
  onToggleScreenShare,
  onOpenDevices,
  onToggleLock,
  onOpenMobileParticipants,
  onOpenMobileWaiting,
  onOpenRoomSettings,
  onRequestLeave,
  onRequestEndMeeting,
}) => {
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);
  const [isBandwidthMenuOpen, setIsBandwidthMenuOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const bandwidthMenuRef = useRef<HTMLDivElement>(null);
  const reactionsTriggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isMoreMenuOpen && !isBandwidthMenuOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setIsMoreMenuOpen(false);
      }
      if (bandwidthMenuRef.current && !bandwidthMenuRef.current.contains(e.target as Node)) {
        setIsBandwidthMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsMoreMenuOpen(false);
        setIsBandwidthMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isMoreMenuOpen, isBandwidthMenuOpen]);

  const activeBandwidthMode: BandwidthPreferenceMode =
    bandwidthMode !== 'auto' ? bandwidthMode : isLowBandwidthMode ? 'saver' : 'auto';

  const handleSelectBandwidthMode = (nextMode: BandwidthPreferenceMode) => {
    setIsBandwidthMenuOpen(false);
    if (onSetBandwidthMode) {
      onSetBandwidthMode(nextMode);
    } else if (onToggleLowBandwidth) {
      onToggleLowBandwidth();
    }
  };

  return (
    <footer
      aria-label="Meeting controls"
      className="shrink-0 relative z-30 px-2 sm:px-4 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] bg-[#111316] border-t border-white/10"
    >
      <div className="max-w-7xl mx-auto overflow-x-auto cly-scrollbar">
        <div className="w-max min-w-full flex flex-nowrap items-center justify-between sm:justify-center gap-1 sm:gap-1.5">
        {/* Microphone Mute / Unmute */}
        <button
          type="button"
          data-control="toggle-mic"
          aria-pressed={isMicEnabled}
          aria-label={isMicEnabled ? 'Mute microphone' : 'Unmute microphone'}
          title={isMicEnabled ? 'Mute microphone' : 'Unmute microphone'}
          disabled={!isLiveKitConnected || isTogglingMic}
          onClick={onToggleMic}
          className={`inline-flex items-center justify-center gap-1.5 px-2 sm:px-2.5 lg:px-3 py-1.5 min-w-[36px] sm:min-w-[40px] min-h-[40px] rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-[#5FA399] disabled:opacity-50 disabled:cursor-not-allowed ${
            isMicEnabled
              ? 'bg-[#1C1F24] border-white/15 text-white hover:bg-[#2B3038]'
              : 'bg-[#C24D4D]/25 border-[#C24D4D]/50 text-[#D46A6A] hover:bg-[#C24D4D]/35'
          }`}
        >
          {isTogglingMic ? (
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          ) : isMicEnabled ? (
            <Mic className="w-4 h-4 text-[#5FA399]" aria-hidden="true" />
          ) : (
            <MicOff className="w-4 h-4 text-[#D46A6A]" aria-hidden="true" />
          )}
          <span className="hidden lg:inline">{isMicEnabled ? 'Mute' : 'Unmute'}</span>
        </button>

        {/* Camera On / Off */}
        <button
          type="button"
          data-control="toggle-camera"
          aria-pressed={isCameraEnabled}
          aria-label={isCameraEnabled ? 'Turn off camera' : 'Turn on camera'}
          title={isCameraEnabled ? 'Turn off camera' : 'Turn on camera'}
          disabled={!isLiveKitConnected || isTogglingCamera}
          onClick={onToggleCamera}
          className={`inline-flex items-center justify-center gap-1.5 px-2 sm:px-2.5 lg:px-3 py-1.5 min-w-[36px] sm:min-w-[40px] min-h-[40px] rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-[#5FA399] disabled:opacity-50 disabled:cursor-not-allowed ${
            isCameraEnabled
              ? 'bg-[#1C1F24] border-white/15 text-white hover:bg-[#2B3038]'
              : 'bg-[#C24D4D]/25 border-[#C24D4D]/50 text-[#D46A6A] hover:bg-[#C24D4D]/35'
          }`}
        >
          {isTogglingCamera ? (
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          ) : isCameraEnabled ? (
            <Video className="w-4 h-4 text-[#5FA399]" aria-hidden="true" />
          ) : (
            <VideoOff className="w-4 h-4 text-[#D46A6A]" aria-hidden="true" />
          )}
          <span className="hidden lg:inline">{isCameraEnabled ? 'Stop Video' : 'Start Video'}</span>
        </button>

        {/* Phase 12 — Emoji Reactions Trigger (Visible on phone & desktop; Picker mounts at footer level) */}
        <button
          ref={reactionsTriggerRef}
          type="button"
          data-control="trigger-reactions"
          aria-label="Send reaction"
          title="Send reaction"
          aria-pressed={isReactionsOpen}
          onClick={onToggleReactions}
          className={`inline-flex items-center justify-center gap-1.5 px-2 sm:px-2.5 lg:px-3 py-1.5 min-w-[36px] sm:min-w-[40px] min-h-[40px] rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-[#5FA399] ${
            isReactionsOpen
              ? 'bg-[#2F6F68] border-[#5FA399]/40 text-white hover:bg-[#255A54]'
              : 'bg-[#1C1F24] border-white/10 text-white hover:bg-[#2B3038]'
          }`}
        >
          <Smile className="w-4 h-4 text-[#5FA399]" aria-hidden="true" />
          <span className="hidden lg:inline">React</span>
        </button>

        {/* Audio / Video Devices (Visible on phone & desktop) */}
        <button
          type="button"
          data-control="open-devices"
          aria-label="Audio and video device settings"
          title="Select microphone, camera, and speaker"
          onClick={onOpenDevices}
          className="inline-flex items-center justify-center gap-1.5 px-2 sm:px-2.5 lg:px-3 py-1.5 min-w-[36px] sm:min-w-[40px] min-h-[40px] rounded-lg text-xs font-semibold bg-[#1C1F24] hover:bg-[#2B3038] border border-white/10 text-white transition-colors whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-[#5FA399]"
        >
          {isSwitchingDevice ? (
            <Loader2 className="w-4 h-4 animate-spin text-[#5FA399]" aria-hidden="true" />
          ) : (
            <SlidersHorizontal className="w-4 h-4 text-[#5FA399]" aria-hidden="true" />
          )}
          <span className="hidden lg:inline">Devices</span>
        </button>

        {/* Video Quality & Voice Priority Mode Selector (Desktop & Tablet directly; Phone via More menu) */}
        {(onSetBandwidthMode || onToggleLowBandwidth) && (
          <div ref={bandwidthMenuRef} className="hidden sm:inline-flex relative">
            <button
              type="button"
              data-control="toggle-data-saver"
              aria-haspopup={onSetBandwidthMode ? 'menu' : undefined}
              aria-expanded={onSetBandwidthMode ? isBandwidthMenuOpen : undefined}
              aria-pressed={activeBandwidthMode !== 'auto'}
              aria-label="Video quality and clear-audio mode"
              title="Adjust video resolution mode (Auto by internet speed, Data Saver, or Audio Only)"
              disabled={!isLiveKitConnected}
              onClick={() => {
                if (onSetBandwidthMode) {
                  setIsBandwidthMenuOpen((v) => !v);
                } else {
                  onToggleLowBandwidth?.();
                }
              }}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 lg:px-3 py-1.5 min-w-[40px] min-h-[40px] rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-[#5FA399] disabled:opacity-50 disabled:cursor-not-allowed ${
                activeBandwidthMode !== 'auto'
                  ? 'bg-[#2F6F68] border-[#5FA399]/40 text-white hover:bg-[#255A54]'
                  : 'bg-[#1C1F24] border-white/10 text-white hover:bg-[#2B3038]'
              }`}
            >
              <Gauge className="w-4 h-4 text-[#5FA399]" aria-hidden="true" />
              <span className="hidden xl:inline">
                {activeBandwidthMode === 'audio_only'
                  ? 'Audio Only'
                  : activeBandwidthMode === 'saver'
                    ? 'Data Saver'
                    : 'Auto Quality'}
              </span>
            </button>

            {onSetBandwidthMode && isBandwidthMenuOpen && (
              <div
                role="menu"
                aria-label="Network quality mode"
                className="fixed bottom-16 left-1/2 -translate-x-1/2 w-72 max-w-[calc(100vw-1.5rem)] p-2 bg-[#1C1F24] border border-white/15 rounded-2xl shadow-2xl space-y-1 z-50 text-white"
              >
                {(
                  [
                    {
                      id: 'auto' as const,
                      title: 'Auto (By Internet Speed)',
                      desc: 'Switches 720p ↔ 540p ↔ 180p automatically like Meet/WhatsApp',
                    },
                    {
                      id: 'saver' as const,
                      title: 'Data Saver (180p/360p)',
                      desc: 'Keeps video light on slow 4G/distance links',
                    },
                    {
                      id: 'audio_only' as const,
                      title: 'Audio Only (Max Voice Clarity)',
                      desc: 'Pauses video so voice stays crystal clear on very weak net',
                    },
                  ]
                ).map((item) => {
                  const selected = activeBandwidthMode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={selected}
                      data-control={`bandwidth-mode-${item.id}`}
                      onClick={() => handleSelectBandwidthMode(item.id)}
                      className={`w-full flex items-start justify-between gap-2 px-3 py-2.5 rounded-xl text-left transition-colors ${
                        selected ? 'bg-[#2F6F68]/25 border border-[#5FA399]/40' : 'hover:bg-white/10'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white">{item.title}</p>
                        <p className="text-[11px] text-slate-400 leading-snug mt-0.5">{item.desc}</p>
                      </div>
                      {selected && <Check className="w-4 h-4 text-[#5FA399] shrink-0 mt-0.5" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Screen Share Start / Stop (Desktop & Tablet only; phone uses More menu) */}
        <button
          type="button"
          data-control="toggle-screenshare"
          data-active={isScreenSharing ? 'true' : 'false'}
          aria-pressed={isScreenSharing}
          aria-label={isScreenSharing ? 'Stop sharing screen' : 'Share screen'}
          title={isScreenSharing ? 'Stop sharing screen' : 'Share screen'}
          disabled={!isLiveKitConnected || isTogglingScreenShare}
          onClick={onToggleScreenShare}
          className={`hidden sm:inline-flex items-center justify-center gap-1.5 px-2.5 lg:px-3 py-1.5 min-w-[40px] min-h-[40px] rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-[#5FA399] disabled:opacity-50 disabled:cursor-not-allowed ${
            isScreenSharing
              ? 'bg-[#2F6F68] border-[#5FA399]/40 text-white hover:bg-[#255A54]'
              : 'bg-[#1C1F24] border-white/15 text-white hover:bg-[#2B3038]'
          }`}
        >
          {isTogglingScreenShare ? (
            <Loader2 className="w-4 h-4 animate-spin text-[#5FA399]" aria-hidden="true" />
          ) : isScreenSharing ? (
            <MonitorOff className="w-4 h-4 text-white" aria-hidden="true" />
          ) : (
            <Monitor className="w-4 h-4 text-[#5FA399]" aria-hidden="true" />
          )}
          <span className="hidden lg:inline">{isScreenSharing ? 'Stop' : 'Share'}</span>
        </button>

        {/* Phase 14 — Whiteboard Toggle Button (Desktop & Tablet directly; Phone via More menu) */}
        {isHost && onToggleWhiteboard && (
          <button
            type="button"
            data-control="toggle-whiteboard"
            aria-label={isWhiteboardOpen ? 'Close whiteboard (W)' : 'Open whiteboard (W)'}
            title={isWhiteboardOpen ? 'Close Whiteboard (W)' : 'Open Whiteboard (W)'}
            aria-pressed={isWhiteboardOpen}
            onClick={onToggleWhiteboard}
            className={`hidden sm:inline-flex items-center justify-center gap-1.5 px-2.5 lg:px-3 py-1.5 min-w-[40px] min-h-[40px] rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-[#5FA399] ${
              isWhiteboardOpen
                ? 'bg-[#2F6F68] border-[#5FA399]/40 text-white hover:bg-[#255A54]'
                : 'bg-[#1C1F24] border-white/10 text-white hover:bg-[#2B3038]'
            }`}
          >
            <PenTool className="w-4 h-4 text-[#5FA399]" aria-hidden="true" />
            <span className="hidden lg:inline">Board</span>
          </button>
        )}

        {/* Phase 12 — Chat Toggle Button */}
        <button
          type="button"
          data-control="toggle-chat"
          aria-label={isChatOpen ? 'Close chat' : 'Open chat'}
          title={isChatOpen ? 'Close chat' : 'Open chat'}
          aria-pressed={isChatOpen}
          onClick={onToggleChat}
          className={`relative inline-flex items-center justify-center gap-1.5 px-2 sm:px-2.5 lg:px-3 py-1.5 min-w-[36px] sm:min-w-[40px] min-h-[40px] rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-[#5FA399] ${
            isChatOpen
              ? 'bg-[#2F6F68] border-[#5FA399]/40 text-white hover:bg-[#255A54]'
              : 'bg-[#1C1F24] border-white/10 text-white hover:bg-[#2B3038]'
          }`}
        >
          <MessageSquare className="w-4 h-4 text-[#5FA399]" aria-hidden="true" />
          <span className="hidden lg:inline">Chat</span>
          {!isChatOpen && unreadChatCount > 0 && (
            <span
              data-badge="unread-chat"
              className="absolute -top-1.5 -right-1.5 flex items-center justify-center min-w-[18px] h-[18px] px-1 text-[10px] font-bold text-white bg-[#C24D4D] rounded-full shadow-sm animate-pulse"
            >
              {unreadChatCount > 99 ? '99+' : unreadChatCount}
            </span>
          )}
        </button>

        {/* Phase 13 — Files Toggle Button (Desktop & Tablet only; phone uses More menu) */}
        {onToggleFiles && (
          <button
            type="button"
            data-control="toggle-files"
            aria-label={isFilesOpen ? 'Close files' : 'Open files'}
            title={isFilesOpen ? 'Close files' : 'Open files'}
            aria-pressed={isFilesOpen}
            onClick={onToggleFiles}
            className={`hidden sm:inline-flex relative items-center justify-center gap-1.5 px-2.5 lg:px-3 py-1.5 min-w-[40px] min-h-[40px] rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-[#5FA399] ${
              isFilesOpen
                ? 'bg-[#2F6F68] border-[#5FA399]/40 text-white hover:bg-[#255A54]'
                : 'bg-[#1C1F24] border-white/10 text-white hover:bg-[#2B3038]'
            }`}
          >
            <FolderDown className="w-4 h-4 text-[#5FA399]" aria-hidden="true" />
            <span className="hidden lg:inline">Files</span>
            {filesCount > 0 && (
              <span
                data-badge="files-count"
                className="px-1.5 py-0.5 text-[10px] font-bold text-white bg-[#2F6F68] rounded-full border border-white/20"
              >
                {filesCount}
              </span>
            )}
          </button>
        )}

        {/* Mobile More Actions Menu (DEF-17-03) */}
        <div ref={moreMenuRef} className="relative sm:hidden">
          <button
            type="button"
            data-control="mobile-more-actions"
            aria-haspopup="true"
            aria-expanded={isMoreMenuOpen}
            aria-label="More meeting actions"
            onClick={() => setIsMoreMenuOpen((v) => !v)}
            className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 min-w-[36px] min-h-[40px] rounded-lg text-xs font-semibold border transition-colors focus:outline-none focus:ring-2 focus:ring-[#5FA399] ${
              isMoreMenuOpen
                ? 'bg-[#2F6F68] border-[#5FA399]/40 text-white'
                : 'bg-[#1C1F24] border-white/10 text-white hover:bg-[#2B3038]'
            }`}
          >
            <MoreHorizontal className="w-4 h-4 text-[#5FA399]" aria-hidden="true" />
            <span className="sr-only">More</span>
          </button>

          {isMoreMenuOpen && (
            <div
              role="menu"
              aria-label="Additional meeting controls"
              className="fixed bottom-16 right-3 w-64 max-w-[calc(100vw-1.5rem)] max-h-[70vh] overflow-y-auto p-2 bg-[#1C1F24] border border-white/15 rounded-2xl shadow-2xl space-y-1 z-50 text-white"
            >
              <button
                type="button"
                role="menuitem"
                data-control="mobile-screenshare"
                onClick={() => {
                  setIsMoreMenuOpen(false);
                  onToggleScreenShare();
                }}
                disabled={!isLiveKitConnected || isTogglingScreenShare}
                className="w-full flex items-center justify-between px-3 py-2.5 min-h-[44px] rounded-xl text-xs font-medium hover:bg-white/10 transition-colors disabled:opacity-50 text-left"
              >
                <span className="flex items-center gap-2">
                  <Monitor className="w-4 h-4 text-[#5FA399]" />
                  <span>{isScreenSharing ? 'Stop Screen Share' : 'Share Screen'}</span>
                </span>
                {isScreenSharing && <span className="w-2 h-2 rounded-full bg-[#2F6F68]" />}
              </button>

              {isHost && onToggleWhiteboard && (
                <button
                  type="button"
                  role="menuitem"
                  data-control="mobile-whiteboard"
                  onClick={() => {
                    setIsMoreMenuOpen(false);
                    onToggleWhiteboard();
                  }}
                  className="w-full flex items-center justify-between px-3 py-2.5 min-h-[44px] rounded-xl text-xs font-medium hover:bg-white/10 transition-colors text-left"
                >
                  <span className="flex items-center gap-2">
                    <PenTool className="w-4 h-4 text-[#5FA399]" />
                    <span>{isWhiteboardOpen ? 'Close Whiteboard' : 'Whiteboard'}</span>
                  </span>
                  {isWhiteboardOpen && <span className="w-2 h-2 rounded-full bg-[#2F6F68]" />}
                </button>
              )}

              {onToggleFiles && (
                <button
                  type="button"
                  role="menuitem"
                  data-control="mobile-files"
                  onClick={() => {
                    setIsMoreMenuOpen(false);
                    onToggleFiles();
                  }}
                  className="w-full flex items-center justify-between px-3 py-2.5 min-h-[44px] rounded-xl text-xs font-medium hover:bg-white/10 transition-colors text-left"
                >
                  <span className="flex items-center gap-2">
                    <FolderDown className="w-4 h-4 text-[#5FA399]" />
                    <span>Files</span>
                  </span>
                  {filesCount > 0 && (
                    <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-[#2F6F68] text-white">
                      {filesCount}
                    </span>
                  )}
                </button>
              )}

              {(onSetBandwidthMode || onToggleLowBandwidth) && (
                <button
                  type="button"
                  role="menuitem"
                  data-control="mobile-data-saver"
                  disabled={!isLiveKitConnected}
                  onClick={() => {
                    setIsMoreMenuOpen(false);
                    if (onSetBandwidthMode) {
                      const nextMode: BandwidthPreferenceMode =
                        activeBandwidthMode === 'auto'
                          ? 'saver'
                          : activeBandwidthMode === 'saver'
                            ? 'audio_only'
                            : 'auto';
                      onSetBandwidthMode(nextMode);
                    } else {
                      onToggleLowBandwidth?.();
                    }
                  }}
                  className="w-full flex items-center justify-between px-3 py-2.5 min-h-[44px] rounded-xl text-xs font-medium hover:bg-white/10 transition-colors disabled:opacity-50 text-left"
                >
                  <span className="flex items-center gap-2">
                    <Gauge className="w-4 h-4 text-[#5FA399]" />
                    <span>
                      {activeBandwidthMode === 'audio_only'
                        ? 'Quality: Audio Only (Switch Auto)'
                        : activeBandwidthMode === 'saver'
                          ? 'Quality: Data Saver (Tap Audio Only)'
                          : 'Quality: Auto (Tap Data Saver)'}
                    </span>
                  </span>
                  {activeBandwidthMode !== 'auto' && <span className="w-2 h-2 rounded-full bg-[#2F6F68]" />}
                </button>
              )}

              <button
                type="button"
                role="menuitem"
                data-control="mobile-people"
                onClick={() => {
                  setIsMoreMenuOpen(false);
                  onOpenMobileParticipants();
                }}
                className="w-full flex items-center justify-between px-3 py-2.5 min-h-[44px] rounded-xl text-xs font-medium hover:bg-white/10 transition-colors text-left"
              >
                <span className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#5FA399]" />
                  <span>People</span>
                </span>
                <span className="text-[11px] text-slate-400 font-mono">
                  {participantCount}
                </span>
              </button>

              {canManageWaitingRoom && (
                <button
                  type="button"
                  role="menuitem"
                  data-control="mobile-waiting"
                  onClick={() => {
                    setIsMoreMenuOpen(false);
                    onOpenMobileWaiting();
                  }}
                  className="w-full flex items-center justify-between px-3 py-2.5 min-h-[44px] rounded-xl text-xs font-medium hover:bg-white/10 transition-colors text-amber-300 text-left"
                >
                  <span className="flex items-center gap-2">
                    <Clock className="w-4 h-4" />
                    <span>Waiting Room</span>
                  </span>
                  <span className="text-[11px] font-mono">
                    {waitingCount}
                  </span>
                </button>
              )}

              {canToggleLock && (
                <button
                  type="button"
                  role="menuitem"
                  data-control="mobile-lock"
                  onClick={() => {
                    setIsMoreMenuOpen(false);
                    onToggleLock();
                  }}
                  disabled={isTogglingLock}
                  className="w-full flex items-center justify-between px-3 py-2.5 min-h-[44px] rounded-xl text-xs font-medium hover:bg-white/10 transition-colors text-left"
                >
                  <span className="flex items-center gap-2">
                    {isLocked ? <Unlock className="w-4 h-4 text-[#D46A6A]" /> : <Lock className="w-4 h-4 text-[#5FA399]" />}
                    <span>{isLocked ? 'Unlock Meeting' : 'Lock Meeting'}</span>
                  </span>
                </button>
              )}

              {isHost && (
                <button
                  type="button"
                  role="menuitem"
                  data-control="mobile-room-settings"
                  onClick={() => {
                    setIsMoreMenuOpen(false);
                    onOpenRoomSettings();
                  }}
                  className="w-full flex items-center justify-between px-3 py-2.5 min-h-[44px] rounded-xl text-xs font-medium hover:bg-white/10 transition-colors text-left"
                >
                  <span className="flex items-center gap-2">
                    <Settings className="w-4 h-4 text-[#5FA399]" />
                    <span>Room Settings</span>
                  </span>
                </button>
              )}
            </div>
          )}
        </div>

        <span className="hidden sm:inline-block h-6 w-px bg-white/10 mx-0.5" aria-hidden="true" />

        {/* Host / Co-Host Lock Toggle (Desktop & Tablet) */}
        {canToggleLock && (
          <button
            type="button"
            disabled={isTogglingLock}
            onClick={onToggleLock}
            title={isLocked ? 'Unlock meeting' : 'Lock meeting'}
            aria-label={isLocked ? 'Unlock meeting' : 'Lock meeting'}
            className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 lg:px-3 py-1.5 min-h-[40px] rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-[#5FA399] ${
              isLocked
                ? 'bg-[#C24D4D]/20 border-[#C24D4D]/40 text-[#D46A6A] hover:bg-[#C24D4D]/30'
                : 'bg-[#1C1F24] border-white/10 text-white hover:bg-[#2B3038]'
            }`}
          >
            {isLocked ? <Unlock className="w-4 h-4" aria-hidden="true" /> : <Lock className="w-4 h-4" aria-hidden="true" />}
            <span className="hidden xl:inline">{isLocked ? 'Unlock' : 'Lock'}</span>
          </button>
        )}

        {/* Mobile Participants Drawer Trigger (Tablet only) */}
        <button
          type="button"
          onClick={onOpenMobileParticipants}
          title={`People (${participantCount})`}
          aria-label={`People (${participantCount})`}
          className="hidden sm:inline-flex lg:hidden items-center gap-1 px-2.5 py-1.5 min-w-[40px] min-h-[40px] rounded-lg text-xs font-semibold bg-[#1C1F24] hover:bg-[#2B3038] border border-white/10 text-white transition-colors whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-[#5FA399]"
        >
          <Users className="w-4 h-4 text-[#5FA399]" aria-hidden="true" />
          <span>{participantCount}</span>
        </button>

        {/* Mobile Waiting Room Drawer Trigger (Tablet only) */}
        {canManageWaitingRoom && (
          <button
            type="button"
            onClick={onOpenMobileWaiting}
            title={`Waiting (${waitingCount})`}
            aria-label={`Waiting room (${waitingCount})`}
            className="hidden sm:inline-flex lg:hidden items-center gap-1 px-2.5 py-1.5 min-w-[40px] min-h-[40px] rounded-lg text-xs font-semibold bg-[#1C1F24] hover:bg-[#2B3038] border border-white/10 text-white transition-colors whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-[#5FA399]"
          >
            <Clock className="w-4 h-4 text-amber-300" aria-hidden="true" />
            <span>{waitingCount}</span>
          </button>
        )}

        {/* Host Room Settings (Desktop & Tablet) */}
        {isHost && (
          <button
            type="button"
            onClick={onOpenRoomSettings}
            title="Host room settings"
            aria-label="Host room settings"
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 lg:px-3 py-1.5 min-w-[40px] min-h-[40px] rounded-lg text-xs font-semibold bg-[#1C1F24] hover:bg-[#2B3038] border border-white/10 text-white transition-colors whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-[#5FA399]"
          >
            <Settings className="w-4 h-4 text-[#5FA399]" aria-hidden="true" />
            <span className="hidden xl:inline">Settings</span>
          </button>
        )}

        {/* Leave Meeting */}
        <button
          type="button"
          data-control="leave-meeting"
          onClick={onRequestLeave}
          title="Leave meeting"
          aria-label="Leave meeting"
          className="inline-flex items-center justify-center gap-1.5 px-2 sm:px-2.5 lg:px-3 py-1.5 min-w-[36px] sm:min-w-[40px] min-h-[40px] rounded-lg text-xs font-semibold bg-white/10 hover:bg-white/15 border border-white/10 text-white transition-colors whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-white/40"
        >
          <LogOut className="w-4 h-4" aria-hidden="true" />
          <span className="hidden lg:inline">Leave</span>
        </button>

        {/* Host End Meeting for All */}
        {isHost && (
          <button
            type="button"
            data-control="end-meeting"
            onClick={onRequestEndMeeting}
            title="End meeting for all participants"
            aria-label="End meeting for all"
            className="inline-flex items-center justify-center gap-1.5 px-2 sm:px-3 py-1.5 min-w-[36px] sm:min-w-[40px] min-h-[40px] rounded-lg text-xs font-semibold bg-[#C24D4D] hover:bg-[#A63D3D] text-white transition-colors whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-[#C24D4D]"
          >
            <PhoneOff className="w-4 h-4" aria-hidden="true" />
            <span className="hidden lg:inline">End<span className="hidden xl:inline"> for All</span></span>
          </button>
        )}
        </div>
      </div>

      <ReactionPicker
        isOpen={isReactionsOpen}
        onClose={onToggleReactions}
        onSelectReaction={onSelectReaction}
        triggerRef={reactionsTriggerRef}
      />
    </footer>
  );
};
