import {
  AudioPresets,
  ConnectionQuality,
  Room,
  RoomEvent,
  ConnectionState,
  DisconnectReason,
  Track,
  VideoPresets,
  VideoQuality,
} from 'livekit-client';
import { ApiError } from './authApi.ts';
import { getMeetingErrorMessage } from './meetingApi.ts';
import {
  classifyMediaDeviceError,
  detectConstrainedNetwork,
  getAdaptiveMediaPublishProfile,
  getPreferredCameraFrameRate,
  getPreferredCameraResolution,
  isAudioOutputSelectionSupported,
  isScreenShareSupported,
  parseLiveKitUserId,
  type AdaptiveMediaPublishProfile,
} from '../utils/mediaDevices.ts';
import type {
  AttachableMediaTrack,
  LiveKitConnectionSnapshot,
  LiveKitConnectionStatus,
  LiveKitMediaSnapshot,
  LiveKitNetworkQuality,
  LiveKitTokenResponse,
  ParticipantMediaState,
  PreJoinMediaChoice,
  ScreenShareStreamInfo,
} from '@/types/meeting';

export type LiveKitEventListener = (...args: unknown[]) => void;

export interface LiveKitTrackPublicationLike {
  trackSid?: string;
  source?: string;
  kind?: string;
  isMuted?: boolean;
  isSubscribed?: boolean;
  streamState?: Track.StreamState | string;
  setVideoQuality?: (quality: VideoQuality) => void;
  track?: AttachableMediaTrack | null;
}

export interface LiveKitParticipantLike {
  identity: string;
  name?: string;
  isSpeaking?: boolean;
  audioLevel?: number;
  connectionQuality?: ConnectionQuality | string;
  isMicrophoneEnabled?: boolean;
  isCameraEnabled?: boolean;
  isScreenShareEnabled?: boolean;
  trackPublications?: Map<string, LiveKitTrackPublicationLike>;
  getTrackPublication?: (source: Track.Source | string) => LiveKitTrackPublicationLike | undefined;
}

export interface LiveKitLocalParticipantLike extends LiveKitParticipantLike {
  setMicrophoneEnabled?: (
    enabled: boolean,
    captureOptions?: { deviceId?: string }
  ) => Promise<unknown>;
  setCameraEnabled?: (
    enabled: boolean,
    captureOptions?: {
      deviceId?: string;
      resolution?: { width: number; height: number };
      frameRate?: { ideal: number; max: number };
    }
  ) => Promise<unknown>;
  setScreenShareEnabled?: (
    enabled: boolean,
    captureOptions?: { audio?: boolean }
  ) => Promise<unknown>;
}

export interface LiveKitRoomLike {
  state: ConnectionState;
  remoteParticipants: Map<string, LiveKitParticipantLike | unknown>;
  localParticipant?: LiveKitLocalParticipantLike;
  activeSpeakers?: LiveKitParticipantLike[];
  canPlaybackAudio?: boolean;
  connect(
    url: string,
    token: string,
    options?: {
      autoSubscribe?: boolean;
      subscriberAllowPause?: boolean;
      maxRetries?: number;
    }
  ): Promise<void>;
  disconnect(stopTracks?: boolean): Promise<void>;
  startAudio?: () => Promise<void>;
  switchActiveDevice?: (
    kind: 'audioinput' | 'videoinput' | 'audiooutput',
    deviceId: string,
    exact?: boolean
  ) => Promise<boolean | void>;
  on(event: string, listener: LiveKitEventListener): unknown;
  off(event: string, listener: LiveKitEventListener): unknown;
}

export interface LiveKitControllerOptions {
  meetingCode: string;
  fetchToken: (meetingCode: string) => Promise<LiveKitTokenResponse>;
  verifyAuthoritativeState?: () => Promise<boolean>;
  createRoom?: () => LiveKitRoomLike;
  fallbackUrl?: string;
  initialMedia?: PreJoinMediaChoice;
  initialLowBandwidthMode?: boolean;
  speakerHoldMs?: number;
  onStateChange?: (snapshot: LiveKitConnectionSnapshot) => void;
  onMediaChange?: (media: LiveKitMediaSnapshot) => void;
}

export function createInitialLiveKitSnapshot(): LiveKitConnectionSnapshot {
  const initialConstrained = detectConstrainedNetwork();
  return {
    status: 'idle',
    roomName: null,
    participantIdentity: null,
    livekitUrl: null,
    remoteParticipantCount: 0,
    connectedAt: null,
    errorCode: null,
    errorMessage: null,
    attemptId: 0,
    connectionQuality: 'unknown',
    lowBandwidthMode: initialConstrained,
    autoLowBandwidthActive: false,
  };
}

export function createInitialLiveKitMediaSnapshot(
  initialMedia?: PreJoinMediaChoice
): LiveKitMediaSnapshot {
  return {
    localMicEnabled: Boolean(initialMedia?.micEnabled),
    localCameraEnabled: Boolean(initialMedia?.cameraEnabled),
    localScreenShareEnabled: false,
    localMicPublished: false,
    localCameraPublished: false,
    localScreenSharePublished: false,
    isTogglingMic: false,
    isTogglingCamera: false,
    isTogglingScreenShare: false,
    isSwitchingDevice: false,
    micPermission: 'prompt',
    cameraPermission: 'prompt',
    screenSharePermission: 'prompt',
    audioPlaybackBlocked: false,
    activeSpeakerIdentities: [],
    mediaError: null,
    mediaNotice: null,
    screenShareError: null,
    participants: [],
    screenShares: [],
  };
}

export function normalizeConnectionQuality(rawQuality: unknown): LiveKitNetworkQuality {
  if (rawQuality === ConnectionQuality.Excellent || rawQuality === 'excellent') return 'excellent';
  if (rawQuality === ConnectionQuality.Good || rawQuality === 'good') return 'good';
  if (rawQuality === ConnectionQuality.Poor || rawQuality === 'poor') return 'poor';
  if (rawQuality === ConnectionQuality.Lost || rawQuality === 'lost') return 'lost';
  return 'unknown';
}

/**
 * Configures receiver playout & jitter buffering on subscribed remote audio/camera
 * tracks. When the active profile leaves delays `null`, clears any prior clamp so
 * WebRTC native NetEq/VCM dynamically absorbs long-distance (400 km+) WAN jitter
 * without choppy audio or frozen frames.
 */
export function applyAdaptiveReceiverHint(
  track: unknown,
  source?: string,
  profile: AdaptiveMediaPublishProfile = getAdaptiveMediaPublishProfile()
): void {
  if (!track || typeof track !== 'object') return;
  const candidate = track as {
    kind?: string;
    setPlayoutDelay?: (delayInSeconds: number) => void;
    receiver?: RTCRtpReceiver & {
      playoutDelayHint?: number;
      jitterBufferTarget?: number | null;
    };
  };

  if (source === Track.Source.ScreenShare || source === 'screen_share') {
    return;
  }

  const delaySec =
    candidate.kind === 'audio'
      ? profile.audioPlayoutDelaySec
      : candidate.kind === 'video'
        ? profile.videoPlayoutDelaySec
        : undefined;

  if (delaySec === undefined) return;

  try {
    if (delaySec === null) {
      if (candidate.receiver) {
        if ('playoutDelayHint' in candidate.receiver) {
          candidate.receiver.playoutDelayHint = undefined;
        }
        if ('jitterBufferTarget' in candidate.receiver) {
          candidate.receiver.jitterBufferTarget = null;
        }
      }
      return;
    }

    if (typeof candidate.setPlayoutDelay === 'function') {
      candidate.setPlayoutDelay(delaySec);
    }
    if (candidate.receiver && 'jitterBufferTarget' in candidate.receiver) {
      candidate.receiver.jitterBufferTarget = Math.round(delaySec * 1000);
    }
  } catch {
    // Ignore browser-specific receiver hint errors
  }
}

export const applyLowLatencyReceiverHint = applyAdaptiveReceiverHint;

function isAllowedWsUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    const requireSecure =
      typeof window !== 'undefined' && window.location?.protocol === 'https:';
    if (requireSecure) {
      return parsed.protocol === 'wss:';
    }
    return parsed.protocol === 'ws:' || parsed.protocol === 'wss:';
  } catch {
    return false;
  }
}

