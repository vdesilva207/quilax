import { Stack } from 'expo-router';
import { Platform } from 'react-native';

export default function QuizLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: Platform.OS === 'ios' ? 'slide_from_right' : 'fade_from_bottom',
        animationDuration: 280,
        gestureEnabled: true,
      }}
    />
  );
}
