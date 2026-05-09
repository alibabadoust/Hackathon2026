/**
 * CameraScreen.js — Audio Fashion Main Camera & Upload Screen
 * ===========================================================
 * Core screen with full VoiceOver / TalkBack accessibility.
 * TTS is handled on-device via expo-speech (free, no API key needed).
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
  Image,
  Pressable,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import * as Speech from 'expo-speech';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';

// ── Config ──────────────────────────────────────────────────────
// Replace this with your Railway URL after deploying
const API_BASE_URL = 'https://chromaguide-api.onrender.com';

// ── Component ───────────────────────────────────────────────────
export default function CameraScreen() {
  // ── State ───────────────────────────────────
  const [permission, requestPermission] = useCameraPermissions();
  const [zeroGMode, setZeroGMode] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisResult, setAnalysisResult] = useState(null);
  const [capturedUri, setCapturedUri] = useState(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isVoiceListening, setIsVoiceListening] = useState(false);
  const [pendingVoiceCapture, setPendingVoiceCapture] = useState(false);

  const cameraRef = useRef(null);
  const isCapturingRef = useRef(false);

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

  // ── Cleanup speech on unmount ────────────────
  useEffect(() => {
    return () => {
      Speech.stop();
    };
  }, []);

  // ── Screen reader announcements ─────────────
  const announceToScreenReader = useCallback((message) => {
    AccessibilityInfo.announceForAccessibility(message);
  }, []);

  // ── Speak text using on-device TTS (free!) ──
  const speakText = useCallback((text, autoListenAfter = false) => {
    try {
      // Stop any currently playing speech
      Speech.stop();
      setIsSpeaking(true);
      Speech.speak(text, {
        language: 'en-US',
        pitch: 1.0,
        rate: 0.9,
        onDone: async () => {
          setIsSpeaking(false);
          if (autoListenAfter) {
            setTimeout(async () => {
              Speech.speak("Ready. Say take picture for a new photo.", { language: 'en-US' });
              try {
                const { status } = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
                if (status === 'granted') {
                  setIsVoiceListening(true);
                  await ExpoSpeechRecognitionModule.start({ lang: 'en-US', continuous: true, interimResults: true });
                }
              } catch (e) {}
            }, 500);
          }
        },
        onError: () => setIsSpeaking(false),
        onStopped: () => setIsSpeaking(false),
      });
    } catch (err) {
      console.warn('Speech failed:', err);
      setIsSpeaking(false);
    }
  }, []);

  // ── Stop speaking ───────────────────────────
  const stopSpeaking = useCallback(async () => {
    await Speech.stop();
    setIsSpeaking(false);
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
        announceToScreenReader('Analysis complete. ' + data.analysis_text);
        // Auto-speak the result and then auto-listen for the next voice command
        speakText(data.analysis_text, true);
      } else {
        Alert.alert('Analysis Error', data.error);
        announceToScreenReader('Analysis failed. ' + data.error);
      }
    } catch (err) {
      console.error('Upload error:', err);
      Alert.alert(
        'Connection Error',
        'Could not reach the Audio Fashion server. Please check your internet connection and try again.'
      );
      announceToScreenReader(
        'Connection error. Could not reach the server. Please check your internet.'
      );
    } finally {
      setIsAnalyzing(false);
    }
  }, [zeroGMode, announceToScreenReader, speakText]);

  // ── Camera capture ──────────────────────────
  const handleCapture = useCallback(async () => {
    if (isCapturingRef.current) return;
    if (!cameraRef.current || !cameraReady) {
      announceToScreenReader('Camera is not ready yet. Please wait a moment.');
      return;
    }
    
    isCapturingRef.current = true;

    // Stop voice listening if taking a picture
    if (isVoiceListening) {
      ExpoSpeechRecognitionModule.stop();
      setIsVoiceListening(false);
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
    } finally {
      isCapturingRef.current = false;
    }
  }, [cameraReady, uploadImage, announceToScreenReader, isVoiceListening]);

  // ── Voice Recognition ───────────────────────
  useSpeechRecognitionEvent("result", (ev) => {
    if (isCapturingRef.current || isAnalyzing) return;
    
    const text = ev.results[0]?.transcript?.toLowerCase() || "";
    if (text.includes("take picture") || text.includes("capture") || text.includes("take a picture")) {
      // Immediately stop listening to prevent multiple triggers from interim results
      ExpoSpeechRecognitionModule.stop();
      setIsVoiceListening(false);
      
      // If we are looking at a captured photo, reset first and queue the capture
      if (capturedUri) {
        setPendingVoiceCapture(true);
        handleReset();
      } else {
        handleCapture();
      }
    }
  });

  const toggleVoiceListening = async () => {
    if (isVoiceListening) {
      await ExpoSpeechRecognitionModule.stop();
      setIsVoiceListening(false);
      speakText("Voice commands deactivated.");
    } else {
      const { status } = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (status !== 'granted') {
        speakText("Microphone permission is required.");
        return;
      }
      setIsVoiceListening(true);
      speakText("Listening. Say take picture to capture your outfit.");
      try {
        await ExpoSpeechRecognitionModule.start({
          lang: 'en-US',
          interimResults: true,
          continuous: true,
        });
      } catch (err) {
        console.warn("Speech recognition error:", err);
        setIsVoiceListening(false);
      }
    }
  };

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
    Speech.stop();
    setIsSpeaking(false);
    setAnalysisResult(null);
    setCapturedUri(null);
    announceToScreenReader('Ready to take a new photo.');
  }, [announceToScreenReader]);

  // ── Screen Tap Handler (Single vs Double) ────
  const lastTapRef = useRef(0);

  const handleScreenTap = () => {
    const now = Date.now();
    const isDoubleTap = now - lastTapRef.current < 400;
    lastTapRef.current = now;

    if (capturedUri) {
      // Photo is taken
      if (isDoubleTap) {
        handleReset();
        setTimeout(() => {
          if (!isVoiceListening) {
            toggleVoiceListening();
          }
        }, 150);
      } else {
        // Single tap when photo is taken: turn off voice if it's currently listening
        if (isVoiceListening) {
          toggleVoiceListening();
        }
      }
    } else {
      // No photo -> single tap toggles voice (prevent double triggering)
      if (!isDoubleTap) {
        toggleVoiceListening();
      }
    }
  };

  // ═══════════════════════════════════════════════════════════════
  // RENDER
  // ═══════════════════════════════════════════════════════════════

  if (!permission) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.centered}>
          <ActivityIndicator size="large" color="#A78BFA" />
          <Text style={styles.loadingText} accessible accessibilityRole="text">
            Loading...
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!permission.granted) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.centered}>
          <Text style={styles.appIcon}>👔</Text>
          <Text style={styles.title} accessible accessibilityRole="header">
            Audio Fashion
          </Text>
          <Text style={styles.permissionText} accessible accessibilityRole="text">
            Audio Fashion needs camera access to photograph your outfit and analyze its colors and style compatibility.
          </Text>
          <TouchableOpacity
            style={styles.primaryButton}
            onPress={requestPermission}
            accessible
            accessibilityRole="button"
            accessibilityLabel="Grant camera permission"
            nativeID="btn-grant-permission"
          >
            <Text style={styles.primaryButtonText}>📷 Grant Camera Access</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        accessible={false}
        showsVerticalScrollIndicator={false}
      >
        <Pressable onPress={handleScreenTap} style={{ flex: 1 }}>
        {/* ── Header ──────────────────────────── */}
        <Animated.View
          style={[
            styles.header,
            zeroGMode && { transform: [{ translateY: floatAnim }] },
          ]}
        >
          <Text
            style={styles.title}
            accessible
            accessibilityRole="header"
            accessibilityLabel={
              zeroGMode
                ? 'Audio Fashion. Zero Gravity Mode is active.'
                : 'Audio Fashion. Your accessible outfit assistant.'
            }
          >
            {zeroGMode ? '🛸 Audio Fashion' : '👔 Audio Fashion'}
          </Text>
          <Text style={styles.subtitle} accessible accessibilityRole="text">
            {zeroGMode
              ? 'Zero-G Fashion Analysis Active'
              : 'Your Accessible Outfit Assistant'}
          </Text>
        </Animated.View>

        {/* ── Camera / Preview ────────────────── */}
        {capturedUri ? (
          <View
            style={styles.cameraContainer}
            accessible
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
          <View
            style={styles.cameraContainer}
            accessible
            accessibilityLabel="Live camera preview. Point your camera at your outfit."
          >
            <CameraView
              ref={cameraRef}
              style={styles.camera}
              facing="back"
              onCameraReady={() => {
                setCameraReady(true);
                if (pendingVoiceCapture) {
                  setPendingVoiceCapture(false);
                  setTimeout(() => {
                    handleCapture();
                  }, 800); // Give camera a moment to focus before snapping
                }
              }}
            />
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
            <TouchableOpacity
              style={[styles.captureButton, { backgroundColor: '#059669' }]}
              onPress={handleReset}
              accessible
              accessibilityRole="button"
              accessibilityLabel="Take a new photo"
              nativeID="btn-new-photo"
            >
              <Text style={styles.captureButtonText}>📸 New Photo</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[styles.captureButton, isAnalyzing && styles.disabledButton]}
              onPress={handleCapture}
              disabled={isAnalyzing}
              accessible
              accessibilityRole="button"
              accessibilityLabel={isAnalyzing ? 'Analyzing outfit, please wait' : 'Take photo of outfit'}
              accessibilityState={{ disabled: isAnalyzing }}
              nativeID="btn-capture"
            >
              <Text style={styles.captureButtonText}>
                {isAnalyzing ? '⏳ Analyzing...' : '📸 Capture Outfit'}
              </Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={[styles.secondaryButton, isAnalyzing && styles.disabledButton]}
            onPress={handlePickImage}
            disabled={isAnalyzing}
            accessible
            accessibilityRole="button"
            accessibilityLabel="Choose photo from gallery"
            accessibilityState={{ disabled: isAnalyzing }}
            nativeID="btn-gallery"
          >
            <Text style={styles.secondaryButtonText}>🖼️ Gallery</Text>
          </TouchableOpacity>
        </View>

        {/* ── Voice Control Toggle ────────────── */}
        {!capturedUri && (
          <TouchableOpacity
            style={[styles.voiceButton, isVoiceListening && styles.voiceButtonActive]}
            onPress={toggleVoiceListening}
            accessible
            accessibilityRole="switch"
            accessibilityLabel="Toggle voice commands"
            accessibilityState={{ checked: isVoiceListening }}
          >
            <Text style={styles.voiceButtonText}>
              {isVoiceListening ? '🎙️ Listening (Say "Take picture")' : '🎤 Enable Voice Commands'}
            </Text>
          </TouchableOpacity>
        )}

        {/* ── Zero-G Toggle ───────────────────── */}
        <TouchableOpacity
          style={[styles.zeroGButton, zeroGMode && styles.zeroGButtonActive]}
          onPress={() => {
            const next = !zeroGMode;
            setZeroGMode(next);
            announceToScreenReader(
              next
                ? 'Zero Gravity Mode activated.'
                : 'Zero Gravity Mode deactivated.'
            );
          }}
          accessible
          accessibilityRole="switch"
          accessibilityLabel="Toggle Zero-G Mode"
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
            accessible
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
            <Text style={styles.loadingSubtext}>This usually takes 5-10 seconds</Text>
          </View>
        )}

        {/* ── Analysis Results ────────────────── */}
        {analysisResult && (
          <View
            style={[
              styles.resultContainer,
              zeroGMode && styles.resultContainerZeroG,
            ]}
            accessible
            accessibilityRole="summary"
            accessibilityLabel={`Outfit analysis result: ${analysisResult.analysis_text}`}
            nativeID="analysis-result"
          >
            <Text style={styles.resultTitle} accessible accessibilityRole="header">
              {zeroGMode ? '🛸 Analysis Result' : '✨ Analysis Result'}
            </Text>

            <Text style={styles.resultText} selectable>
              {analysisResult.analysis_text}
            </Text>

            {/* Speak / Stop Audio Button */}
            <TouchableOpacity
              style={[styles.audioButton, isSpeaking && styles.audioButtonActive]}
              onPress={() =>
                isSpeaking
                  ? stopSpeaking()
                  : speakText(analysisResult.analysis_text)
              }
              accessible
              accessibilityRole="button"
              accessibilityLabel={
                isSpeaking ? 'Stop speaking' : 'Replay audio description of your outfit'
              }
              nativeID="btn-replay-audio"
            >
              <Text style={styles.audioButtonText}>
                {isSpeaking ? '⏹️ Stop Speaking' : '🔊 Replay Audio Description'}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* ── Footer ──────────────────────────── */}
        <Text
          style={styles.footer}
          accessible
          accessibilityRole="text"
          accessibilityLabel="Audio Fashion, built for accessibility"
        >
          Built with ♿ accessibility first
        </Text>
        </Pressable>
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

  permissionText: {
    fontSize: 17,
    color: '#C4B5E3',
    textAlign: 'center',
    marginVertical: 24,
    lineHeight: 26,
  },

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

  voiceButton: {
    backgroundColor: '#1E1740',
    paddingVertical: 16,
    borderRadius: 16,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#7C3AED',
    marginBottom: 20,
    minHeight: 52,
  },
  voiceButtonActive: {
    backgroundColor: '#DC2626',
    borderColor: '#EF4444',
  },
  voiceButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },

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
  audioButtonActive: {
    backgroundColor: '#DC2626',
  },
  audioButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },

  footer: {
    textAlign: 'center',
    color: '#4B3F72',
    fontSize: 13,
    marginTop: 12,
    fontWeight: '500',
  },
});