function classifyConnectError(err: unknown): {
  status: LiveKitConnectionStatus;
  code: string;
  message: string;
} {
  if (err instanceof ApiError) {
    if (
      err.code === 'LIVEKIT_MEETING_ENDED' ||
      err.code === 'MEETING_ENDED' ||
      err.code === 'MEETING_EXPIRED'
    ) {
      return {
        status: 'meeting_ended',
        code: 'LIVEKIT_MEETING_ENDED',
        message: getMeetingErrorMessage('LIVEKIT_MEETING_ENDED', err.message),
      };
    }
    if (
      err.status === 401 ||
      err.status === 403 ||
      err.code === 'LIVEKIT_ACCESS_DENIED' ||
      err.code === 'PARTICIPANT_REMOVED' ||
      err.code === 'MEETING_LOCKED'
    ) {
      return {
        status: 'unauthorized',
        code: err.code || 'LIVEKIT_ACCESS_DENIED',
        message: getMeetingErrorMessage(err.code, err.message),
      };
    }
    if (err.code === 'LIVEKIT_NOT_CONFIGURED' || err.code === 'LIVEKIT_UNAVAILABLE') {
      return {
        status: 'failed',
        code: err.code,
        message: getMeetingErrorMessage(err.code, err.message),
      };
    }
    return {
      status: 'failed',
      code: err.code || 'LIVEKIT_TOKEN_GENERATION_FAILED',
      message: getMeetingErrorMessage(err.code, err.message),
    };
  }

  const rawMsg = err instanceof Error ? err.message : String(err || '');
  const lower = rawMsg.toLowerCase();

  if (
    lower.includes('403') ||
    lower.includes('forbidden') ||
    lower.includes('revoked') ||
    lower.includes('removed from this meeting')
  ) {
    return {
      status: 'unauthorized',
      code: lower.includes('removed') ? 'PARTICIPANT_REMOVED' : 'LIVEKIT_ACCESS_DENIED',
      message: getMeetingErrorMessage(
        lower.includes('removed') ? 'PARTICIPANT_REMOVED' : 'LIVEKIT_ACCESS_DENIED'
      ),
    };
  }

  if (
    lower.includes('invalid token') ||
    lower.includes('expired') ||
    lower.includes('401') ||
    lower.includes('unauthorized')
  ) {
    return {
      status: 'failed',
      code: 'LIVEKIT_INVALID_TOKEN',
      message: getMeetingErrorMessage('LIVEKIT_INVALID_TOKEN'),
    };
  }

  if (lower.includes('room deleted') || lower.includes('meeting ended')) {
    return {
      status: 'meeting_ended',
      code: 'LIVEKIT_MEETING_ENDED',
      message: getMeetingErrorMessage('LIVEKIT_MEETING_ENDED'),
    };
  }

  return {
    status: 'failed',
    code: 'LIVEKIT_CONNECTION_FAILED',
    message: getMeetingErrorMessage('LIVEKIT_CONNECTION_FAILED'),
  };
}

function findTrackPublication(
  participant: LiveKitParticipantLike,
  source: Track.Source | string
): LiveKitTrackPublicationLike | undefined {
  if (typeof participant.getTrackPublication === 'function') {
    const direct = participant.getTrackPublication(source as Track.Source);
    if (direct) return direct;
  }
  if (participant.trackPublications && typeof participant.trackPublications.values === 'function') {
    for (const pub of participant.trackPublications.values()) {
      if (pub.source === source || pub.source === String(source)) return pub;
      if (
        (source === Track.Source.ScreenShare || source === 'screen_share') &&
        (pub.source === Track.Source.ScreenShare || pub.source === 'screen_share')
      ) {
        return pub;
      }
      if (
        (source === Track.Source.ScreenShareAudio || source === 'screen_share_audio') &&
        (pub.source === Track.Source.ScreenShareAudio || pub.source === 'screen_share_audio')
      ) {
        return pub;
      }
      if (
        (source === Track.Source.Camera || source === 'camera') &&
        pub.kind === 'video' &&
        pub.source !== Track.Source.ScreenShare &&
        pub.source !== 'screen_share'
      ) {
        return pub;
      }
      if (
        (source === Track.Source.Microphone || source === 'microphone') &&
        pub.kind === 'audio' &&
        pub.source !== Track.Source.ScreenShareAudio &&
        pub.source !== 'screen_share_audio'
      ) {
        return pub;
      }
    }
  }
  return undefined;
}

/**
 * Single-room LiveKit SFU connection & media track controller (Phases 09–10).
 *
 * Guarantees:
 * - Tokens stay strictly in transient call memory (never persisted to storage).
 * - At most ONE active LiveKit Room instance exists per meeting component tree.
 * - Monotonic attemptId prevents React StrictMode double-mounts or stale async token
 *   resolutions from leaking duplicate connections, tracks, or listeners.
 * - Real local microphone/camera publishing, mute/unmute, device switching, remote
 *   audio/video subscription state, active speaker detection, and browser autoplay handling.
 * - Every RoomEvent listener and local media track is explicitly cleaned up on teardown.
 */
export class LiveKitRoomController {
  private readonly options: LiveKitControllerOptions;
  private readonly speakerHoldMs: number;
  private snapshot: LiveKitConnectionSnapshot = createInitialLiveKitSnapshot();
  private mediaSnapshot: LiveKitMediaSnapshot;
  private activeRoom: LiveKitRoomLike | null = null;
  private boundListeners: Array<{ event: string; handler: LiveKitEventListener }> = [];
  private attemptCounter = 0;
  private isDisposed = false;
  private isTerminal = false;
  private isConnecting = false;

  // Intended local media state & device selections (preserved across safe reconnects)
  private intendedMicEnabled: boolean;
  private intendedCameraEnabled: boolean;
  private activeDeviceIds: Record<'audioinput' | 'videoinput' | 'audiooutput', string>;

  // Long-distance WAN congestion & adaptive quality state
  private manualLowBandwidthMode: boolean | null;
  private autoLowBandwidthActive = false;
  private qualityRecoveryTimer: ReturnType<typeof setTimeout> | null = null;
  private navigatorConnectionCleanup: (() => void) | null = null;
  private readonly participantQualities = new Map<string, LiveKitNetworkQuality>();
  private readonly pausedVideoTrackSids = new Set<string>();
  private readonly pausedVideoParticipantIds = new Set<string>();

  // Serialization guards to prevent duplicate tracks on rapid clicks / reconnect races
  private micTogglePromise: Promise<boolean> | null = null;
  private cameraTogglePromise: Promise<boolean> | null = null;
  private screenShareTogglePromise: Promise<boolean> | null = null;
  private deviceSwitchPromise: Promise<boolean> | null = null;

  // Anti-flicker active-speaker smoothing driven strictly by RoomEvent.ActiveSpeakersChanged
  private readonly smoothedSpeakerIdentities = new Set<string>();
  private readonly speakerReleaseTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(options: LiveKitControllerOptions) {
    this.options = options;
    this.speakerHoldMs = options.speakerHoldMs ?? 350;
    this.intendedMicEnabled = Boolean(options.initialMedia?.micEnabled);
    this.intendedCameraEnabled = Boolean(options.initialMedia?.cameraEnabled);
    this.manualLowBandwidthMode =
      options.initialLowBandwidthMode !== undefined ? options.initialLowBandwidthMode : null;
    this.activeDeviceIds = {
      audioinput: options.initialMedia?.audioInputDeviceId || '',
      videoinput: options.initialMedia?.videoInputDeviceId || '',
      audiooutput: options.initialMedia?.audioOutputDeviceId || '',
    };
    this.snapshot = {
      ...this.snapshot,
      lowBandwidthMode: this.isLowBandwidthActive(),
    };
    this.mediaSnapshot = createInitialLiveKitMediaSnapshot(options.initialMedia);
  }

  public getSnapshot(): LiveKitConnectionSnapshot {
    return { ...this.snapshot };
  }

  public getMediaSnapshot(): LiveKitMediaSnapshot {
    return {
      ...this.mediaSnapshot,
      activeSpeakerIdentities: [...this.mediaSnapshot.activeSpeakerIdentities],
      participants: this.mediaSnapshot.participants.map((p) => ({ ...p })),
      screenShares: this.mediaSnapshot.screenShares.map((s) => ({ ...s })),
    };
  }

  public getActiveRoom(): LiveKitRoomLike | null {
    return this.activeRoom;
  }

  public getSelectedDeviceId(kind: 'audioinput' | 'videoinput' | 'audiooutput'): string {
    return this.activeDeviceIds[kind];
  }

  private updateSnapshot(patch: Partial<LiveKitConnectionSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    this.options.onStateChange?.(this.getSnapshot());
  }

