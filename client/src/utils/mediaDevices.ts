import type {
  BandwidthPreferenceMode,
  LiveKitNetworkQuality,
  MediaDeviceOption,
  MediaPermissionState,
  MediaQualityTier,
} from '../types/meeting.ts';

export interface ClassifiedMediaError {
  permission: MediaPermissionState;
  code:
    | 'PERMISSION_DENIED'
    | 'DEVICE_NOT_FOUND'
    | 'DEVICE_IN_USE'
    | 'OVERCONSTRAINED'
    | 'MEDIA_UNAVAILABLE'
    | 'MEDIA_ERROR';
  message: string;
}

/**
 * Feature-detects navigator.mediaDevices.getDisplayMedia() for screen sharing support.
 */
export function isScreenShareSupported(): boolean {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices) return false;
  return typeof navigator.mediaDevices.getDisplayMedia === 'function';
}

/**
 * Feature-detects HTMLMediaElement.prototype.setSinkId() for audio output device selection.
 * Never promises speaker selection on unsupported browsers (e.g., Safari / iOS / older Firefox).
 */
export function isAudioOutputSelectionSupported(): boolean {
  if (typeof HTMLMediaElement === 'undefined') return false;
  return typeof (HTMLMediaElement.prototype as HTMLMediaElement & { setSinkId?: unknown }).setSinkId === 'function';
}

/**
 * Deterministically maps an opaque CONNECTLY LiveKit identity (`usr_<24-hex>`)
 * back to the CONNECTLY user ID so LiveKit media state joins cleanly onto
 * CONNECTLY's authoritative participant roster.
 * Note: Matches alphanumeric session IDs `[a-z0-9]+` (e.g. 12-hex). Hyphenated UUIDs return null.
 */
export function parseLiveKitUserId(identity: string | undefined | null): string | null {
  if (!identity || typeof identity !== 'string') return null;
  const match = /^usr_([a-f0-9]{24})(?:_([a-z0-9]+))?$/i.exec(identity.trim());
  return match ? match[1].toLowerCase() : null;
}

/**
 * Classifies browser getUserMedia / LiveKit device acquisition errors into
 * honest, actionable user-facing messages and accurate permission states.
 */
export function classifyMediaDeviceError(
  err: unknown,
  deviceLabel: 'microphone' | 'camera' | 'audio output' | 'screen'
): ClassifiedMediaError {
  const errObj = err as { name?: string; message?: string } | null;
  const name = String(errObj?.name || '').toLowerCase();
  const msg = String(errObj?.message || (err instanceof Error ? err.message : '')).toLowerCase();
  const cap =
    deviceLabel === 'microphone'
      ? 'Microphone'
      : deviceLabel === 'camera'
        ? 'Camera'
        : deviceLabel === 'screen'
          ? 'Screen sharing'
          : 'Audio output';

  if (
    name === 'aborterror' ||
    msg.includes('cancelled') ||
    msg.includes('canceled') ||
    msg.includes('dismissed')
  ) {
    return {
      permission: 'prompt',
      code: 'PERMISSION_DENIED',
      message: 'Screen sharing selection was cancelled.',
    };
  }

  if (
    name === 'notallowederror' ||
    name === 'permissiondeniederror' ||
    name === 'securityerror' ||
    msg.includes('permission denied') ||
    msg.includes('not allowed') ||
    msg.includes('denied permission')
  ) {
    return {
      permission: 'denied',
      code: 'PERMISSION_DENIED',
      message:
        deviceLabel === 'screen'
          ? 'Screen sharing permission was denied. Allow screen capture in your browser settings to share your screen.'
          : `${cap} permission was denied. Allow ${deviceLabel} access in your browser site settings, then try again.`,
    };
  }

  if (
    name === 'notfounderror' ||
    name === 'devicesnotfounderror' ||
    msg.includes('requested device not found') ||
    msg.includes('no device') ||
    msg.includes('device not found')
  ) {
    return {
      permission: 'unavailable',
      code: 'DEVICE_NOT_FOUND',
      message: `No ${deviceLabel} device was found. Connect a ${deviceLabel} and retry.`,
    };
  }

  if (
    name === 'notreadableerror' ||
    name === 'trackstarterror' ||
    msg.includes('could not start') ||
    msg.includes('device in use') ||
    msg.includes('already in use') ||
    msg.includes('hardware error')
  ) {
    return {
      permission: 'unavailable',
      code: 'DEVICE_IN_USE',
      message: `${cap} is currently in use by another application or could not be started.`,
    };
  }

  if (name === 'overconstrainederror' || name === 'constraintnotsatisfiederror') {
    return {
      permission: 'prompt',
      code: 'OVERCONSTRAINED',
      message: `Selected ${deviceLabel} does not support the requested configuration. Try another device.`,
    };
  }

  if (msg.includes('mediadevices') && (msg.includes('undefined') || msg.includes('not supported'))) {
    return {
      permission: 'unavailable',
      code: 'MEDIA_UNAVAILABLE',
      message: `Browser media device APIs are unavailable in this context (HTTPS or localhost is required).`,
    };
  }

  return {
    permission: 'prompt',
    code: 'MEDIA_ERROR',
    message: `Unable to access ${deviceLabel}. Please check your device connection and browser permissions.`,
  };
}

