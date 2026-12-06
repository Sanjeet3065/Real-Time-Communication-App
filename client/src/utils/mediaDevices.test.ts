import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyMediaDeviceError,
  computeAdaptiveQualityTier,
  computeVideoGridLayout,
  detectConstrainedNetwork,
  enumerateAvailableDevices,
  getAdaptiveMediaPublishProfile,
  getMediaQualityTierSpec,
  getPreferredCameraFrameRate,
  getPreferredCameraResolution,
  isAudioOutputSelectionSupported,
  isScreenShareSupported,
  parseLiveKitUserId,
} from './mediaDevices.ts';

describe('Phase 10 Media Devices, Error Classification & Grid Layout Utilities', () => {
  it('1. parseLiveKitUserId maps opaque usr_<24-hex> identities cleanly and rejects invalid formats', () => {
    assert.strictEqual(
      parseLiveKitUserId('usr_65f0a1b2c3d4e5f6a7b8c9e2'),
      '65f0a1b2c3d4e5f6a7b8c9e2'
    );
    assert.strictEqual(
      parseLiveKitUserId('usr_65F0A1B2C3D4E5F6A7B8C9E2'),
      '65f0a1b2c3d4e5f6a7b8c9e2'
    );
    assert.strictEqual(
      parseLiveKitUserId('usr_65f0a1b2c3d4e5f6a7b8c9e2_a1b2c3d4e5f6'),
      '65f0a1b2c3d4e5f6a7b8c9e2',
      'Should parse 24-hex userId from session-scoped identity'
    );
    assert.strictEqual(parseLiveKitUserId('user@example.com'), null);
    assert.strictEqual(parseLiveKitUserId('usr_short'), null);
    assert.strictEqual(parseLiveKitUserId(''), null);
    assert.strictEqual(parseLiveKitUserId(null), null);
  });

  it('2. classifyMediaDeviceError maps permission denied, missing device, in-use, and overconstrained errors honestly', () => {
    const denied = classifyMediaDeviceError(
      Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' }),
      'camera'
    );
    assert.strictEqual(denied.permission, 'denied');
    assert.strictEqual(denied.code, 'PERMISSION_DENIED');
    assert.match(denied.message, /Camera permission was denied/i);

    const notFound = classifyMediaDeviceError(
      Object.assign(new Error('Requested device not found'), { name: 'NotFoundError' }),
      'microphone'
    );
    assert.strictEqual(notFound.permission, 'unavailable');
    assert.strictEqual(notFound.code, 'DEVICE_NOT_FOUND');
    assert.match(notFound.message, /No microphone device was found/i);

    const inUse = classifyMediaDeviceError(
      Object.assign(new Error('Could not start video source'), { name: 'NotReadableError' }),
      'camera'
    );
    assert.strictEqual(inUse.permission, 'unavailable');
    assert.strictEqual(inUse.code, 'DEVICE_IN_USE');
    assert.match(inUse.message, /currently in use/i);

    const overconstrained = classifyMediaDeviceError(
      Object.assign(new Error('Constraints not satisfied'), { name: 'OverconstrainedError' }),
      'camera'
    );
    assert.strictEqual(overconstrained.code, 'OVERCONSTRAINED');
  });

  it('3. enumerateAvailableDevices groups audioinput, videoinput, and audiooutput with fallback labels and handles errors', async () => {
    const grouped = await enumerateAvailableDevices({
      enumerateDevices: async () =>
        [
          { deviceId: 'mic-1', kind: 'audioinput', label: 'USB Studio Mic', groupId: 'g1', toJSON: () => ({}) },
          { deviceId: 'mic-2', kind: 'audioinput', label: '', groupId: 'g2', toJSON: () => ({}) },
          { deviceId: 'cam-1', kind: 'videoinput', label: 'HD Webcam', groupId: 'g3', toJSON: () => ({}) },
          { deviceId: 'spk-1', kind: 'audiooutput', label: '', groupId: 'g4', toJSON: () => ({}) },
        ] as MediaDeviceInfo[],
    });

    assert.strictEqual(grouped.error, null);
    assert.strictEqual(grouped.audioInputs.length, 2);
    assert.strictEqual(grouped.audioInputs[0].label, 'USB Studio Mic');
    assert.strictEqual(grouped.audioInputs[1].label, 'Microphone 2');
    assert.strictEqual(grouped.videoInputs.length, 1);
    assert.strictEqual(grouped.videoInputs[0].label, 'HD Webcam');
    assert.strictEqual(grouped.audioOutputs.length, 1);
    assert.strictEqual(grouped.audioOutputs[0].label, 'Speaker 1');

    // Unavailable mediaDevices context handled gracefully
    const noApi = await enumerateAvailableDevices(null);
    assert.strictEqual(noApi.audioInputs.length, 0);
    assert.ok(noApi.error);

    // Enumeration rejection handled gracefully
    const failed = await enumerateAvailableDevices({
      enumerateDevices: async () => {
        throw new Error('Hardware enumeration failed');
      },
    });
    assert.strictEqual(failed.audioInputs.length, 0);
    assert.match(failed.error || '', /Hardware enumeration failed/);
  });

  it('4. computeVideoGridLayout scales cleanly across 1, 2, 3, 4, 5-6, 7-9, and 10-12 participants', () => {
    assert.strictEqual(computeVideoGridLayout(1).tier, '1');
    assert.strictEqual(computeVideoGridLayout(2).tier, '2');
    assert.strictEqual(computeVideoGridLayout(3).tier, '3-4');
    assert.strictEqual(computeVideoGridLayout(4).tier, '3-4');
    assert.strictEqual(computeVideoGridLayout(5).tier, '5-6');
    assert.strictEqual(computeVideoGridLayout(6).tier, '5-6');
    assert.strictEqual(computeVideoGridLayout(7).tier, '7-9');
    assert.strictEqual(computeVideoGridLayout(9).tier, '7-9');
    assert.strictEqual(computeVideoGridLayout(10).tier, '10-12+');
    assert.strictEqual(computeVideoGridLayout(12).tier, '10-12+');
  });

  it('5. isAudioOutputSelectionSupported safely returns false in non-DOM/unsupported environments', () => {
    assert.strictEqual(typeof isAudioOutputSelectionSupported(), 'boolean');
    assert.strictEqual(isAudioOutputSelectionSupported(), false);
  });

  it('6. isScreenShareSupported safely returns false in non-DOM/unsupported environments', () => {
    assert.strictEqual(typeof isScreenShareSupported(), 'boolean');
    assert.strictEqual(isScreenShareSupported(), false);
  });

  it('7. classifyMediaDeviceError handles screen sharing cancellation and permission denied cleanly', () => {
    const cancelled = classifyMediaDeviceError(
      Object.assign(new Error('User cancelled screen selection'), { name: 'AbortError' }),
      'screen'
    );
    assert.strictEqual(cancelled.permission, 'prompt');
    assert.strictEqual(cancelled.code, 'PERMISSION_DENIED');
    assert.match(cancelled.message, /cancelled/i);

    const denied = classifyMediaDeviceError(
      Object.assign(new Error('Permission denied by user'), { name: 'NotAllowedError' }),
      'screen'
    );
    assert.strictEqual(denied.permission, 'denied');
    assert.strictEqual(denied.code, 'PERMISSION_DENIED');
    assert.match(denied.message, /Screen sharing permission was denied/i);
  });

  it('8. getAdaptiveMediaPublishProfile enables 720p-ready simulcast ladder, continuous speech audio (dtx=false, red=true), and adaptive NetEq buffering', () => {
    const mobileUa = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Mobile Safari/537.36';
    const desktopUa = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0 Safari/537.36';

    const mobileProfile = getAdaptiveMediaPublishProfile({ userAgent: mobileUa, constrained: false });
    assert.strictEqual(mobileProfile.isMobile, true);
    assert.strictEqual(mobileProfile.isConstrainedNetwork, false);
    assert.strictEqual(mobileProfile.initialTier, 'hd');
    assert.deepStrictEqual(mobileProfile.adaptiveStream, {
      pixelDensity: 1,
      pauseVideoInBackground: true,
    });
    assert.strictEqual(mobileProfile.subscriberAllowPause, true);
    assert.strictEqual(mobileProfile.degradationPreference, 'maintain-framerate');
    assert.strictEqual(mobileProfile.videoCodec, 'vp8');
    assert.strictEqual(mobileProfile.simulcast, true);
    assert.strictEqual(mobileProfile.dtx, false);
    assert.strictEqual(mobileProfile.red, true);
    assert.strictEqual(mobileProfile.audioMaxBitrate, 32_000);
    assert.strictEqual(mobileProfile.voiceIsolation, true);
    assert.strictEqual(mobileProfile.videoEncoding.maxBitrate, 650_000);
    assert.strictEqual(mobileProfile.videoEncoding.maxFramerate, 24);
    assert.deepStrictEqual(mobileProfile.videoSimulcastLayerNames, ['h90', 'h180']);
    assert.strictEqual(mobileProfile.audioPlayoutDelaySec, null);
    assert.strictEqual(mobileProfile.videoPlayoutDelaySec, null);
    assert.deepStrictEqual(getPreferredCameraResolution(mobileUa), { width: 540, height: 720 });
    assert.deepStrictEqual(getPreferredCameraFrameRate(mobileUa), { ideal: 24, max: 24 });

    const desktopProfile = getAdaptiveMediaPublishProfile({ userAgent: desktopUa, constrained: false });
    assert.strictEqual(desktopProfile.isMobile, false);
    assert.strictEqual(desktopProfile.isConstrainedNetwork, false);
    assert.strictEqual(desktopProfile.initialTier, 'hd');
    assert.deepStrictEqual(desktopProfile.adaptiveStream, {
      pixelDensity: 1,
      pauseVideoInBackground: true,
    });
    assert.strictEqual(desktopProfile.subscriberAllowPause, true);
    assert.strictEqual(desktopProfile.degradationPreference, 'maintain-framerate');
    assert.strictEqual(desktopProfile.dtx, false);
    assert.strictEqual(desktopProfile.red, true);
    assert.strictEqual(desktopProfile.audioMaxBitrate, 32_000);
    assert.strictEqual(desktopProfile.videoEncoding.maxBitrate, 1_100_000);
    assert.strictEqual(desktopProfile.videoEncoding.maxFramerate, 30);
    assert.deepStrictEqual(desktopProfile.videoSimulcastLayerNames, ['h180', 'h360']);
    assert.strictEqual(desktopProfile.screenShareEncoding.maxFramerate, 15);
    assert.strictEqual(desktopProfile.audioPriority, 'high');
    assert.strictEqual(desktopProfile.videoEncoding.priority, 'medium');
    assert.strictEqual(desktopProfile.screenShareEncoding.priority, 'low');
    assert.strictEqual(desktopProfile.audioPlayoutDelaySec, null);
    assert.strictEqual(desktopProfile.videoPlayoutDelaySec, null);
    assert.deepStrictEqual(getPreferredCameraResolution(desktopUa), { width: 1280, height: 720 });
    assert.deepStrictEqual(getPreferredCameraFrameRate(desktopUa), { ideal: 24, max: 30 });
  });

  it('9. detectConstrainedNetwork, computeAdaptiveQualityTier, and getMediaQualityTierSpec scale resolution across 4 internet-speed tiers while protecting voice', () => {
    const mobileUa = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Mobile Safari/537.36';
    const desktopUa = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0 Safari/537.36';

    assert.strictEqual(detectConstrainedNetwork(null), false);
    assert.strictEqual(detectConstrainedNetwork({ effectiveType: '4g', downlink: 12, rtt: 45 }), false);
    assert.strictEqual(detectConstrainedNetwork({ saveData: true }), true);
    assert.strictEqual(detectConstrainedNetwork({ effectiveType: '3g' }), true);
    assert.strictEqual(detectConstrainedNetwork({ effectiveType: '4g', downlink: 1.2 }), true);
    assert.strictEqual(detectConstrainedNetwork({ effectiveType: '4g', rtt: 320 }), true);

    assert.strictEqual(
      computeAdaptiveQualityTier({ mode: 'auto', connectionQuality: 'excellent', availableBitrateKbps: 1_800, packetLossRatio: 0.002, rttMs: 55 }),
      'hd'
    );
    assert.strictEqual(
      computeAdaptiveQualityTier({ mode: 'auto', connectionQuality: 'good', availableBitrateKbps: 700, packetLossRatio: 0.02, rttMs: 140 }),
      'balanced'
    );
    assert.strictEqual(
      computeAdaptiveQualityTier({ mode: 'auto', connectionQuality: 'poor', availableBitrateKbps: 300 }),
      'low'
    );
    assert.strictEqual(
      computeAdaptiveQualityTier({ mode: 'auto', connectionQuality: 'good', availableBitrateKbps: 90 }),
      'audio_only'
    );
    assert.strictEqual(
      computeAdaptiveQualityTier({ mode: 'auto', connectionQuality: 'good', availableBitrateKbps: 900, packetLossRatio: 0.16 }),
      'audio_only'
    );
    assert.strictEqual(
      computeAdaptiveQualityTier({ mode: 'saver', connectionQuality: 'excellent', availableBitrateKbps: 2_500 }),
      'low'
    );
    assert.strictEqual(
      computeAdaptiveQualityTier({ mode: 'audio_only', connectionQuality: 'excellent', availableBitrateKbps: 2_500 }),
      'audio_only'
    );

    const balancedSpec = getMediaQualityTierSpec('balanced', false);
    assert.deepStrictEqual(balancedSpec.captureResolution, { width: 960, height: 540 });
    assert.strictEqual(balancedSpec.videoMaxBitrate, 550_000);
    assert.strictEqual(balancedSpec.audioMaxBitrate, 28_000);

    const constrainedDesktop = getAdaptiveMediaPublishProfile({
      userAgent: desktopUa,
      connection: { effectiveType: '3g', rtt: 300 },
    });
    assert.strictEqual(constrainedDesktop.isConstrainedNetwork, true);
    assert.strictEqual(constrainedDesktop.initialTier, 'low');
    assert.deepStrictEqual(constrainedDesktop.cameraResolution, { width: 640, height: 360 });
    assert.deepStrictEqual(constrainedDesktop.cameraFrameRate, { ideal: 15, max: 18 });
    assert.strictEqual(constrainedDesktop.videoEncoding.maxBitrate, 240_000);
    assert.strictEqual(constrainedDesktop.audioMaxBitrate, 24_000);
    assert.deepStrictEqual(constrainedDesktop.videoSimulcastLayerNames, ['h180', 'h360']);
    assert.strictEqual(constrainedDesktop.screenShareEncoding.maxFramerate, 10);

    const constrainedMobile = getAdaptiveMediaPublishProfile({
      userAgent: mobileUa,
      constrained: true,
    });
    assert.deepStrictEqual(constrainedMobile.cameraResolution, { width: 360, height: 480 });
    assert.deepStrictEqual(constrainedMobile.cameraFrameRate, { ideal: 15, max: 18 });
    assert.strictEqual(constrainedMobile.videoEncoding.maxBitrate, 180_000);
  });
});