  private areMediaSnapshotsEquivalent(a: LiveKitMediaSnapshot, b: LiveKitMediaSnapshot): boolean {
    if (
      a.localMicEnabled !== b.localMicEnabled ||
      a.localCameraEnabled !== b.localCameraEnabled ||
      a.localScreenShareEnabled !== b.localScreenShareEnabled ||
      a.localMicPublished !== b.localMicPublished ||
      a.localCameraPublished !== b.localCameraPublished ||
      a.localScreenSharePublished !== b.localScreenSharePublished ||
      a.isTogglingMic !== b.isTogglingMic ||
      a.isTogglingCamera !== b.isTogglingCamera ||
      a.isTogglingScreenShare !== b.isTogglingScreenShare ||
      a.isSwitchingDevice !== b.isSwitchingDevice ||
      a.audioPlaybackBlocked !== b.audioPlaybackBlocked ||
      a.mediaError !== b.mediaError ||
      a.mediaNotice !== b.mediaNotice ||
      a.screenShareError !== b.screenShareError ||
      a.activeSpeakerIdentities.length !== b.activeSpeakerIdentities.length ||
      a.participants.length !== b.participants.length ||
      a.screenShares.length !== b.screenShares.length
    ) {
      return false;
    }

    for (let i = 0; i < a.activeSpeakerIdentities.length; i++) {
      if (a.activeSpeakerIdentities[i] !== b.activeSpeakerIdentities[i]) return false;
    }

    for (let i = 0; i < a.participants.length; i++) {
      const pa = a.participants[i];
      const pb = b.participants[i];
      if (
        pa.identity !== pb.identity ||
        pa.userId !== pb.userId ||
        pa.name !== pb.name ||
        pa.isLocal !== pb.isLocal ||
        pa.isSpeaking !== pb.isSpeaking ||
        pa.isMicEnabled !== pb.isMicEnabled ||
        pa.isCameraEnabled !== pb.isCameraEnabled ||
        pa.isScreenSharing !== pb.isScreenSharing ||
        pa.hasAudioTrack !== pb.hasAudioTrack ||
        pa.hasVideoTrack !== pb.hasVideoTrack ||
        pa.connectionQuality !== pb.connectionQuality ||
        pa.isVideoPausedByNetwork !== pb.isVideoPausedByNetwork ||
        pa.videoTrack !== pb.videoTrack ||
        pa.audioTrack !== pb.audioTrack ||
        pa.screenShareTrack !== pb.screenShareTrack ||
        pa.screenShareAudioTrack !== pb.screenShareAudioTrack
      ) {
        return false;
      }
    }

    for (let i = 0; i < a.screenShares.length; i++) {
      const sa = a.screenShares[i];
      const sb = b.screenShares[i];
      if (
        sa.participantIdentity !== sb.participantIdentity ||
        sa.userId !== sb.userId ||
        sa.displayName !== sb.displayName ||
        sa.isLocal !== sb.isLocal ||
        sa.videoTrack !== sb.videoTrack ||
        sa.audioTrack !== sb.audioTrack
      ) {
        return false;
      }
    }

    return true;
  }

  private updateMediaSnapshot(patch: Partial<LiveKitMediaSnapshot>): void {
    const prev = this.mediaSnapshot;
    const next = { ...prev, ...patch };
    if (this.areMediaSnapshotsEquivalent(prev, next)) {
      return;
    }
    this.mediaSnapshot = next;
    this.options.onMediaChange?.(this.getMediaSnapshot());
  }

  public clearMediaFeedback(): void {
    if (this.mediaSnapshot.mediaError || this.mediaSnapshot.mediaNotice) {
      this.updateMediaSnapshot({ mediaError: null, mediaNotice: null });
    }
  }

  private clearSpeakerTimers(): void {
    for (const timer of this.speakerReleaseTimers.values()) {
      clearTimeout(timer);
    }
    this.speakerReleaseTimers.clear();
    this.smoothedSpeakerIdentities.clear();
  }

  private isLowBandwidthActive(): boolean {
    if (this.manualLowBandwidthMode !== null) {
      return this.manualLowBandwidthMode;
    }
    return this.autoLowBandwidthActive || detectConstrainedNetwork();
  }

  private clearNetworkAdaptationState(): void {
    if (this.qualityRecoveryTimer) {
      clearTimeout(this.qualityRecoveryTimer);
      this.qualityRecoveryTimer = null;
    }
    if (this.navigatorConnectionCleanup) {
      this.navigatorConnectionCleanup();
      this.navigatorConnectionCleanup = null;
    }
    this.autoLowBandwidthActive = false;
    this.participantQualities.clear();
    this.pausedVideoTrackSids.clear();
    this.pausedVideoParticipantIds.clear();
  }

  private applyRemotePublicationQuality(
    pub: LiveKitTrackPublicationLike | undefined,
    constrained: boolean
  ): void {
    if (!pub || pub.kind !== 'video' || typeof pub.setVideoQuality !== 'function') {
      return;
    }
    const isScreen = pub.source === Track.Source.ScreenShare || pub.source === 'screen_share';
    try {
      pub.setVideoQuality(
        constrained
          ? isScreen
            ? VideoQuality.MEDIUM
            : VideoQuality.LOW
          : VideoQuality.HIGH
      );
    } catch {
      // Ignore mocked or unsubscribed publication quality errors
    }
  }

  private applyBandwidthPolicyToRoom(room: LiveKitRoomLike | null, attemptId: number): void {
    if (this.isDisposed || attemptId !== this.attemptCounter || this.activeRoom !== room || !room) {
      return;
    }

    const constrained = this.isLowBandwidthActive();
    const profile = getAdaptiveMediaPublishProfile({ constrained });

    // 1. Scale subscribed remote video streams cleanly (keeps Opus voice flowing cleanly)
    if (room.remoteParticipants && typeof room.remoteParticipants.values === 'function') {
      for (const rawRemote of room.remoteParticipants.values()) {
        const remote = rawRemote as LiveKitParticipantLike | null;
        if (!remote?.trackPublications || typeof remote.trackPublications.values !== 'function') {
          continue;
        }
        for (const pub of remote.trackPublications.values()) {
          this.applyRemotePublicationQuality(pub, constrained);
        }
      }
    }

    // 2. Non-disruptively adapt active local camera capture & sender encoding ceiling
    if (room.localParticipant) {
      const camPub = findTrackPublication(room.localParticipant, Track.Source.Camera);
      const camTrack = camPub?.track as
        | (AttachableMediaTrack & {
            mediaStreamTrack?: MediaStreamTrack;
            sender?: RTCRtpSender;
          })
        | null
        | undefined;

      if (camTrack?.mediaStreamTrack && typeof camTrack.mediaStreamTrack.applyConstraints === 'function') {
        try {
          void camTrack.mediaStreamTrack
            .applyConstraints({
              width: { ideal: profile.cameraResolution.width },
              height: { ideal: profile.cameraResolution.height },
              frameRate: profile.cameraFrameRate,
            })
            .catch(() => undefined);
        } catch {
          // Ignore hardware constraint adjustment errors
        }
      }

      if (camTrack?.sender && typeof camTrack.sender.getParameters === 'function') {
        try {
          const params = camTrack.sender.getParameters();
          if (params && Array.isArray(params.encodings) && params.encodings.length > 0) {
            const topEncoding = params.encodings[params.encodings.length - 1];
            if (topEncoding) {
              topEncoding.maxBitrate = profile.videoEncoding.maxBitrate;
              topEncoding.maxFramerate = profile.videoEncoding.maxFramerate;
              void camTrack.sender.setParameters(params).catch(() => undefined);
            }
          }
        } catch {
          // Ignore browser-specific RTCRtpSender parameter limitations
        }
      }
    }
  }

  /**
   * Manually toggles (true/false) or resets to automatic (null) low-bandwidth Data Saver mode.
   * Dynamically scales subscribed video layers + local camera uplink headroom without dropping audio.
   */
  public setLowBandwidthMode(mode: boolean | null): boolean {
    this.manualLowBandwidthMode = mode;
    if (mode !== null && this.qualityRecoveryTimer) {
      clearTimeout(this.qualityRecoveryTimer);
      this.qualityRecoveryTimer = null;
    }
    if (mode === false) {
      this.autoLowBandwidthActive = false;
    }

    const active = this.isLowBandwidthActive();
    this.updateSnapshot({
      lowBandwidthMode: active,
      autoLowBandwidthActive: this.autoLowBandwidthActive,
    });

    if (this.activeRoom) {
      this.applyBandwidthPolicyToRoom(this.activeRoom, this.attemptCounter);
    }
    return active;
  }

  private detachListeners(room: LiveKitRoomLike | null): void {
    if (!room) return;
    for (const { event, handler } of this.boundListeners) {
      try {
        room.off(event, handler);
      } catch {
        // ignore listener cleanup errors
      }
    }
    this.boundListeners = [];
  }

  private stopLocalRoomTracks(room: LiveKitRoomLike | null): void {
    const local = room?.localParticipant;
    if (!local?.trackPublications) return;
    for (const pub of local.trackPublications.values()) {
      try {
        pub.track?.stop?.();
      } catch {
        // ignore track stop errors during teardown
      }
      try {
        const mediaStreamTrack = (
          pub.track as unknown as { mediaStreamTrack?: MediaStreamTrack } | undefined
        )?.mediaStreamTrack;
        if (mediaStreamTrack && mediaStreamTrack.readyState !== 'ended') {
          mediaStreamTrack.stop();
        }
      } catch {
        // ignore native MediaStreamTrack stop errors during teardown
      }
    }
  }