export interface EnumeratedDeviceGroups {
  audioInputs: MediaDeviceOption[];
  videoInputs: MediaDeviceOption[];
  audioOutputs: MediaDeviceOption[];
  error: string | null;
}

/**
 * Safely enumerates available microphones, cameras, and speakers with readable
 * fallback labels when the browser masks hardware names prior to permission grant.
 */
export async function enumerateAvailableDevices(
  mediaDevicesObj?: Pick<MediaDevices, 'enumerateDevices'> | null
): Promise<EnumeratedDeviceGroups> {
  const md =
    mediaDevicesObj !== undefined
      ? mediaDevicesObj
      : typeof navigator !== 'undefined'
        ? navigator.mediaDevices
        : null;

  if (!md || typeof md.enumerateDevices !== 'function') {
    return {
      audioInputs: [],
      videoInputs: [],
      audioOutputs: [],
      error: 'Media device enumeration is unavailable in this browser context.',
    };
  }

  try {
    const raw = await md.enumerateDevices();
    const audioInputs: MediaDeviceOption[] = [];
    const videoInputs: MediaDeviceOption[] = [];
    const audioOutputs: MediaDeviceOption[] = [];

    for (const d of raw) {
      if (d.kind === 'audioinput') {
        const idx = audioInputs.length + 1;
        audioInputs.push({
          deviceId: d.deviceId || `audioinput-${idx}`,
          label: d.label?.trim() || `Microphone ${idx}`,
          kind: 'audioinput',
        });
      } else if (d.kind === 'videoinput') {
        const idx = videoInputs.length + 1;
        videoInputs.push({
          deviceId: d.deviceId || `videoinput-${idx}`,
          label: d.label?.trim() || `Camera ${idx}`,
          kind: 'videoinput',
        });
      } else if (d.kind === 'audiooutput') {
        const idx = audioOutputs.length + 1;
        audioOutputs.push({
          deviceId: d.deviceId || `audiooutput-${idx}`,
          label: d.label?.trim() || `Speaker ${idx}`,
          kind: 'audiooutput',
        });
      }
    }

    return { audioInputs, videoInputs, audioOutputs, error: null };
  } catch (err) {
    return {
      audioInputs: [],
      videoInputs: [],
      audioOutputs: [],
      error: err instanceof Error ? err.message : 'Unable to list media devices.',
    };
  }
}

export interface VideoGridLayoutSpec {
  gridClassName: string;
  tileAspectClassName: string;
  maxContainerClassName: string;
  tier: '1' | '2' | '3-4' | '5-6' | '7-9' | '10-12+';
}

/**
 * Computes responsive grid column and aspect-ratio classes adapted cleanly
 * across 1, 2, 3, 4, 5-6, 7-9, and 10-12+ participants on mobile, tablet, and desktop.
 */
