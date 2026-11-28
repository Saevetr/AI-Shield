import { useEffect } from "react";
import { AppState } from "react-native";
import { autoSyncCallerList } from "../utils/callerAutoSync";
﻿import { FontSizeProvider } from "@/utils/fontSize";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";

export default function RootLayout() {
  useEffect(() => {
    void autoSyncCallerList();

    const subscription = AppState.addEventListener(
      "change",
      state => {
        if (state === "active") {
          void autoSyncCallerList();
        }
      }
    );

    return () => subscription.remove();
  }, []);

  return (
    <FontSizeProvider>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="login" />
        <Stack.Screen name="register" />
        <Stack.Screen name="reset-password" />
        <Stack.Screen name="risk-query" />
        <Stack.Screen name="phone-query" />
        <Stack.Screen name="line-query" />
        <Stack.Screen name="caller-id" />
        <Stack.Screen name="blacklist" />
        <Stack.Screen name="profile-detail" />
        <Stack.Screen name="premium-unlock" />
        <Stack.Screen name="(tabs)" />
      </Stack>

      <StatusBar style="auto" />
    </FontSizeProvider>
  );
}