  private async cleanupActiveRoom(): Promise<void> {
    const room = this.activeRoom;
    this.activeRoom = null;
    this.clearSpeakerTimers();
    this.clearNetworkAdaptationState();
    if (!room) return;
    this.detachListeners(room);
    this.stopLocalRoomTracks(room);
    try {
      await room.disconnect(true);
    } catch {
      // ignore disconnect errors during teardown
    }
    if (!this.isDisposed) {
      this.updateSnapshot({
        connectionQuality: 'unknown',
        lowBandwidthMode: this.isLowBandwidthActive(),
        autoLowBandwidthActive: false,
      });
      this.updateMediaSnapshot({
        localMicPublished: false,
        localCameraPublished: false,
        localScreenSharePublished: false,
        localScreenShareEnabled: false,
        isTogglingMic: false,
        isTogglingCamera: false,
        isTogglingScreenShare: false,
        isSwitchingDevice: false,
        audioPlaybackBlocked: false,
        activeSpeakerIdentities: [],
        participants: [],
        screenShares: [],
      });
    }
  }

  private buildParticipantState(
    participant: LiveKitParticipantLike,
    isLocal: boolean
  ): ParticipantMediaState {
    const camPub = findTrackPublication(participant, Track.Source.Camera);
    const micPub = findTrackPublication(participant, Track.Source.Microphone);
    const screenPub = findTrackPublication(participant, Track.Source.ScreenShare);
    const screenAudioPub = findTrackPublication(participant, Track.Source.ScreenShareAudio);

    const rawVideoTrack =
      camPub && camPub.track && !camPub.isMuted && (isLocal || camPub.isSubscribed !== false)
        ? camPub.track
        : null;

    const rawAudioTrack =
      micPub && micPub.track && (isLocal || micPub.isSubscribed !== false) ? micPub.track : null;

    const rawScreenTrack =
      screenPub && screenPub.track && !screenPub.isMuted && (isLocal || screenPub.isSubscribed !== false)
        ? screenPub.track
        : null;

    const rawScreenAudioTrack =
      screenAudioPub && screenAudioPub.track && (isLocal || screenAudioPub.isSubscribed !== false)
        ? screenAudioPub.track
        : null;

    const isCameraEnabled = isLocal
      ? Boolean(rawVideoTrack) && participant.isCameraEnabled !== false
      : Boolean(rawVideoTrack);

    const isMicEnabled = isLocal
      ? Boolean(micPub && micPub.track && !micPub.isMuted && participant.isMicrophoneEnabled !== false)
      : Boolean(
          micPub &&
            !micPub.isMuted &&
            (Boolean(micPub.track) || Boolean(micPub.trackSid) || participant.isMicrophoneEnabled)
        );

    const isScreenSharing = Boolean(rawScreenTrack) || (isLocal && participant.isScreenShareEnabled === true);

    const isSpeaking = this.smoothedSpeakerIdentities.has(participant.identity);
    const connectionQuality =
      this.participantQualities.get(participant.identity) ??
      (participant.connectionQuality
        ? normalizeConnectionQuality(participant.connectionQuality)
        : undefined);
    const isVideoPausedByNetwork =
      !isLocal &&
      Boolean(camPub) &&
      !camPub?.isMuted &&
      (camPub?.streamState === Track.StreamState.Paused ||
        camPub?.streamState === 'paused' ||
        (camPub?.trackSid ? this.pausedVideoTrackSids.has(camPub.trackSid) : false) ||
        this.pausedVideoParticipantIds.has(participant.identity));

    return {
      identity: participant.identity,
      userId: parseLiveKitUserId(participant.identity),
      name: participant.name || participant.identity,
      isLocal,
      isSpeaking,
      audioLevel: typeof participant.audioLevel === 'number' ? participant.audioLevel : 0,
      isMicEnabled,
      isCameraEnabled,
      isScreenSharing,
      hasAudioTrack: Boolean(rawAudioTrack),
      hasVideoTrack: Boolean(rawVideoTrack),
      ...(connectionQuality ? { connectionQuality } : {}),
      ...(isVideoPausedByNetwork ? { isVideoPausedByNetwork: true } : {}),
      videoTrack: isCameraEnabled ? rawVideoTrack : null,
      audioTrack: rawAudioTrack,
      screenShareTrack: rawScreenTrack,
      screenShareAudioTrack: rawScreenAudioTrack,
    };
  }

  private syncMediaFromRoom(room: LiveKitRoomLike | null, attemptId: number): void {
    if (this.isDisposed || attemptId !== this.attemptCounter || this.activeRoom !== room || !room) {
      return;
    }

    const participants: ParticipantMediaState[] = [];
    const screenShares: ScreenShareStreamInfo[] = [];
    let localMicPublished = false;
    let localCameraPublished = false;
    let localScreenSharePublished = false;
    let localMicEnabled = this.intendedMicEnabled;
    let localCameraEnabled = this.intendedCameraEnabled;
    let localScreenShareEnabled = false;

    if (room.localParticipant && room.localParticipant.identity) {
      const localState = this.buildParticipantState(room.localParticipant, true);
      participants.push(localState);
      const micPub = findTrackPublication(room.localParticipant, Track.Source.Microphone);
      const camPub = findTrackPublication(room.localParticipant, Track.Source.Camera);
      const screenPub = findTrackPublication(room.localParticipant, Track.Source.ScreenShare);
      localMicPublished = Boolean(micPub?.track);
      localCameraPublished = Boolean(camPub?.track);
      localScreenSharePublished = Boolean(screenPub?.track);
      localMicEnabled = localState.isMicEnabled;
      localCameraEnabled = localState.isCameraEnabled;
      localScreenShareEnabled = localState.isScreenSharing;

      if (localState.screenShareTrack) {
        screenShares.push({
          participantIdentity: localState.identity,
          userId: localState.userId,
          displayName: localState.name || 'You',
          isLocal: true,
          videoTrack: localState.screenShareTrack,
          audioTrack: localState.screenShareAudioTrack,
        });
      }
    }

    if (room.remoteParticipants && typeof room.remoteParticipants.values === 'function') {
      for (const rawRemote of room.remoteParticipants.values()) {
        const remote = rawRemote as LiveKitParticipantLike | null;
        if (!remote || typeof remote.identity !== 'string' || !remote.identity) continue;
        const remoteState = this.buildParticipantState(remote, false);
        participants.push(remoteState);
        if (remoteState.screenShareTrack) {
          screenShares.push({
            participantIdentity: remoteState.identity,
            userId: remoteState.userId,
            displayName: remoteState.name,
            isLocal: false,
            videoTrack: remoteState.screenShareTrack,
            audioTrack: remoteState.screenShareAudioTrack,
          });
        }
      }
    }

    const remoteCount = room.remoteParticipants?.size ?? 0;
    if (remoteCount !== this.snapshot.remoteParticipantCount) {
      this.updateSnapshot({ remoteParticipantCount: remoteCount });
    }

    this.updateMediaSnapshot({
      localMicEnabled,
      localCameraEnabled,
      localScreenShareEnabled,
      localMicPublished,
      localCameraPublished,
      localScreenSharePublished,
      audioPlaybackBlocked: room.canPlaybackAudio === false,
      activeSpeakerIdentities: Array.from(this.smoothedSpeakerIdentities),
      participants,
      screenShares,
    });
  }

  private handleActiveSpeakersChanged(
    room: LiveKitRoomLike,
    attemptId: number,
    speakersRaw: unknown
  ): void {
    if (this.isDisposed || attemptId !== this.attemptCounter || this.activeRoom !== room) return;

    const currentSet = new Set<string>();
    if (Array.isArray(speakersRaw)) {
      for (const s of speakersRaw) {
        const id = (s as { identity?: unknown })?.identity;
        if (typeof id === 'string' && id) {
          currentSet.add(id);
        }
      }
    }

    // Immediate highlight activation for newly active speakers
    for (const id of currentSet) {
      const existingTimer = this.speakerReleaseTimers.get(id);
      if (existingTimer) {
        clearTimeout(existingTimer);
        this.speakerReleaseTimers.delete(id);
      }
      this.smoothedSpeakerIdentities.add(id);
    }

    // Smooth debounced release to prevent flickering between syllables
    for (const id of Array.from(this.smoothedSpeakerIdentities)) {
      if (currentSet.has(id)) continue;
      if (this.speakerHoldMs <= 0) {
        this.smoothedSpeakerIdentities.delete(id);
      } else if (!this.speakerReleaseTimers.has(id)) {
        const timer = setTimeout(() => {
          this.speakerReleaseTimers.delete(id);
          if (this.isDisposed || attemptId !== this.attemptCounter || this.activeRoom !== room) {
            return;
          }
          this.smoothedSpeakerIdentities.delete(id);
          this.syncMediaFromRoom(room, attemptId);
        }, this.speakerHoldMs);
        this.speakerReleaseTimers.set(id, timer);
      }
    }

    this.syncMediaFromRoom(room, attemptId);
  }