export function computeVideoGridLayout(participantCount: number): VideoGridLayoutSpec {
  const count = Math.max(1, participantCount);

  if (count === 1) {
    return {
      tier: '1',
      gridClassName: 'grid-cols-1',
      tileAspectClassName: 'aspect-video max-h-[62vh]',
      maxContainerClassName: 'max-w-3xl mx-auto w-full',
    };
  }

  if (count === 2) {
    return {
      tier: '2',
      gridClassName: 'grid-cols-1 md:grid-cols-2',
      tileAspectClassName: 'aspect-video',
      maxContainerClassName: 'max-w-5xl mx-auto w-full',
    };
  }

  if (count <= 4) {
    return {
      tier: '3-4',
      gridClassName: 'grid-cols-1 sm:grid-cols-2',
      tileAspectClassName: 'aspect-video',
      maxContainerClassName: 'max-w-5xl mx-auto w-full',
    };
  }

  if (count <= 6) {
    return {
      tier: '5-6',
      gridClassName: 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-3',
      tileAspectClassName: 'aspect-video',
      maxContainerClassName: 'w-full',
    };
  }

  if (count <= 9) {
    return {
      tier: '7-9',
      gridClassName: 'grid-cols-2 md:grid-cols-3',
      tileAspectClassName: 'aspect-[4/3] sm:aspect-video',
      maxContainerClassName: 'w-full',
    };
  }

  return {
    tier: '10-12+',
    gridClassName: 'grid-cols-2 md:grid-cols-3 xl:grid-cols-4',
    tileAspectClassName: 'aspect-[4/3] sm:aspect-video',
    maxContainerClassName: 'w-full',
  };
}

export interface NetworkConnectionLike {
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
  saveData?: boolean;
}

export type SimulcastLayerPresetKey = 'h90' | 'h180' | 'h216' | 'h360';

export interface AdaptiveMediaProfileOptions {
  userAgent?: string;
  constrained?: boolean;
  tier?: MediaQualityTier;
  connection?: NetworkConnectionLike | null;
}

export interface AdaptiveQualityMetrics {
  mode: BandwidthPreferenceMode;
  connectionQuality: LiveKitNetworkQuality;
  availableBitrateKbps?: number | null;
  packetLossRatio?: number | null;
  rttMs?: number | null;
  qualityLimitationReason?: string | null;
  networkHintConstrained?: boolean;
}

export interface MediaQualityTierSpec {
  tier: MediaQualityTier;
  label: string;
  captureResolution: {
    width: number;
    height: number;
  };
  frameRate: {
    ideal: number;
    max: number;
  };
  videoMaxBitrate: number;
  publishingQuality: 'high' | 'medium' | 'low';
  remoteVideoQuality: 'high' | 'medium' | 'low';
  pauseVideoStreams: boolean;
  audioMaxBitrate: number;
}

export interface AdaptiveMediaPublishProfile {
  isMobile: boolean;
  isConstrainedNetwork: boolean;
  initialTier: MediaQualityTier;
  adaptiveStream:
    | boolean
    | {
        pixelDensity?: number | 'screen';
        pauseVideoInBackground?: boolean;
      };
  subscriberAllowPause: boolean;
  cameraResolution: {
    width: number;
    height: number;
  };
  cameraFrameRate: {
    ideal: number;
    max: number;
  };
  videoEncoding: {
    maxBitrate: number;
    maxFramerate: number;
    priority: RTCPriorityType;
  };
  videoSimulcastLayerNames: [SimulcastLayerPresetKey, SimulcastLayerPresetKey];
  screenShareEncoding: {
    maxBitrate: number;
    maxFramerate: number;
    priority: RTCPriorityType;
  };
  degradationPreference: 'maintain-framerate';
  videoCodec: 'vp8';
  simulcast: true;
  /** Disable DTX so soft speech starts never clip over cellular/400km WAN links. */
  dtx: boolean;
  /** Keep RFC 2198 RED enabled for strong packet-loss resilience on Opus speech. */
  red: true;
  stopMicTrackOnMute: false;
  audioMaxBitrate: number;
  audioPriority: RTCPriorityType;
  voiceIsolation: boolean;
  /** null leaves native WebRTC NetEq/VCM adaptive jitter buffer enabled without clamping. */
  audioPlayoutDelaySec: number | null;
  /** null leaves native WebRTC adaptive video jitter buffer enabled for WAN resilience. */
  videoPlayoutDelaySec: number | null;
}

export function isMobileClient(userAgent?: string): boolean {
  const ua = userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
}

/**
 * Reads Navigator Network Information hints (Save-Data, cellular generation,
 * high RTT, or low downlink) to identify constrained long-distance links.
 */
