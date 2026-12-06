import { useEffect, useRef, useState, useCallback } from 'react';
import { meetingApi } from '@/services/meetingApi';
import {
  LiveKitRoomController,
  createInitialLiveKitSnapshot,
  createInitialLiveKitMediaSnapshot,
} from '@/services/livekitClient';
import type {
  BandwidthPreferenceMode,
  LiveKitConnectionSnapshot,
  LiveKitMediaSnapshot,
  PreJoinMediaChoice,
} from '@/types/meeting';

interface UseLiveKitConnectionOptions {
  meetingCode: string;
  enabled: boolean;
  initialMedia?: PreJoinMediaChoice;
  onVerifyAuthoritativeState?: () => Promise<boolean>;
}

export function useLiveKitConnection({
  meetingCode,
  enabled,
  initialMedia,
  onVerifyAuthoritativeState,
}: UseLiveKitConnectionOptions) {
  const [snapshot, setSnapshot] = useState<LiveKitConnectionSnapshot>(createInitialLiveKitSnapshot);
  const [media, setMedia] = useState<LiveKitMediaSnapshot>(() =>
    createInitialLiveKitMediaSnapshot(initialMedia)
  );
  const controllerRef = useRef<LiveKitRoomController | null>(null);
  const verifyRef = useRef(onVerifyAuthoritativeState);
  const initialMediaRef = useRef(initialMedia);
  const autoReconnectAttemptsRef = useRef(0);

  useEffect(() => {
    verifyRef.current = onVerifyAuthoritativeState;
  }, [onVerifyAuthoritativeState]);

  useEffect(() => {
    initialMediaRef.current = initialMedia;
  }, [initialMedia]);

  useEffect(() => {
    if (!enabled || !meetingCode) {
      return;
    }

    // Strictly use only the authoritative livekitUrl returned by CONNECTLY's backend
    const controller = new LiveKitRoomController({
      meetingCode,
      initialMedia: initialMediaRef.current,
      fetchToken: (code) => meetingApi.getLiveKitToken(code),
      verifyAuthoritativeState: () =>
        verifyRef.current ? verifyRef.current() : Promise.resolve(true),
      onStateChange: (next) => setSnapshot(next),
      onMediaChange: (nextMedia) => setMedia(nextMedia),
    });

    controllerRef.current = controller;
    void controller.connect();

    // Ensure beforeunload and mobile pagehide cleanly stop local tracks and disconnect signaling
    const handleUnloadTeardown = () => {
      void controller.dispose();
    };
    window.addEventListener('beforeunload', handleUnloadTeardown);
    window.addEventListener('pagehide', handleUnloadTeardown);

    return () => {
      window.removeEventListener('beforeunload', handleUnloadTeardown);
      window.removeEventListener('pagehide', handleUnloadTeardown);
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
      void controller.dispose();
    };
  }, [meetingCode, enabled]);

  // Reset bounded auto-reconnect attempts once LiveKit reaches connected state
  useEffect(() => {
    if (snapshot.status === 'connected') {
      autoReconnectAttemptsRef.current = 0;
    }
  }, [snapshot.status]);

  // Seamless network-drop recovery & browser 'online' handler (strictly skips terminal,
  // duplicate-session, or user-initiated disconnects; re-verifies room state via controller)
  useEffect(() => {
    if (!enabled || snapshot.status !== 'disconnected') return;
    if (snapshot.errorCode !== 'LIVEKIT_CONNECTION_FAILED') return;

    const MAX_AUTO_RECONNECTS = 3;
    const attempt = autoReconnectAttemptsRef.current;

    const triggerReconnect = () => {
      const controller = controllerRef.current;
      if (!controller) return;
      if (autoReconnectAttemptsRef.current >= MAX_AUTO_RECONNECTS) return;
      autoReconnectAttemptsRef.current += 1;
      void controller.reconnect();
    };

    const delayMs = 1_500 * Math.pow(2, attempt);
    const timer =
      attempt < MAX_AUTO_RECONNECTS &&
      (typeof navigator === 'undefined' || navigator.onLine !== false)
        ? setTimeout(triggerReconnect, delayMs)
        : null;

    const onOnline = () => {
      if (autoReconnectAttemptsRef.current < MAX_AUTO_RECONNECTS) {
        triggerReconnect();
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('online', onOnline);
    }

    return () => {
      if (timer) clearTimeout(timer);
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', onOnline);
      }
    };
  }, [enabled, snapshot.status, snapshot.errorCode]);

  // Unlock browser autoplay audio on the very next interaction anywhere in the room
  useEffect(() => {
    if (!enabled || !media.audioPlaybackBlocked || typeof document === 'undefined') {
      return;
    }

    const handleUserGesture = () => {
      const controller = controllerRef.current;
      if (controller) {
        void controller.startAudioPlayback();
      }
    };

    document.addEventListener('pointerdown', handleUserGesture, { passive: true });
    document.addEventListener('keydown', handleUserGesture, { passive: true });
    return () => {
      document.removeEventListener('pointerdown', handleUserGesture);
      document.removeEventListener('keydown', handleUserGesture);
    };
  }, [enabled, media.audioPlaybackBlocked]);

  const reconnect = useCallback(async () => {
    if (controllerRef.current) {
      await controllerRef.current.reconnect();
    }
  }, []);

  const disconnect = useCallback(
    async (reason: 'disconnected' | 'meeting_ended' | 'unauthorized' = 'disconnected') => {
      if (controllerRef.current) {
        await controllerRef.current.disconnect(reason);
      }
    },
    []
  );

  const toggleMic = useCallback(async (deviceId?: string): Promise<boolean> => {
    const controller = controllerRef.current;
    if (!controller) return false;
    const nextEnabled = !controller.getMediaSnapshot().localMicEnabled;
    return controller.setMicrophoneEnabled(nextEnabled, deviceId);
  }, []);

  const toggleCamera = useCallback(async (deviceId?: string): Promise<boolean> => {
    const controller = controllerRef.current;
    if (!controller) return false;
    const nextEnabled = !controller.getMediaSnapshot().localCameraEnabled;
    return controller.setCameraEnabled(nextEnabled, deviceId);
  }, []);

  const toggleScreenShare = useCallback(
    async (options?: { audio?: boolean }): Promise<boolean> => {
      const controller = controllerRef.current;
      if (!controller) return false;
      const nextEnabled = !controller.getMediaSnapshot().localScreenShareEnabled;
      return controller.setScreenShareEnabled(nextEnabled, options);
    },
    []
  );

  const switchDevice = useCallback(
    async (
      kind: 'audioinput' | 'videoinput' | 'audiooutput',
      deviceId: string
    ): Promise<boolean> => {
      const controller = controllerRef.current;
      if (!controller) return false;
      return controller.switchDevice(kind, deviceId);
    },
    []
  );

  const handleActiveDeviceDisconnected = useCallback(
    async (
      kind: 'audioinput' | 'videoinput' | 'audiooutput',
      fallbackDeviceId?: string
    ): Promise<void> => {
      if (controllerRef.current) {
        await controllerRef.current.handleActiveDeviceDisconnected(kind, fallbackDeviceId);
      }
    },
    []
  );

  const enableAudioPlayback = useCallback(async (): Promise<boolean> => {
    const controller = controllerRef.current;
    if (!controller) return false;
    return controller.startAudioPlayback();
  }, []);

  const clearMediaFeedback = useCallback(() => {
    controllerRef.current?.clearMediaFeedback();
  }, []);

  const toggleLowBandwidthMode = useCallback(() => {
    const controller = controllerRef.current;
    if (!controller) return false;
    const current = controller.getSnapshot().lowBandwidthMode;
    return controller.setLowBandwidthMode(!current);
  }, []);

  const setBandwidthMode = useCallback((mode: BandwidthPreferenceMode) => {
    const controller = controllerRef.current;
    if (!controller) return 'balanced';
    return controller.setBandwidthMode(mode);
  }, []);

  return {
    livekit: snapshot,
    media,
    toggleMic,
    toggleCamera,
    toggleScreenShare,
    switchDevice,
    handleActiveDeviceDisconnected,
    enableAudioPlayback,
    clearMediaFeedback,
    toggleLowBandwidthMode,
    setBandwidthMode,
    reconnectLiveKit: reconnect,
    disconnectLiveKit: disconnect,
  };
}