  private attachRoomListeners(room: LiveKitRoomLike, attemptId: number): void {
    const bind = (event: string, handler: LiveKitEventListener) => {
      room.on(event, handler);
      this.boundListeners.push({ event, handler });
    };

    const sync = () => {
      this.syncMediaFromRoom(room, attemptId);
    };

    bind(RoomEvent.ConnectionStateChanged, (rawState: unknown) => {
      const state = rawState as ConnectionState;
      if (this.isDisposed || attemptId !== this.attemptCounter || this.activeRoom !== room) return;
      if (state === ConnectionState.Connected) {
        this.updateSnapshot({
          status: 'connected',
          remoteParticipantCount: room.remoteParticipants?.size ?? 0,
          connectedAt: this.snapshot.connectedAt || new Date().toISOString(),
          errorCode: null,
          errorMessage: null,
        });
        sync();
      } else if (
        state === ConnectionState.Reconnecting ||
        state === ConnectionState.SignalReconnecting
      ) {
        this.updateSnapshot({
          status: 'reconnecting',
          errorCode: null,
          errorMessage: 'Connection interrupted. LiveKit is reconnecting...',
        });
      }
    });

    bind(RoomEvent.Reconnecting, () => {
      if (this.isDisposed || attemptId !== this.attemptCounter || this.activeRoom !== room) return;
      this.updateSnapshot({
        status: 'reconnecting',
        errorCode: null,
        errorMessage: 'Network interruption detected. Attempting LiveKit reconnect...',
      });
    });

    bind(RoomEvent.Reconnected, () => {
      if (this.isDisposed || attemptId !== this.attemptCounter || this.activeRoom !== room) return;
      this.updateSnapshot({
        status: 'connected',
        remoteParticipantCount: room.remoteParticipants?.size ?? 0,
        errorCode: null,
        errorMessage: null,
      });
      sync();
      void this.reconcileLocalMediaOnReconnect(room, attemptId);
    });

    bind(RoomEvent.ParticipantConnected, sync);
    bind(RoomEvent.ParticipantDisconnected, (participantRaw?: unknown) => {
      const pId = (participantRaw as { identity?: string } | undefined)?.identity;
      if (pId) {
        const timer = this.speakerReleaseTimers.get(pId);
        if (timer) {
          clearTimeout(timer);
          this.speakerReleaseTimers.delete(pId);
        }
        this.smoothedSpeakerIdentities.delete(pId);
      }
      sync();
    });

    bind(RoomEvent.TrackPublished, sync);
    bind(RoomEvent.TrackUnpublished, sync);
    bind(RoomEvent.TrackSubscribed, (trackRaw?: unknown, publicationRaw?: unknown) => {
      const pub = publicationRaw as LiveKitTrackPublicationLike | undefined;
      const constrained = this.isLowBandwidthActive();
      applyAdaptiveReceiverHint(
        trackRaw,
        pub?.source,
        getAdaptiveMediaPublishProfile({ constrained })
      );
      if (constrained) {
        this.applyRemotePublicationQuality(pub, true);
      }
      sync();
    });
    bind(RoomEvent.TrackUnsubscribed, (_trackRaw?: unknown, publicationRaw?: unknown) => {
      const pub = publicationRaw as LiveKitTrackPublicationLike | undefined;
      if (pub?.trackSid) {
        this.pausedVideoTrackSids.delete(pub.trackSid);
      }
      sync();
    });
    bind(RoomEvent.TrackMuted, sync);
    bind(RoomEvent.TrackUnmuted, sync);
    bind(RoomEvent.LocalTrackPublished, () => {
      if (this.isLowBandwidthActive()) {
        this.applyBandwidthPolicyToRoom(room, attemptId);
      }
      sync();
    });
    bind(RoomEvent.LocalTrackUnpublished, sync);

    bind(RoomEvent.ConnectionQualityChanged, (rawQuality: unknown, participantRaw?: unknown) => {
      if (this.isDisposed || attemptId !== this.attemptCounter || this.activeRoom !== room) return;
      const participant = participantRaw as LiveKitParticipantLike | undefined;
      const quality = normalizeConnectionQuality(rawQuality);
      if (participant?.identity) {
        this.participantQualities.set(participant.identity, quality);
      }

      const isLocalParticipant =
        !participant ||
        participant === room.localParticipant ||
        (room.localParticipant?.identity !== undefined &&
          participant.identity === room.localParticipant.identity);

      if (isLocalParticipant) {
        if (quality === 'poor' || quality === 'lost') {
          if (this.qualityRecoveryTimer) {
            clearTimeout(this.qualityRecoveryTimer);
            this.qualityRecoveryTimer = null;
          }
          if (!this.autoLowBandwidthActive) {
            this.autoLowBandwidthActive = true;
            this.applyBandwidthPolicyToRoom(room, attemptId);
          }
        } else if (quality === 'good' || quality === 'excellent') {
          if (this.autoLowBandwidthActive && !this.qualityRecoveryTimer) {
            this.qualityRecoveryTimer = setTimeout(() => {
              this.qualityRecoveryTimer = null;
              if (this.isDisposed || attemptId !== this.attemptCounter || this.activeRoom !== room) {
                return;
              }
              this.autoLowBandwidthActive = false;
              this.applyBandwidthPolicyToRoom(room, attemptId);
              this.updateSnapshot({
                lowBandwidthMode: this.isLowBandwidthActive(),
                autoLowBandwidthActive: false,
              });
            }, 6_000);
          }
        }

        this.updateSnapshot({
          connectionQuality: quality,
          lowBandwidthMode: this.isLowBandwidthActive(),
          autoLowBandwidthActive: this.autoLowBandwidthActive,
        });
      }

      sync();
    });

    bind(
      RoomEvent.TrackStreamStateChanged,
      (publicationRaw: unknown, streamStateRaw: unknown, participantRaw?: unknown) => {
        if (this.isDisposed || attemptId !== this.attemptCounter || this.activeRoom !== room) return;
        const pub = publicationRaw as LiveKitTrackPublicationLike | undefined;
        const participant = participantRaw as LiveKitParticipantLike | undefined;
        const isPaused =
          streamStateRaw === Track.StreamState.Paused || streamStateRaw === 'paused';
        const isCameraVideo =
          pub?.kind === 'video' &&
          pub.source !== Track.Source.ScreenShare &&
          pub.source !== 'screen_share';

        if (isCameraVideo) {
          if (pub.trackSid) {
            if (isPaused) {
              this.pausedVideoTrackSids.add(pub.trackSid);
            } else {
              this.pausedVideoTrackSids.delete(pub.trackSid);
            }
          } else if (participant?.identity) {
            if (isPaused) {
              this.pausedVideoParticipantIds.add(participant.identity);
            } else {
              this.pausedVideoParticipantIds.delete(participant.identity);
            }
          }
        }
        sync();
      }
    );

    bind(RoomEvent.ActiveSpeakersChanged, (speakersRaw: unknown) => {
      this.handleActiveSpeakersChanged(room, attemptId, speakersRaw);
    });

    bind(RoomEvent.AudioPlaybackStatusChanged, () => {
      if (this.isDisposed || attemptId !== this.attemptCounter || this.activeRoom !== room) return;
      this.updateMediaSnapshot({
        audioPlaybackBlocked: room.canPlaybackAudio === false,
      });
    });

    bind(RoomEvent.TrackSubscriptionFailed, (_trackSid: unknown, participantRaw?: unknown) => {
      if (this.isDisposed || attemptId !== this.attemptCounter || this.activeRoom !== room) return;
      const pName =
        (participantRaw as { name?: string; identity?: string } | undefined)?.name ||
        'a participant';
      this.updateMediaSnapshot({
        mediaError: `Unable to subscribe to media from ${pName}. Reconnection will retry automatically.`,
      });
    });

    bind(RoomEvent.MediaDevicesError, (err: unknown) => {
      if (this.isDisposed || attemptId !== this.attemptCounter || this.activeRoom !== room) return;
      const classified = classifyMediaDeviceError(err, 'camera');
      this.updateMediaSnapshot({
        mediaError: classified.message,
      });
    });

    bind(RoomEvent.Disconnected, (rawReason?: unknown) => {
      const reason = rawReason as DisconnectReason | undefined;
      if (this.isDisposed || attemptId !== this.attemptCounter) return;
      this.clearSpeakerTimers();
      this.clearNetworkAdaptationState();
      if (this.activeRoom === room) {
        this.detachListeners(room);
        this.stopLocalRoomTracks(room);
        this.activeRoom = null;
      }

      this.updateMediaSnapshot({
        localMicPublished: false,
        localCameraPublished: false,
        localScreenSharePublished: false,
        localScreenShareEnabled: false,
        isTogglingMic: false,
        isTogglingCamera: false,
        isTogglingScreenShare: false,
        isSwitchingDevice: false,
        audioPlaybackBlocked: false,
        activeSpeakerIdentities: [],
        participants: [],
        screenShares: [],
      });

      if (reason === DisconnectReason.ROOM_DELETED || reason === DisconnectReason.ROOM_CLOSED) {
        this.isTerminal = true;
        this.updateSnapshot({
          status: 'meeting_ended',
          remoteParticipantCount: 0,
          errorCode: 'LIVEKIT_MEETING_ENDED',
          errorMessage: getMeetingErrorMessage('LIVEKIT_MEETING_ENDED'),
        });
        return;
      }

      if (reason === DisconnectReason.PARTICIPANT_REMOVED) {
        this.isTerminal = true;
        this.updateSnapshot({
          status: 'unauthorized',
          remoteParticipantCount: 0,
          errorCode: 'PARTICIPANT_REMOVED',
          errorMessage: getMeetingErrorMessage('PARTICIPANT_REMOVED'),
        });
        return;
      }

      if (this.isTerminal) return;

      if (reason === DisconnectReason.DUPLICATE_IDENTITY) {
        this.updateSnapshot({
          status: 'disconnected',
          remoteParticipantCount: 0,
          errorCode: 'LIVEKIT_DUPLICATE_SESSION',
          errorMessage: 'Disconnected because you joined this meeting from another tab or device.',
        });
        return;
      }

      const isClientInitiated = reason === DisconnectReason.CLIENT_INITIATED;
      this.updateSnapshot({
        status: 'disconnected',
        remoteParticipantCount: 0,
        errorCode: isClientInitiated ? null : 'LIVEKIT_CONNECTION_FAILED',
        errorMessage: isClientInitiated
          ? 'Disconnected from LiveKit media room.'
          : 'LiveKit connection was interrupted. Click Reconnect to verify room state and rejoin.',
      });
    });
  }