export function detectConstrainedNetwork(connection?: NetworkConnectionLike | null): boolean {
  const navConn =
    connection !== undefined
      ? connection
      : typeof navigator !== 'undefined'
        ? (navigator as Navigator & { connection?: NetworkConnectionLike }).connection ?? null
        : null;

  if (!navConn || typeof navConn !== 'object') return false;
  if (navConn.saveData === true) return true;

  const effectiveType =
    typeof navConn.effectiveType === 'string' ? navConn.effectiveType.toLowerCase() : '';
  if (effectiveType === 'slow-2g' || effectiveType === '2g' || effectiveType === '3g') {
    return true;
  }

  if (typeof navConn.downlink === 'number' && navConn.downlink > 0 && navConn.downlink < 2.0) {
    return true;
  }

  if (typeof navConn.rtt === 'number' && navConn.rtt > 250) {
    return true;
  }

  return false;
}

/**
 * Maps live connection quality, estimated WebRTC bitrate, packet loss, and RTT
 * to a WhatsApp/Google-Meet-style video tier while fiercely protecting speech audio.
 */
export function computeAdaptiveQualityTier(metrics: AdaptiveQualityMetrics): MediaQualityTier {
  if (metrics.mode === 'audio_only') {
    return 'audio_only';
  }

  const loss =
    typeof metrics.packetLossRatio === 'number' && Number.isFinite(metrics.packetLossRatio)
      ? Math.max(0, metrics.packetLossRatio)
      : null;
  const kbps =
    typeof metrics.availableBitrateKbps === 'number' &&
    Number.isFinite(metrics.availableBitrateKbps) &&
    metrics.availableBitrateKbps > 0
      ? metrics.availableBitrateKbps
      : null;
  const rtt =
    typeof metrics.rttMs === 'number' && Number.isFinite(metrics.rttMs) && metrics.rttMs >= 0
      ? metrics.rttMs
      : null;

  // Severe packet loss, lost transport, or ultra-low bandwidth -> temporarily pause video
  // so Opus + RED voice stays 100% intelligible without stuttering.
  if (
    metrics.connectionQuality === 'lost' ||
    (loss !== null && loss >= 0.14) ||
    (kbps !== null && kbps < 110)
  ) {
    return 'audio_only';
  }

  if (metrics.mode === 'saver') {
    return 'low';
  }

  if (
    metrics.connectionQuality === 'poor' ||
    metrics.networkHintConstrained === true ||
    metrics.qualityLimitationReason === 'cpu' ||
    (loss !== null && loss >= 0.05) ||
    (rtt !== null && rtt > 320) ||
    (kbps !== null && kbps < 420)
  ) {
    return 'low';
  }

  if (
    (metrics.connectionQuality === 'excellent' || metrics.connectionQuality === 'good') &&
    (kbps === null || kbps >= 1_100) &&
    (loss === null || loss < 0.015) &&
    (rtt === null || rtt <= 160) &&
    metrics.qualityLimitationReason !== 'bandwidth'
  ) {
    return 'hd';
  }

  return 'balanced';
}

/**
 * Returns capture resolution, framerate, bitrate ceiling, SFU layer caps,
 * and priority audio settings for the active quality tier.
 */
export function getMediaQualityTierSpec(
  tier: MediaQualityTier,
  mobile: boolean
): MediaQualityTierSpec {
  switch (tier) {
    case 'hd':
      return {
        tier: 'hd',
        label: 'HD (720p)',
        captureResolution: mobile ? { width: 540, height: 720 } : { width: 1280, height: 720 },
        frameRate: mobile ? { ideal: 24, max: 24 } : { ideal: 24, max: 30 },
        videoMaxBitrate: mobile ? 650_000 : 1_100_000,
        publishingQuality: 'high',
        remoteVideoQuality: 'high',
        pauseVideoStreams: false,
        audioMaxBitrate: 32_000,
      };
    case 'balanced':
      return {
        tier: 'balanced',
        label: 'Balanced (540p)',
        captureResolution: mobile ? { width: 480, height: 640 } : { width: 960, height: 540 },
        frameRate: mobile ? { ideal: 20, max: 24 } : { ideal: 24, max: 24 },
        videoMaxBitrate: mobile ? 400_000 : 550_000,
        publishingQuality: 'medium',
        remoteVideoQuality: 'medium',
        pauseVideoStreams: false,
        audioMaxBitrate: 28_000,
      };
    case 'low':
      return {
        tier: 'low',
        label: 'Smooth Low (360p/180p)',
        captureResolution: mobile ? { width: 360, height: 480 } : { width: 640, height: 360 },
        frameRate: { ideal: 15, max: 18 },
        videoMaxBitrate: mobile ? 180_000 : 240_000,
        publishingQuality: 'low',
        remoteVideoQuality: 'low',
        pauseVideoStreams: false,
        audioMaxBitrate: 24_000,
      };
    case 'audio_only':
      return {
        tier: 'audio_only',
        label: 'Audio Priority',
        captureResolution: mobile ? { width: 240, height: 320 } : { width: 320, height: 180 },
        frameRate: { ideal: 10, max: 12 },
        videoMaxBitrate: 90_000,
        publishingQuality: 'low',
        remoteVideoQuality: 'low',
        pauseVideoStreams: true,
        audioMaxBitrate: 20_000,
      };
  }
}

