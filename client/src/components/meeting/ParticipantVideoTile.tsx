import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  VideoOff,
  Crown,
  ShieldCheck,
  Volume2,
  WifiLow,
} from 'lucide-react';
import type { AttachableMediaTrack, LiveKitNetworkQuality, ParticipantRole } from '@/types/meeting';
import { getInitialsFromName as getInitials } from '@/lib/utils';
import { attachMaintainVideoPlayback } from '@/utils/videoPlayback';

export interface ParticipantVideoTileProps {
  participantKey: string;
  displayName: string;
  avatarUrl?: string | null;
  role: ParticipantRole;
  isLocal: boolean;
  isConnectedToSfu: boolean;
  isMicEnabled: boolean;
  isCameraEnabled: boolean;
  isSpeaking: boolean;
  connectionQuality?: LiveKitNetworkQuality;
  isVideoPausedByNetwork?: boolean;
  videoTrack: AttachableMediaTrack | null;
  aspectClassName: string;
  compact?: boolean;
}

function getSafeAvatarSrc(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? trimmed : null;
  } catch {
    return null;
  }
}

const ParticipantVideoTileInner: React.FC<ParticipantVideoTileProps> = ({
  participantKey,
  displayName,
  avatarUrl,
  role,
  isLocal,
  isConnectedToSfu,
  isMicEnabled,
  isCameraEnabled,
  isSpeaking,
  connectionQuality,
  isVideoPausedByNetwork = false,
  videoTrack,
  aspectClassName,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [isPortraitStream, setIsPortraitStream] = useState(false);
  const showLiveVideo = Boolean(isCameraEnabled && videoTrack);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !videoTrack || !isCameraEnabled) {
      setIsPortraitStream(false);
      return;
    }

    return attachMaintainVideoPlayback(videoTrack, el);
  }, [videoTrack, isCameraEnabled]);

  const handleVideoDimensionChange = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    const el = e.currentTarget;
    if (el.videoWidth > 0 && el.videoHeight > 0) {
      setIsPortraitStream(el.videoHeight > el.videoWidth);
    }
  };

  const isCompactTile = aspectClassName.includes('h-full');
  const resolvedAspectClassName =
    showLiveVideo && isPortraitStream && !isCompactTile
      ? 'aspect-[3/4] max-w-[260px] max-h-[340px] mx-auto w-full md:max-w-none md:max-h-none md:aspect-video'
      : aspectClassName;

  const roleBadge =
    role === 'host' ? (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-[#2F6F68]/90 text-white">
        <Crown className="w-2.5 h-2.5" aria-hidden="true" />
        <span>Host</span>
      </span>
    ) : role === 'co-host' ? (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-sky-600/85 text-white">
        <ShieldCheck className="w-2.5 h-2.5" aria-hidden="true" />
        <span>Co-Host</span>
      </span>
    ) : null;

  const safeAvatarUrl = getSafeAvatarSrc(avatarUrl);

  return (
    <article
      data-participant-tile={participantKey}
      data-local-tile={isLocal ? 'true' : 'false'}
      data-speaking={isSpeaking ? 'true' : 'false'}
      data-camera-on={showLiveVideo ? 'true' : 'false'}
      data-mic-on={isMicEnabled ? 'true' : 'false'}
      aria-label={`${displayName}${isLocal ? ' (You)' : ''}, microphone ${isMicEnabled ? 'on' : 'muted'}, camera ${showLiveVideo ? 'on' : 'off'}${isSpeaking ? ', speaking' : ''}`}
      className={`relative overflow-hidden rounded-2xl bg-[#181B20] border-2 transition-[border-color,box-shadow] duration-200 select-none ${resolvedAspectClassName} ${
        isSpeaking
          ? 'border-[#5FA399] shadow-[0_0_0_2px_rgba(22,139,131,0.35)]'
          : isLocal
            ? 'border-white/20'
            : 'border-white/10'
      }`}
    >
      {/* Real LiveKit Video Track OR Clean Avatar Fallback (Never Frozen Frame) */}
      {showLiveVideo ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          disablePictureInPicture
          onLoadedMetadata={handleVideoDimensionChange}
          onResize={handleVideoDimensionChange}
          className={`w-full h-full bg-[#111316] ${
            isPortraitStream ? 'object-cover object-top md:object-contain' : 'object-cover'
          } ${isLocal ? '-scale-x-100' : ''}`}
        />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center bg-[#181B20] px-3 text-center">
          {safeAvatarUrl ? (
            <img
              src={safeAvatarUrl}
              alt=""
              className={`w-16 h-16 sm:w-20 sm:h-20 rounded-full object-cover border-2 transition-colors ${
                isSpeaking ? 'border-[#5FA399]' : 'border-white/15'
              }`}
            />
          ) : (
            <div
              className={`w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-[#111316]/90 border-2 text-[#5FA399] font-display font-bold text-lg sm:text-xl flex items-center justify-center transition-colors ${
                isSpeaking ? 'border-[#5FA399]' : 'border-[#5FA399]/45'
              }`}
            >
              {getInitials(displayName)}
            </div>
          )}
          <div className="mt-2.5 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#111316]/70 border border-white/10 text-[11px] text-slate-300">
            <VideoOff className="w-3 h-3 text-slate-400" aria-hidden="true" />
            <span>
              {!isLocal && isVideoPausedByNetwork
                ? 'Audio active (low bandwidth)'
                : isConnectedToSfu
                  ? 'Camera off'
                  : 'Joining media...'}
            </span>
          </div>
        </div>
      )}

      {/* Top Overlay: Active Speaker Indicator + Role + Network Notice */}
      <div className="absolute top-2.5 inset-x-2.5 flex items-center justify-between gap-2 pointer-events-none">
        <div className="flex items-center gap-1.5 min-w-0">
          {roleBadge}
          {!isLocal && isVideoPausedByNetwork && showLiveVideo && (
            <span
              role="status"
              data-video-paused-network="true"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/35 text-amber-100 text-[10px] font-semibold"
            >
              <WifiLow className="w-3 h-3" aria-hidden="true" />
              <span>Saving audio</span>
            </span>
          )}
          {(connectionQuality === 'poor' || connectionQuality === 'lost') && !isVideoPausedByNetwork && (
            <span
              title="Weak network connection"
              aria-label="Weak network connection"
              className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-amber-500/20 border border-amber-400/35 text-amber-200"
            >
              <WifiLow className="w-3 h-3" aria-hidden="true" />
            </span>
          )}
        </div>

        {isSpeaking && (
          <span
            role="status"
            aria-label={`${displayName} is speaking`}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#2F6F68] text-white text-[10px] font-semibold shadow-cly-sm"
          >
            <Volume2 className="w-3 h-3" aria-hidden="true" />
            <span>Speaking</span>
          </span>
        )}
      </div>

      {/* Bottom Overlay: Nameplate + Accessible Non-Color-Only Mic/Camera State */}
      <div className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-[#111316]/90 via-[#111316]/55 to-transparent px-3 pt-6 pb-2.5 flex items-center justify-between gap-2">
        <div className="min-w-0 flex items-center gap-1.5">
          <span className="font-display text-xs sm:text-sm font-semibold text-white truncate">
            {displayName}
          </span>
          {isLocal && (
            <span className="px-1.5 py-0.5 rounded bg-white/15 text-[10px] font-semibold text-[#5FA399] flex-shrink-0">
              You
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-shrink-0">
          {!showLiveVideo && (
            <span
              title="Camera off"
              aria-label="Camera off"
              className="w-6 h-6 rounded-full bg-[#111316]/80 border border-white/15 text-slate-300 inline-flex items-center justify-center"
            >
              <VideoOff className="w-3 h-3" aria-hidden="true" />
            </span>
          )}
          <span
            title={isMicEnabled ? 'Microphone active' : 'Microphone muted'}
            aria-label={isMicEnabled ? 'Microphone active' : 'Microphone muted'}
            className={`w-6 h-6 rounded-full border inline-flex items-center justify-center ${
              isMicEnabled
                ? 'bg-[#2F6F68]/90 border-[#5FA399]/40 text-white'
                : 'bg-[#C24D4D]/90 border-rose-300/35 text-white'
            }`}
          >
            {isMicEnabled ? (
              <Mic className="w-3 h-3" aria-hidden="true" />
            ) : (
              <MicOff className="w-3 h-3" aria-hidden="true" />
            )}
          </span>
        </div>
      </div>
    </article>
  );
};

export const ParticipantVideoTile = React.memo(ParticipantVideoTileInner);