  private async applyInitialMediaAfterConnect(
    room: LiveKitRoomLike,
    attemptId: number
  ): Promise<void> {
    if (this.isDisposed || this.isTerminal || attemptId !== this.attemptCounter || this.activeRoom !== room) {
      return;
    }

    if (
      this.activeDeviceIds.audiooutput &&
      isAudioOutputSelectionSupported() &&
      typeof room.switchActiveDevice === 'function'
    ) {
      try {
        await room.switchActiveDevice('audiooutput', this.activeDeviceIds.audiooutput);
      } catch {
        // Non-fatal: continue with default system audio output
      }
    }

    const initialPublishes: Array<Promise<unknown>> = [];
    if (this.intendedMicEnabled) {
      initialPublishes.push(
        this.setMicrophoneEnabled(true, this.activeDeviceIds.audioinput || undefined)
      );
    }
    if (this.intendedCameraEnabled) {
      initialPublishes.push(
        this.setCameraEnabled(true, this.activeDeviceIds.videoinput || undefined)
      );
    }
    if (initialPublishes.length > 0) {
      await Promise.all(initialPublishes);
    }
    if (this.isDisposed || this.isTerminal || attemptId !== this.attemptCounter || this.activeRoom !== room) {
      return;
    }

    this.syncMediaFromRoom(room, attemptId);
  }

  private async reconcileLocalMediaOnReconnect(
    room: LiveKitRoomLike,
    attemptId: number
  ): Promise<void> {
    if (
      this.isDisposed ||
      this.isTerminal ||
      attemptId !== this.attemptCounter ||
      this.activeRoom !== room ||
      !room.localParticipant
    ) {
      return;
    }

    // Only republish if the user intended the track on AND no active track is currently published
    const reconnectPublishes: Array<Promise<unknown>> = [];
    const micPub = findTrackPublication(room.localParticipant, Track.Source.Microphone);
    if (this.intendedMicEnabled && (!micPub?.track || micPub.isMuted)) {
      reconnectPublishes.push(
        this.setMicrophoneEnabled(true, this.activeDeviceIds.audioinput || undefined)
      );
    }

    const camPub = findTrackPublication(room.localParticipant, Track.Source.Camera);
    if (this.intendedCameraEnabled && (!camPub?.track || camPub.isMuted)) {
      reconnectPublishes.push(
        this.setCameraEnabled(true, this.activeDeviceIds.videoinput || undefined)
      );
    }

    if (reconnectPublishes.length > 0) {
      await Promise.all(reconnectPublishes);
    }
  }

  /**
   * Enables or disables the local microphone via LiveKit's real LocalParticipant API.
   * Serialized against concurrent toggles so rapid clicks never publish duplicate tracks.
   */
  public async setMicrophoneEnabled(enabled: boolean, deviceId?: string): Promise<boolean> {
    if (this.micTogglePromise) {
      await this.micTogglePromise.catch(() => false);
    }

    const run = async (): Promise<boolean> => {
      const room = this.activeRoom;
      const attemptId = this.attemptCounter;

      if (this.isDisposed || this.isTerminal || !room || this.snapshot.status !== 'connected') {
        this.intendedMicEnabled = enabled;
        this.updateMediaSnapshot({ localMicEnabled: enabled });
        return false;
      }

      if (!room.localParticipant?.setMicrophoneEnabled) {
        return false;
      }

      this.updateMediaSnapshot({ isTogglingMic: true, mediaError: null });
      if (room.canPlaybackAudio === false && typeof room.startAudio === 'function') {
        void room.startAudio().catch(() => undefined);
      }
      const targetDeviceId = deviceId ?? (this.activeDeviceIds.audioinput || undefined);

      try {
        await room.localParticipant.setMicrophoneEnabled(
          enabled,
          enabled && targetDeviceId ? { deviceId: targetDeviceId } : undefined
        );
        if (this.isDisposed || attemptId !== this.attemptCounter || this.activeRoom !== room) {
          this.stopLocalRoomTracks(room);
          return false;
        }
        this.intendedMicEnabled = enabled;
        if (targetDeviceId) {
          this.activeDeviceIds.audioinput = targetDeviceId;
        }
        this.updateMediaSnapshot({
          localMicEnabled: enabled,
          isTogglingMic: false,
          ...(enabled ? { micPermission: 'granted' as const } : {}),
        });
        this.syncMediaFromRoom(room, attemptId);
        return true;
      } catch (err) {
        if (this.isDisposed || attemptId !== this.attemptCounter) return false;
        const classified = classifyMediaDeviceError(err, 'microphone');
        this.intendedMicEnabled = false;
        this.updateMediaSnapshot({
          localMicEnabled: false,
          isTogglingMic: false,
          micPermission: classified.permission,
          mediaError: classified.message,
        });
        this.syncMediaFromRoom(room, attemptId);
        return false;
      }
    };

    const p = run().finally(() => {
      if (this.micTogglePromise === p) {
        this.micTogglePromise = null;
      }
    });
    this.micTogglePromise = p;
    return p;
  }

  /**
   * Enables or disables the local camera via LiveKit's real LocalParticipant API.
   * Turning off actually stops camera capture & transmission (no frozen frames).
   */
  public async setCameraEnabled(enabled: boolean, deviceId?: string): Promise<boolean> {
    if (this.cameraTogglePromise) {
      await this.cameraTogglePromise.catch(() => false);
    }

    const run = async (): Promise<boolean> => {
      const room = this.activeRoom;
      const attemptId = this.attemptCounter;

      if (this.isDisposed || this.isTerminal || !room || this.snapshot.status !== 'connected') {
        this.intendedCameraEnabled = enabled;
        this.updateMediaSnapshot({ localCameraEnabled: enabled });
        return false;
      }

      if (!room.localParticipant?.setCameraEnabled) {
        return false;
      }

      this.updateMediaSnapshot({ isTogglingCamera: true, mediaError: null });
      if (room.canPlaybackAudio === false && typeof room.startAudio === 'function') {
        void room.startAudio().catch(() => undefined);
      }
      const targetDeviceId = deviceId ?? (this.activeDeviceIds.videoinput || undefined);

      const constrained = this.isLowBandwidthActive();
      try {
        await room.localParticipant.setCameraEnabled(
          enabled,
          enabled
            ? {
                ...(targetDeviceId ? { deviceId: targetDeviceId } : {}),
                resolution: getPreferredCameraResolution(undefined, constrained),
                frameRate: getPreferredCameraFrameRate(undefined, constrained),
              }
            : undefined
        );
        if (this.isDisposed || attemptId !== this.attemptCounter || this.activeRoom !== room) {
          this.stopLocalRoomTracks(room);
          return false;
        }
        this.intendedCameraEnabled = enabled;
        if (targetDeviceId) {
          this.activeDeviceIds.videoinput = targetDeviceId;
        }
        this.updateMediaSnapshot({
          localCameraEnabled: enabled,
          isTogglingCamera: false,
          ...(enabled ? { cameraPermission: 'granted' as const } : {}),
        });
        this.syncMediaFromRoom(room, attemptId);
        return true;
      } catch (err) {
        if (this.isDisposed || attemptId !== this.attemptCounter) return false;
        const classified = classifyMediaDeviceError(err, 'camera');
        this.intendedCameraEnabled = false;
        this.updateMediaSnapshot({
          localCameraEnabled: false,
          isTogglingCamera: false,
          cameraPermission: classified.permission,
          mediaError: classified.message,
        });
        this.syncMediaFromRoom(room, attemptId);
        return false;
      }
    };

    const p = run().finally(() => {
      if (this.cameraTogglePromise === p) {
        this.cameraTogglePromise = null;
      }
    });
    this.cameraTogglePromise = p;
    return p;
  }