/**
 * Selects optimal camera capture resolution for the requested quality tier (default:
 * crisp 720p desktop / 540x720 portrait mobile so dynacast & simulcast can scale up
 * on fast connections and smoothly down to 360p/180p/90p on slow links).
 */
export function getPreferredCameraResolution(
  userAgent?: string,
  constrained = false,
  tier?: MediaQualityTier
): {
  width: number;
  height: number;
} {
  const mobile = isMobileClient(userAgent);
  const resolvedTier: MediaQualityTier = tier ?? (constrained ? 'low' : 'hd');
  return getMediaQualityTierSpec(resolvedTier, mobile).captureResolution;
}

/**
 * Selects camera framerate aligned with the current network quality tier.
 */
export function getPreferredCameraFrameRate(
  userAgent?: string,
  constrained = false,
  tier?: MediaQualityTier
): {
  ideal: number;
  max: number;
} {
  const mobile = isMobileClient(userAgent);
  const resolvedTier: MediaQualityTier = tier ?? (constrained ? 'low' : 'hd');
  return getMediaQualityTierSpec(resolvedTier, mobile).frameRate;
}

/**
 * Computes WhatsApp/Google-Meet-grade adaptive WebRTC profile:
 * - Captures HD when unconstrained with full 3-layer simulcast (`h180`, `h360`, `h720` desktop;
 *   `h90`, `h180`, `h540` mobile) so `dynacast` & `adaptiveStream` match internet speed continuously
 * - Enables `subscriberAllowPause: true` & clears fixed jitter clamps so voice audio never starves
 * - Disables `dtx` and keeps `RED` + `high` audio priority (32 kbps -> 20 kbps floor) for crystal speech
 */
export function getAdaptiveMediaPublishProfile(
  userAgentOrOptions?: string | AdaptiveMediaProfileOptions
): AdaptiveMediaPublishProfile {
  const opts: AdaptiveMediaProfileOptions =
    typeof userAgentOrOptions === 'string'
      ? { userAgent: userAgentOrOptions }
      : (userAgentOrOptions ?? {});
  const mobile = isMobileClient(opts.userAgent);
  const constrained = opts.constrained ?? detectConstrainedNetwork(opts.connection);
  const initialTier: MediaQualityTier = opts.tier ?? (constrained ? 'low' : 'hd');
  const tierSpec = getMediaQualityTierSpec(initialTier, mobile);

  return {
    isMobile: mobile,
    isConstrainedNetwork: constrained,
    initialTier,
    adaptiveStream: {
      pixelDensity: 1,
      pauseVideoInBackground: true,
    },
    subscriberAllowPause: true,
    cameraResolution: tierSpec.captureResolution,
    cameraFrameRate: tierSpec.frameRate,
    videoEncoding: {
      maxBitrate: tierSpec.videoMaxBitrate,
      maxFramerate: tierSpec.frameRate.max,
      priority: constrained ? 'low' : 'medium',
    },
    videoSimulcastLayerNames: mobile ? ['h90', 'h180'] : ['h180', 'h360'],
    screenShareEncoding: constrained
      ? {
          maxBitrate: 650_000,
          maxFramerate: 10,
          priority: 'low',
        }
      : {
          maxBitrate: 1_100_000,
          maxFramerate: 15,
          priority: 'low',
        },
    degradationPreference: 'maintain-framerate',
    videoCodec: 'vp8',
    simulcast: true,
    dtx: false,
    red: true,
    stopMicTrackOnMute: false,
    audioMaxBitrate: tierSpec.audioMaxBitrate,
    audioPriority: 'high',
    voiceIsolation: true,
    audioPlayoutDelaySec: null,
    videoPlayoutDelaySec: null,
  };
}
