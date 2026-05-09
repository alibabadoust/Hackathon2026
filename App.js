/**
 * ChromaGuide — React Native (Expo) Entry Point
 * ================================================
 * Accessible fashion & color-matching assistant for visually impaired users.
 */

import React from 'react';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import CameraScreen from './screens/CameraScreen';

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <CameraScreen />
    </SafeAreaProvider>
  );
}