  /**
   * Enables or disables screen sharing via LiveKit's real LocalParticipant API.
   * Serialized against concurrent toggles so rapid clicks never publish duplicate tracks.
   * Preserves camera and microphone tracks completely independently.
   * Handles user cancellation, permission denial, unsupported environments, and native browser track stop.
   */
  public async setScreenShareEnabled(
    enabled: boolean,
    options?: { audio?: boolean }
  ): Promise<boolean> {
    if (this.screenShareTogglePromise) {
      await this.screenShareTogglePromise.catch(() => false);
    }

    const run = async (): Promise<boolean> => {
      const room = this.activeRoom;
      const attemptId = this.attemptCounter;

      if (this.isDisposed || this.isTerminal || !room || this.snapshot.status !== 'connected') {
        this.updateMediaSnapshot({
          localScreenShareEnabled: enabled,
          isTogglingScreenShare: false,
        });
        return false;
      }

      if (!room.localParticipant?.setScreenShareEnabled) {
        this.updateMediaSnapshot({
          localScreenShareEnabled: false,
          isTogglingScreenShare: false,
          screenSharePermission: 'unavailable',
          screenShareError: 'Screen sharing is not supported by your current browser environment.',
        });
        return false;
      }

      if (enabled && typeof window !== 'undefined' && !isScreenShareSupported()) {
        this.updateMediaSnapshot({
          localScreenShareEnabled: false,
          isTogglingScreenShare: false,
          screenSharePermission: 'unavailable',
          screenShareError: 'Screen sharing is not supported by your current browser environment.',
        });
        return false;
      }

      this.updateMediaSnapshot({ isTogglingScreenShare: true, screenShareError: null });

      try {
        await room.localParticipant.setScreenShareEnabled(
          enabled,
          enabled ? { audio: options?.audio ?? true } : undefined
        );

        if (this.isDisposed || attemptId !== this.attemptCounter || this.activeRoom !== room) {
          this.stopLocalRoomTracks(room);
          return false;
        }

        // Attach listener for native browser stop-sharing event
        if (enabled) {
          const screenPub = findTrackPublication(room.localParticipant, Track.Source.ScreenShare);
          const rawTrack = screenPub?.track;
          if (rawTrack) {
            const mediaStreamTrack = (rawTrack as unknown as { mediaStreamTrack?: MediaStreamTrack })
              ?.mediaStreamTrack;
            if (mediaStreamTrack && typeof mediaStreamTrack.addEventListener === 'function') {
              const onNativeEnded = () => {
                mediaStreamTrack.removeEventListener('ended', onNativeEnded);
                void this.setScreenShareEnabled(false);
              };
              mediaStreamTrack.addEventListener('ended', onNativeEnded);
            }
          }
        }

        this.updateMediaSnapshot({
          localScreenShareEnabled: enabled,
          isTogglingScreenShare: false,
          ...(enabled ? { screenSharePermission: 'granted' as const } : {}),
        });

        this.syncMediaFromRoom(room, attemptId);
        return true;
      } catch (err) {
        if (this.isDisposed || attemptId !== this.attemptCounter) return false;
        const classified = classifyMediaDeviceError(err, 'screen');
        this.updateMediaSnapshot({
          localScreenShareEnabled: false,
          isTogglingScreenShare: false,
          screenSharePermission: classified.permission,
          screenShareError: classified.message,
        });
        this.syncMediaFromRoom(room, attemptId);
        return false;
      }
    };

    const p = run().finally(() => {
      if (this.screenShareTogglePromise === p) {
        this.screenShareTogglePromise = null;
      }
    });
    this.screenShareTogglePromise = p;
    return p;
  }

  /**
   * Switches active microphone, camera, or audio output device cleanly while
   * preserving current mute/camera-off state and rolling back on error.
   */
  public async switchDevice(
    kind: 'audioinput' | 'videoinput' | 'audiooutput',
    deviceId: string
  ): Promise<boolean> {
    if (this.deviceSwitchPromise) {
      await this.deviceSwitchPromise.catch(() => false);
    }

    const run = async (): Promise<boolean> => {
      const room = this.activeRoom;
      const attemptId = this.attemptCounter;
      const prevDeviceId = this.activeDeviceIds[kind];

      if (kind === 'audiooutput' && !isAudioOutputSelectionSupported()) {
        this.updateMediaSnapshot({
          mediaNotice: 'Speaker output selection is not supported by this browser.',
        });
        return false;
      }

      if (this.isDisposed || this.isTerminal) return false;

      if (!room || this.snapshot.status !== 'connected') {
        this.activeDeviceIds[kind] = deviceId;
        return true;
      }

      if (typeof room.switchActiveDevice !== 'function') {
        this.activeDeviceIds[kind] = deviceId;
        return true;
      }

      this.updateMediaSnapshot({ isSwitchingDevice: true, mediaError: null, mediaNotice: null });

      try {
        await room.switchActiveDevice(kind, deviceId);
        if (this.isDisposed || attemptId !== this.attemptCounter || this.activeRoom !== room) {
          this.stopLocalRoomTracks(room);
          return false;
        }
        this.activeDeviceIds[kind] = deviceId;
        const label =
          kind === 'audioinput'
            ? 'Microphone'
            : kind === 'videoinput'
              ? 'Camera'
              : 'Speaker output';
        this.updateMediaSnapshot({
          isSwitchingDevice: false,
          mediaNotice: `${label} switched successfully.`,
        });
        this.syncMediaFromRoom(room, attemptId);
        return true;
      } catch (err) {
        if (this.isDisposed || attemptId !== this.attemptCounter) return false;
        this.activeDeviceIds[kind] = prevDeviceId;
        const label =
          kind === 'audioinput'
            ? 'microphone'
            : kind === 'videoinput'
              ? 'camera'
              : 'audio output';
        const classified = classifyMediaDeviceError(err, label);
        this.updateMediaSnapshot({
          isSwitchingDevice: false,
          mediaError: `Failed to switch ${label}: ${classified.message}`,
        });
        this.syncMediaFromRoom(room, attemptId);
        return false;
      }
    };

    const p = run().finally(() => {
      if (this.deviceSwitchPromise === p) {
        this.deviceSwitchPromise = null;
      }
    });
    this.deviceSwitchPromise = p;
    return p;
  }

  /**
   * Handles hardware disconnection of the currently active microphone or camera
   * (invoked on browser `devicechange`), falling back safely or disabling the track.
   */
  public async handleActiveDeviceDisconnected(
    kind: 'audioinput' | 'videoinput' | 'audiooutput',
    fallbackDeviceId?: string
  ): Promise<void> {
    if (this.isDisposed || this.isTerminal) return;
    const label =
      kind === 'audioinput'
        ? 'microphone'
        : kind === 'videoinput'
          ? 'camera'
          : 'speaker output';

    if (kind === 'audiooutput') {
      if (fallbackDeviceId && isAudioOutputSelectionSupported()) {
        const switched = await this.switchDevice('audiooutput', fallbackDeviceId);
        if (switched) {
          this.updateMediaSnapshot({
            mediaNotice: `Previous ${label} was disconnected. Switched to an available speaker.`,
          });
          return;
        }
      }
      this.activeDeviceIds.audiooutput = '';
      return;
    }

    if (fallbackDeviceId) {
      const switched = await this.switchDevice(kind, fallbackDeviceId);
      if (switched) {
        this.updateMediaSnapshot({
          mediaNotice: `Previous ${label} was disconnected. Switched to an available ${label}.`,
        });
        return;
      }
    }

    this.activeDeviceIds[kind] = '';
    if (kind === 'audioinput' && this.intendedMicEnabled) {
      await this.setMicrophoneEnabled(false);
    } else if (kind === 'videoinput' && this.intendedCameraEnabled) {
      await this.setCameraEnabled(false);
    }

    this.updateMediaSnapshot({
      ...(kind === 'audioinput' ? { micPermission: 'unavailable' as const } : { cameraPermission: 'unavailable' as const }),
      mediaError: `Your active ${label} was disconnected. Connect a ${label} to resume.`,
    });
  }

  /**
   * Unblocks browser autoplay restrictions for remote participant audio playback.
   */
  public async startAudioPlayback(): Promise<boolean> {
    const room = this.activeRoom;
    if (!room || this.isDisposed) return false;
    if (typeof room.startAudio !== 'function') {
      this.updateMediaSnapshot({ audioPlaybackBlocked: false });
      return true;
    }

    try {
      await room.startAudio();
      if (this.isDisposed || this.activeRoom !== room) return false;
      const stillBlocked = room.canPlaybackAudio === false;
      this.updateMediaSnapshot({
        audioPlaybackBlocked: stillBlocked,
        mediaError: stillBlocked
          ? 'Browser still requires interaction to play meeting audio. Please click Enable Audio again.'
          : null,
      });
      return !stillBlocked;
    } catch {
      if (!this.isDisposed) {
        this.updateMediaSnapshot({
          audioPlaybackBlocked: true,
          mediaError: 'Browser blocked audio playback. Click Enable Audio to unmute meeting sound.',
        });
      }
      return false;
    }
  }

