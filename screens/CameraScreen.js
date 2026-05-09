/**
 * CameraScreen.js — ChromaGuide Main Camera & Upload Screen
 * ===========================================================
 * Ali's Task: Core screen with full VoiceOver / TalkBack accessibility.
 *
 * Accessibility features (20 pts):
 *  - Every interactive element has accessible, accessibilityLabel, accessibilityHint
 *  - accessibilityRole on all buttons, headers, text, switches
 *  - accessibilityState tracks disabled/checked states
 *  - Live announcements via AccessibilityInfo.announceForAccessibility()
 *  - Unique nativeID on every interactive element for testing
 *  - Camera preview has descriptive label for screen readers
 *  - Results auto-announced and auto-played as audio
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ScrollView,
  Animated,
  ActivityIndicator,
  AccessibilityInfo,
  Platform,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { Audio } from 'expo-av';

// ── Config ──────────────────────────────────────────────────────
// In development, point to your local Flask server.
// For physical devices, replace 'localhost' with your computer's local IP.
const API_BASE_URL = __DEV__
  ? 'http://10.0.2.2:5000' // Android emulator → host machine
  : 'https://your-production-url.railway.app';

// For iOS simulator, use 'http://localhost:5000' instead.
// For physical device testing, use your machine's LAN IP e.g. 'http://192.168.1.X:5000'

// ── Component ───────────────────────────────────────────────────
export default function CameraScreen() {
  // ── State ───────────────────────────────────
  const [permission, requestPermission] = useCameraPermissions();
  const [zeroGMode, setZeroGMode] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisResult, setAnalysisResult] = useState(null);
  const [capturedUri, setCapturedUri] = useState(null);
  const [cameraReady, setCameraReady] = useState(false);

  const cameraRef = useRef(null);
  const soundRef = useRef(null);

  // ── Floating animation for Zero-G mode ──────
  const floatAnim = useRef(new Animated.Value(0)).current;
  const floatAnimRef = useRef(null);

  useEffect(() => {
    if (zeroGMode) {
      floatAnimRef.current = Animated.loop(
        Animated.sequence([
          Animated.timing(floatAnim, {
            toValue: -18,
            duration: 2000,
            useNativeDriver: true,
          }),
          Animated.timing(floatAnim, {
            toValue: 0,
            duration: 2000,
            useNativeDriver: true,
          }),
        ])
      );
      floatAnimRef.current.start();
    } else {
      if (floatAnimRef.current) {
        floatAnimRef.current.stop();
        floatAnimRef.current = null;
      }
      floatAnim.setValue(0);
    }

    return () => {
      if (floatAnimRef.current) {
        floatAnimRef.current.stop();
      }
    };
  }, [zeroGMode]);

  // ── Cleanup audio on unmount ────────────────
  useEffect(() => {
    return () => {
      if (soundRef.current) {
        soundRef.current.unloadAsync();
      }
    };
  }, []);

  // ── Screen reader announcements ─────────────
  const announceToScreenReader = useCallback((message) => {
    AccessibilityInfo.announceForAccessibility(message);
  }, []);

  // ── Upload image to backend ─────────────────
  const uploadImage = useCallback(async (uri) => {
    setIsAnalyzing(true);
    setAnalysisResult(null);
    announceToScreenReader('Analyzing your outfit. Please wait.');

    try {
      const formData = new FormData();
      formData.append('image', {
        uri,
        type: 'image/jpeg',
        name: 'outfit.jpg',
      });
      formData.append('zero_g_mode', zeroGMode.toString());

      const response = await fetch(`${API_BASE_URL}/analyze`, {
        method: 'POST',
        body: formData,
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      });

      const data = await response.json();

      if (data.success) {
        setAnalysisResult(data);
        // Announce the full result to screen reader
        announceToScreenReader('Analysis complete. ' + data.analysis_text);
        // Auto-play the audio description
        await playAudio(`${API_BASE_URL}${data.audio_url}`);
      } else {
        Alert.alert('Analysis Error', data.error);
        announceToScreenReader('Analysis failed. ' + data.error);
      }
    } catch (err) {
      console.error('Upload error:', err);
      Alert.alert(
        'Connection Error',
        'Could not reach the ChromaGuide server. Please check your internet connection and try again.'
      );
      announceToScreenReader(
        'Connection error. Could not reach the server. Please check your internet.'
      );
    } finally {
      setIsAnalyzing(false);
    }
  }, [zeroGMode, announceToScreenReader]);

  // ── Audio playback ──────────────────────────
  const playAudio = useCallback(async (url) => {
    try {
      // Unload previous sound if any
      if (soundRef.current) {
        await soundRef.current.unloadAsync();
        soundRef.current = null;
      }
      // Configure audio session for accessibility
      await Audio.setAudioModeAsync({
        playsInSilentModeIOS: true, // Critical for accessibility — plays even in silent mode
        staysActiveInBackground: false,
        shouldDuckAndroid: true,
      });
      const { sound } = await Audio.Sound.createAsync(
        { uri: url },
        { shouldPlay: true }
      );
      soundRef.current = sound;
    } catch (err) {
      console.warn('Audio playback failed:', err);
    }
  }, []);

  // ── Camera capture ──────────────────────────
  const handleCapture = useCallback(async () => {
    if (!cameraRef.current || !cameraReady) {
      announceToScreenReader('Camera is not ready yet. Please wait a moment.');
      return;
    }
    announceToScreenReader('Taking photo now.');
    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.7,
        base64: false,
        skipProcessing: false,
      });
      setCapturedUri(photo.uri);
      await uploadImage(photo.uri);
    } catch (err) {
      console.error('Camera capture error:', err);
      Alert.alert('Camera Error', 'Failed to capture photo. Please try again.');
      announceToScreenReader('Failed to capture photo.');
    }
  }, [cameraReady, uploadImage, announceToScreenReader]);

  // ── Gallery picker ──────────────────────────
  const handlePickImage = useCallback(async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.7,
        allowsEditing: false,
      });

      if (!result.canceled && result.assets?.[0]) {
        const uri = result.assets[0].uri;
        setCapturedUri(uri);
        announceToScreenReader('Photo selected from gallery. Starting analysis.');
        await uploadImage(uri);
      }
    } catch (err) {
      console.error('Image picker error:', err);
      Alert.alert('Gallery Error', 'Failed to open photo gallery.');
    }
  }, [uploadImage, announceToScreenReader]);

  // ── Reset / take new photo ──────────────────
  const handleReset = useCallback(() => {
    setAnalysisResult(null);
    setCapturedUri(null);
    announceToScreenReader('Ready to take a new photo.');
  }, [announceToScreenReader]);

  // ═══════════════════════════════════════════════════════════════
  // RENDER
  // ═══════════════════════════════════════════════════════════════

  // ── Permission loading ──────────────────────
  if (!permission) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.centered}>
          <ActivityIndicator size="large" color="#A78BFA" />
          <Text
            style={styles.loadingText}
            accessible={true}
            accessibilityRole="text"
            accessibilityLabel="Loading camera permissions"
          >
            Loading...
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  // ── Permission not granted ──────────────────
  if (!permission.granted) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.centered}>
          <Text style={styles.appIcon}>👔</Text>
          <Text
            style={styles.title}
            accessible={true}
            accessibilityRole="header"
            accessibilityLabel="ChromaGuide needs your permission"
          >
            ChromaGuide
          </Text>
          <Text
            style={styles.permissionText}
            accessible={true}
            accessibilityRole="text"
            accessibilityLabel="Camera permission is required. ChromaGuide needs to see your outfit to analyze colors and style."
          >
            ChromaGuide needs camera access to photograph your outfit and analyze its colors and style compatibility.
          </Text>
          <TouchableOpacity
            style={styles.primaryButton}
            onPress={requestPermission}
            accessible={true}
            accessibilityRole="button"
            accessibilityLabel="Grant camera permission"
            accessibilityHint="Opens the system dialog to allow camera access"
            nativeID="btn-grant-permission"
          >
            <Text style={styles.primaryButtonText}>📷 Grant Camera Access</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  // ── Main Screen ─────────────────────────────
  return (
    <SafeAreaView style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        accessible={false}
        showsVerticalScrollIndicator={false}
      >
        {/* ── Header ──────────────────────────── */}
        <Animated.View
          style={[
            styles.header,
            zeroGMode && { transform: [{ translateY: floatAnim }] },
          ]}
        >
          <Text
            style={styles.title}
            accessible={true}
            accessibilityRole="header"
            accessibilityLabel={
              zeroGMode
                ? 'ChromaGuide. Zero Gravity Mode is active.'
                : 'ChromaGuide. Your accessible outfit assistant.'
            }
          >
            {zeroGMode ? '🛸 ChromaGuide' : '👔 ChromaGuide'}
          </Text>
          <Text
            style={styles.subtitle}
            accessible={true}
            accessibilityRole="text"
          >
            {zeroGMode
              ? 'Zero-G Fashion Analysis Active'
              : 'Your Accessible Outfit Assistant'}
          </Text>
        </Animated.View>

        {/* ── Camera / Preview ────────────────── */}
        {capturedUri ? (
          // Show captured image preview
          <View
            style={styles.cameraContainer}
            accessible={true}
            accessibilityLabel="Captured outfit photo preview"
            accessibilityRole="image"
          >
            <Image
              source={{ uri: capturedUri }}
              style={styles.camera}
              resizeMode="cover"
            />
          </View>
        ) : (
          // Live camera view
          <View
            style={styles.cameraContainer}
            accessible={true}
            accessibilityLabel="Live camera preview. Point your camera at your outfit."
            accessibilityHint="The camera is active and showing what is in front of you. Use the capture button below to take a photo."
          >
            <CameraView
              ref={cameraRef}
              style={styles.camera}
              facing="back"
              onCameraReady={() => setCameraReady(true)}
            />
            {/* Camera overlay guide */}
            <View style={styles.cameraOverlay}>
              <View style={styles.cameraGuide} />
              <Text style={styles.cameraGuideText}>
                Position your outfit in frame
              </Text>
            </View>
          </View>
        )}

        {/* ── Action Buttons ──────────────────── */}
        <View style={styles.buttonRow}>
          {capturedUri && analysisResult ? (
            // After analysis — show "New Photo" button
            <TouchableOpacity
              style={[styles.captureButton, { backgroundColor: '#059669' }]}
              onPress={handleReset}
              accessible={true}
              accessibilityRole="button"
              accessibilityLabel="Take a new photo"
              accessibilityHint="Clears the current result and returns to camera view"
              nativeID="btn-new-photo"
            >
              <Text style={styles.captureButtonText}>📸 New Photo</Text>
            </TouchableOpacity>
          ) : (
            // Default — capture button
            <TouchableOpacity
              style={[styles.captureButton, isAnalyzing && styles.disabledButton]}
              onPress={handleCapture}
              disabled={isAnalyzing}
              accessible={true}
              accessibilityRole="button"
              accessibilityLabel={isAnalyzing ? 'Analyzing outfit, please wait' : 'Take photo of outfit'}
              accessibilityHint="Captures a photo and sends it for color and style analysis"
              accessibilityState={{ disabled: isAnalyzing }}
              nativeID="btn-capture"
            >
              <Text style={styles.captureButtonText}>
                {isAnalyzing ? '⏳ Analyzing...' : '📸 Capture Outfit'}
              </Text>
            </TouchableOpacity>
          )}

          {/* Gallery Button */}
          <TouchableOpacity
            style={[styles.secondaryButton, isAnalyzing && styles.disabledButton]}
            onPress={handlePickImage}
            disabled={isAnalyzing}
            accessible={true}
            accessibilityRole="button"
            accessibilityLabel="Choose photo from gallery"
            accessibilityHint="Opens your photo library to select an outfit image for analysis"
            accessibilityState={{ disabled: isAnalyzing }}
            nativeID="btn-gallery"
          >
            <Text style={styles.secondaryButtonText}>🖼️ Gallery</Text>
          </TouchableOpacity>
        </View>

        {/* ── Zero-G Toggle ───────────────────── */}
        <TouchableOpacity
          style={[
            styles.zeroGButton,
            zeroGMode && styles.zeroGButtonActive,
          ]}
          onPress={() => {
            const next = !zeroGMode;
            setZeroGMode(next);
            announceToScreenReader(
              next
                ? 'Zero Gravity Mode activated. Outfit analysis will now include space safety assessment.'
                : 'Zero Gravity Mode deactivated. Standard outfit analysis restored.'
            );
          }}
          accessible={true}
          accessibilityRole="switch"
          accessibilityLabel="Toggle Zero-G Mode"
          accessibilityHint="When enabled, outfit analysis includes zero-gravity safety and floating hazard warnings"
          accessibilityState={{ checked: zeroGMode }}
          nativeID="btn-zero-g"
        >
          <Text style={styles.zeroGButtonText}>
            {zeroGMode ? '🚀 Zero-G Mode: ON' : '🌍 Zero-G Mode: OFF'}
          </Text>
        </TouchableOpacity>

        {/* ── Loading Indicator ───────────────── */}
        {isAnalyzing && (
          <View
            style={styles.loadingSection}
            accessible={true}
            accessibilityLabel="Analyzing your outfit, please wait"
            accessibilityRole="progressbar"
            accessibilityState={{ busy: true }}
          >
            <ActivityIndicator size="large" color="#A78BFA" />
            <Text style={styles.loadingText}>
              {zeroGMode
                ? '🛸 Running Zero-G fashion analysis...'
                : '🔍 Analyzing your outfit...'}
            </Text>
            <Text style={styles.loadingSubtext}>
              This usually takes 5-10 seconds
            </Text>
          </View>
        )}

        {/* ── Analysis Results ────────────────── */}
        {analysisResult && (
          <View
            style={[
              styles.resultContainer,
              zeroGMode && styles.resultContainerZeroG,
            ]}
            accessible={true}
            accessibilityRole="summary"
            accessibilityLabel={`Outfit analysis result: ${analysisResult.analysis_text}`}
            nativeID="analysis-result"
          >
            <Text
              style={styles.resultTitle}
              accessible={true}
              accessibilityRole="header"
            >
              {zeroGMode ? '🛸 Analysis Result' : '✨ Analysis Result'}
            </Text>

            <Text style={styles.resultText} selectable={true}>
              {analysisResult.analysis_text}
            </Text>

            {/* Replay Audio */}
            <TouchableOpacity
              style={styles.audioButton}
              onPress={() =>
                playAudio(`${API_BASE_URL}${analysisResult.audio_url}`)
              }
              accessible={true}
              accessibilityRole="button"
              accessibilityLabel="Replay audio description of your outfit"
              accessibilityHint="Plays the spoken version of the outfit analysis again"
              nativeID="btn-replay-audio"
            >
              <Text style={styles.audioButtonText}>
                🔊 Replay Audio Description
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* ── Footer ──────────────────────────── */}
        <Text
          style={styles.footer}
          accessible={true}
          accessibilityRole="text"
          accessibilityLabel="ChromaGuide, built for accessibility"
        >
          Built with ♿ accessibility first
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

// ═══════════════════════════════════════════════════════════════════
// STYLES
// ═══════════════════════════════════════════════════════════════════
const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0F0B1E',
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 30,
  },
  scrollContent: {
    padding: 20,
    paddingBottom: 50,
  },

  // ── Header ──────────────────────
  header: {
    alignItems: 'center',
    marginBottom: 20,
    paddingTop: 8,
  },
  appIcon: {
    fontSize: 64,
    marginBottom: 16,
  },
  title: {
    fontSize: 32,
    fontWeight: '800',
    color: '#E0D4FF',
    letterSpacing: 1,
  },
  subtitle: {
    fontSize: 14,
    color: '#8B7FBF',
    marginTop: 4,
    fontWeight: '500',
  },

  // ── Permission ──────────────────
  permissionText: {
    fontSize: 17,
    color: '#C4B5E3',
    textAlign: 'center',
    marginVertical: 24,
    lineHeight: 26,
  },

  // ── Camera ──────────────────────
  cameraContainer: {
    height: 380,
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: '#7C3AED',
    marginBottom: 20,
    backgroundColor: '#1A1333',
  },
  camera: {
    flex: 1,
  },
  cameraOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    pointerEvents: 'none',
  },
  cameraGuide: {
    width: '75%',
    height: '70%',
    borderWidth: 2,
    borderColor: 'rgba(167, 139, 250, 0.4)',
    borderRadius: 16,
    borderStyle: 'dashed',
  },
  cameraGuideText: {
    color: 'rgba(167, 139, 250, 0.7)',
    fontSize: 13,
    marginTop: 8,
    fontWeight: '500',
  },

  // ── Buttons ─────────────────────
  buttonRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 16,
  },
  captureButton: {
    flex: 2,
    backgroundColor: '#7C3AED',
    paddingVertical: 18,
    borderRadius: 16,
    alignItems: 'center',
    // Minimum touch target for accessibility (44x44 points)
    minHeight: 52,
  },
  captureButtonText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
  },
  secondaryButton: {
    flex: 1,
    backgroundColor: '#1E1740',
    paddingVertical: 18,
    borderRadius: 16,
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#7C3AED',
    minHeight: 52,
  },
  secondaryButtonText: {
    color: '#A78BFA',
    fontSize: 16,
    fontWeight: '600',
  },
  primaryButton: {
    backgroundColor: '#7C3AED',
    paddingVertical: 18,
    paddingHorizontal: 36,
    borderRadius: 16,
    alignItems: 'center',
    minHeight: 52,
    width: '100%',
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
  },
  disabledButton: {
    opacity: 0.45,
  },

  // ── Zero-G Toggle ───────────────
  zeroGButton: {
    backgroundColor: '#1E1740',
    paddingVertical: 16,
    borderRadius: 16,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#4B3F72',
    marginBottom: 20,
    minHeight: 52,
  },
  zeroGButtonActive: {
    backgroundColor: '#2D1B69',
    borderColor: '#F59E0B',
    shadowColor: '#F59E0B',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.4,
    shadowRadius: 14,
    elevation: 8,
  },
  zeroGButtonText: {
    color: '#E0D4FF',
    fontSize: 16,
    fontWeight: '700',
  },

  // ── Loading ─────────────────────
  loadingSection: {
    alignItems: 'center',
    paddingVertical: 24,
  },
  loadingText: {
    color: '#A78BFA',
    fontSize: 16,
    fontWeight: '600',
    marginTop: 14,
  },
  loadingSubtext: {
    color: '#6B5F8A',
    fontSize: 13,
    marginTop: 6,
  },

  // ── Results ─────────────────────
  resultContainer: {
    backgroundColor: '#1A1333',
    borderRadius: 20,
    padding: 20,
    borderWidth: 1.5,
    borderColor: '#7C3AED',
    marginBottom: 16,
  },
  resultContainerZeroG: {
    borderColor: '#F59E0B',
    shadowColor: '#F59E0B',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.25,
    shadowRadius: 16,
    elevation: 6,
  },
  resultTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: '#E0D4FF',
    marginBottom: 14,
  },
  resultText: {
    fontSize: 16,
    color: '#C4B5E3',
    lineHeight: 26,
  },
  audioButton: {
    backgroundColor: '#7C3AED',
    paddingVertical: 16,
    borderRadius: 14,
    alignItems: 'center',
    marginTop: 18,
    minHeight: 52,
  },
  audioButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },

  // ── Footer ──────────────────────
  footer: {
    textAlign: 'center',
    color: '#4B3F72',
    fontSize: 13,
    marginTop: 12,
    fontWeight: '500',
  },
});
