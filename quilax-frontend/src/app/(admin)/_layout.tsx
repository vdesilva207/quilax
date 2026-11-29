import { Stack } from 'expo-router';

export default function AdminLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }} initialRouteName="index">
      <Stack.Screen name="index" />
      <Stack.Screen name="inbox" />
      <Stack.Screen name="manual-deposits" />
      <Stack.Screen name="manual-withdraws" />
    </Stack>
  );
}
