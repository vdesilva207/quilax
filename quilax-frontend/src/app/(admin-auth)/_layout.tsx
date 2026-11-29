import { Stack } from 'expo-router';

export default function AdminAuthLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }} initialRouteName="login">
      <Stack.Screen name="login" />
    </Stack>
  );
}