  /**
   * Executes the full secure connection sequence:
   * 1. Request short-lived token from CONNECTLY backend (in-memory only).
   * 2. Validate authoritative LiveKit signaling URL.
   * 3. Connect a single Room instance with genuine RoomEvent & media tracking.
   * 4. Publish intended local camera/microphone tracks safely.
   */
  public async connect(options?: { verifyFirst?: boolean }): Promise<void> {
    if (this.isDisposed || this.isTerminal) return;
    if (this.isConnecting || this.snapshot.status === 'connected') return;

    this.isConnecting = true;
    const attemptId = ++this.attemptCounter;

    try {
      await this.cleanupActiveRoom();
      if (this.isDisposed || this.isTerminal || attemptId !== this.attemptCounter) return;

      if (options?.verifyFirst && this.options.verifyAuthoritativeState) {
        this.updateSnapshot({
          status: 'requesting_token',
          attemptId,
          errorCode: null,
          errorMessage: null,
        });
        const stillAuthorized = await this.options.verifyAuthoritativeState();
        if (this.isDisposed || this.isTerminal || attemptId !== this.attemptCounter) return;
        if (!stillAuthorized) {
          this.updateSnapshot({
            status: 'unauthorized',
            errorCode: 'LIVEKIT_ACCESS_DENIED',
            errorMessage: getMeetingErrorMessage('LIVEKIT_ACCESS_DENIED'),
          });
          return;
        }
      }

      this.updateSnapshot({
        status: 'requesting_token',
        attemptId,
        errorCode: null,
        errorMessage: null,
      });

      const bundle = await this.options.fetchToken(this.options.meetingCode);
      if (this.isDisposed || this.isTerminal || attemptId !== this.attemptCounter) {
        return;
      }

      // Strictly require authoritative livekitUrl from CONNECTLY backend
      const targetUrl = (bundle.livekitUrl || '').trim();
      if (!targetUrl || !isAllowedWsUrl(targetUrl)) {
        this.updateSnapshot({
          status: 'failed',
          errorCode: 'LIVEKIT_CONNECTION_FAILED',
          errorMessage: 'Invalid LiveKit signaling URL configured.',
        });
        return;
      }

      if (!bundle.token || typeof bundle.token !== 'string') {
        this.updateSnapshot({
          status: 'failed',
          errorCode: 'LIVEKIT_INVALID_TOKEN',
          errorMessage: getMeetingErrorMessage('LIVEKIT_INVALID_TOKEN'),
        });
        return;
      }

      this.updateSnapshot({
        status: 'connecting',
        roomName: bundle.roomName,
        participantIdentity: bundle.participantIdentity,
        livekitUrl: targetUrl,
        errorCode: null,
        errorMessage: null,
      });

      const constrained = this.isLowBandwidthActive();
      const mediaProfile = getAdaptiveMediaPublishProfile({ constrained });
      const room = this.options.createRoom
        ? this.options.createRoom()
        : (new Room({
            adaptiveStream: mediaProfile.adaptiveStream,
            dynacast: true,
            publishDefaults: {
              videoCodec: mediaProfile.videoCodec,
              simulcast: mediaProfile.simulcast,
              videoSimulcastLayers: mediaProfile.videoSimulcastLayerNames.map(
                (layerName) => VideoPresets[layerName]
              ),
              videoEncoding: mediaProfile.videoEncoding,
              screenShareEncoding: mediaProfile.screenShareEncoding,
              screenShareSimulcastLayers: [VideoPresets.h360],
              degradationPreference: mediaProfile.degradationPreference,
              audioPreset: {
                ...AudioPresets.speech,
                priority: mediaProfile.audioPriority,
              },
              dtx: mediaProfile.dtx,
              red: mediaProfile.red,
              stopMicTrackOnMute: mediaProfile.stopMicTrackOnMute,
            },
            videoCaptureDefaults: {
              resolution: mediaProfile.cameraResolution,
              frameRate: mediaProfile.cameraFrameRate,
            },
            audioCaptureDefaults: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
              voiceIsolation: mediaProfile.voiceIsolation,
              channelCount: 1,
            },
          }) as unknown as LiveKitRoomLike);

      this.activeRoom = room;
      this.attachRoomListeners(room, attemptId);

      // Re-evaluate bandwidth profile if browser Network Information changes mid-call
      if (typeof navigator !== 'undefined') {
        const navConn = (
          navigator as Navigator & {
            connection?: EventTarget & { addEventListener?: unknown; removeEventListener?: unknown };
          }
        ).connection;
        if (navConn && typeof navConn.addEventListener === 'function') {
          const onNetworkChange = () => {
            if (this.isDisposed || attemptId !== this.attemptCounter || this.activeRoom !== room) {
              return;
            }
            const nextActive = this.isLowBandwidthActive();
            this.updateSnapshot({ lowBandwidthMode: nextActive });
            this.applyBandwidthPolicyToRoom(room, attemptId);
          };
          navConn.addEventListener('change', onNetworkChange);
          this.navigatorConnectionCleanup = () => {
            navConn.removeEventListener('change', onNetworkChange);
          };
        }
      }

      // Token exists only in this transient call stack — never persisted to Web Storage
      await room.connect(targetUrl, bundle.token, {
        autoSubscribe: true,
        subscriberAllowPause: mediaProfile.subscriberAllowPause,
        maxRetries: 4,
      });

      if (this.isDisposed || this.isTerminal || attemptId !== this.attemptCounter) {
        this.detachListeners(room);
        this.stopLocalRoomTracks(room);
        if (this.activeRoom === room) this.activeRoom = null;
        await room.disconnect(true).catch(() => undefined);
        return;
      }

      this.updateSnapshot({
        status: 'connected',
        roomName: bundle.roomName,
        participantIdentity: bundle.participantIdentity,
        livekitUrl: targetUrl,
        remoteParticipantCount: room.remoteParticipants?.size ?? 0,
        connectedAt: new Date().toISOString(),
        connectionQuality: room.localParticipant?.connectionQuality
          ? normalizeConnectionQuality(room.localParticipant.connectionQuality)
          : 'good',
        lowBandwidthMode: this.isLowBandwidthActive(),
        autoLowBandwidthActive: this.autoLowBandwidthActive,
        errorCode: null,
        errorMessage: null,
      });

      this.syncMediaFromRoom(room, attemptId);
      await this.applyInitialMediaAfterConnect(room, attemptId);
      if (this.isLowBandwidthActive()) {
        this.applyBandwidthPolicyToRoom(room, attemptId);
      }
    } catch (err) {
      console.warn('[LiveKitRoomController] connect error:', (err as Error)?.message || err);
      await this.cleanupActiveRoom();
      if (this.isDisposed || this.isTerminal || attemptId !== this.attemptCounter) return;
      const classified = classifyConnectError(err);
      if (classified.status === 'meeting_ended' || classified.status === 'unauthorized') {
        this.isTerminal = true;
      }
      this.updateSnapshot({
        status: classified.status,
        remoteParticipantCount: 0,
        errorCode: classified.code,
        errorMessage: classified.message,
      });
    } finally {
      if (attemptId === this.attemptCounter) {
        this.isConnecting = false;
      }
    }
  }

  public async reconnect(): Promise<void> {
    if (this.isDisposed || this.isTerminal) return;
    await this.cleanupActiveRoom();
    this.isConnecting = false;
    this.updateSnapshot({ status: 'idle', errorCode: null, errorMessage: null });
    await this.connect({ verifyFirst: true });
  }

  public async disconnect(
    reasonStatus: 'disconnected' | 'meeting_ended' | 'unauthorized' = 'disconnected'
  ): Promise<void> {
    this.attemptCounter += 1;
    this.isConnecting = false;
    if (reasonStatus === 'meeting_ended' || reasonStatus === 'unauthorized') {
      this.isTerminal = true;
    }
    await this.cleanupActiveRoom();
    if (!this.isDisposed) {
      this.updateSnapshot({
        status: reasonStatus,
        remoteParticipantCount: 0,
        errorCode:
          reasonStatus === 'meeting_ended'
            ? 'LIVEKIT_MEETING_ENDED'
            : reasonStatus === 'unauthorized'
              ? 'LIVEKIT_ACCESS_DENIED'
              : null,
        errorMessage:
          reasonStatus === 'meeting_ended'
            ? getMeetingErrorMessage('LIVEKIT_MEETING_ENDED')
            : reasonStatus === 'unauthorized'
              ? getMeetingErrorMessage('LIVEKIT_ACCESS_DENIED')
              : null,
      });
    }
  }

  public async dispose(): Promise<void> {
    this.isDisposed = true;
    this.attemptCounter += 1;
    this.isConnecting = false;
    await this.cleanupActiveRoom();
  }
}
