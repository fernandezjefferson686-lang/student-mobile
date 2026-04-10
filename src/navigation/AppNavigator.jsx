import { useEffect, useState, useRef } from "react";
import { View, Text, ActivityIndicator, Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { NavigationContainer } from "@react-navigation/native";
import { createStackNavigator } from "@react-navigation/stack";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { getToken, clearAll } from "../storage/auth";
import api from "../services/api";

// Auth screens
import LoginScreen          from "../screens/auth/LoginScreen";
import RegisterScreen       from "../screens/auth/RegisterScreen";
import ForgotPasswordScreen from "../screens/auth/ForgotPasswordScreen";

// App screens
import DashboardScreen         from "../screens/DashboardScreen";
import CounselingRequestScreen from "../screens/CounselingRequestScreen";
import CounselingHistoryScreen from "../screens/CounselingHistoryScreen";
import CounselingRecordsScreen from "../screens/CounselingRecordsScreen";
import MessagesScreen          from "../screens/MessagesScreen";
import ProfileScreen           from "../screens/ProfileScreen";
import SetupProfileScreen      from "../screens/SetupProfileScreen";

const Stack = createStackNavigator();
const Tab   = createBottomTabNavigator();

// ── How often to poll for badge counts (ms) ──────────────────
const BADGE_POLL_MS = 8000;

// ── Badge dot shown on top-right of tab icon ─────────────────
function BadgeDot({ count }) {
  if (!count || count < 1) return null;
  const label = count > 99 ? "99+" : String(count);
  const isWide = count > 9;
  return (
    <View style={{
      position:        "absolute",
      top:             -4,
      right:           isWide ? -10 : -6,
      minWidth:        16,
      height:          16,
      borderRadius:    8,
      backgroundColor: "#ef4444",
      alignItems:      "center",
      justifyContent:  "center",
      paddingHorizontal: isWide ? 4 : 0,
      borderWidth:     1.5,
      borderColor:     "#fff",
      zIndex:          10,
    }}>
      <Text style={{ color: "#fff", fontSize: 9, fontWeight: "800", lineHeight: 12 }}>
        {label}
      </Text>
    </View>
  );
}

// ── Tab Icon with optional badge ──────────────────────────────
function TabIcon({ emoji, focused, badgeCount }) {
  return (
    <View style={{ position: "relative", alignItems: "center", justifyContent: "center" }}>
      <Text style={{ fontSize: 22, opacity: focused ? 1 : 0.45 }}>{emoji}</Text>
      <BadgeDot count={badgeCount}/>
    </View>
  );
}

// ── Bottom Tabs ───────────────────────────────────────────────
function MainTabs({ navigation }) {
  const insets = useSafeAreaInsets();

  // ── Badge state ───────────────────────────────────────────
  // Each badge count is fetched from the API and stored here.
  // Add more keys if you add more tabs.
  const [badges, setBadges] = useState({
    messages:  0,  // unread messages
    pending:   0,  // pending counseling requests (shown on Request tab)
    history:   0,  // new status changes the user hasn't seen yet
    records:   0,  // new completed records
  });

  const pollRef = useRef(null);

  // ── Fetch badge counts from backend ──────────────────────
  const fetchBadges = async () => {
    try {
      // Run all badge fetches in parallel so it's fast
      const [msgRes, reqRes] = await Promise.allSettled([
        api.get("/user/messages"),
        api.get("/user/counseling-requests"),
      ]);

      let unreadMessages = 0;
      if (msgRes.status === "fulfilled") {
        const msgs = msgRes.value.data?.messages || msgRes.value.data || [];
        unreadMessages = msgs.filter(m => !m.is_read && m.sender_type !== "user").length;
      }

      let pendingRequests  = 0;
      let newApprovals     = 0;
      if (reqRes.status === "fulfilled") {
        const reqs = reqRes.value.data?.requests || reqRes.value.data || [];
        pendingRequests = reqs.filter(r => r.status?.toLowerCase() === "pending").length;
        // "History" badge: approved or rejected (recently changed) requests
        // We show a badge if there are any approved/rejected within the last 24h
        const oneDayAgo = Date.now() - 86400000;
        newApprovals = reqs.filter(r => {
          const updated = new Date(r.updated_at || r.created_at).getTime();
          const status  = r.status?.toLowerCase();
          return (status === "approved" || status === "rejected") && updated > oneDayAgo;
        }).length;
      }

      setBadges({
        messages: unreadMessages,
        pending:  pendingRequests,
        history:  newApprovals,
        records:  0, // extend later if the API returns new-record indicators
      });
    } catch {
      // Silently fail — badges are non-critical
    }
  };

  useEffect(() => {
    fetchBadges();
    pollRef.current = setInterval(fetchBadges, BADGE_POLL_MS);
    return () => clearInterval(pollRef.current);
  }, []);

  // ── Total badge for the app icon (optional) ───────────────
  // Uncomment if you want to drive the app icon badge:
  // useEffect(() => {
  //   const total = Object.values(badges).reduce((a, b) => a + b, 0);
  //   Notifications.setBadgeCountAsync(total);
  // }, [badges]);

  return (
    <Tab.Navigator screenOptions={{
      tabBarActiveTintColor:   "#1e3a5f",
      tabBarInactiveTintColor: "#94a3b8",
      tabBarStyle: {
        paddingBottom:   Math.max(insets.bottom, 8),
        paddingTop:      8,
        height:          56 + Math.max(insets.bottom, 8),
        borderTopColor:  "#e2e8f0",
        borderTopWidth:  1,
        elevation:       12,
        shadowColor:     "#000",
        shadowOpacity:   0.08,
        shadowRadius:    8,
        backgroundColor: "#fff",
      },
      tabBarLabelStyle: { fontSize: 10, fontWeight: "600", marginBottom: 2 },
      headerShown: false,
    }}>

      {/* ── Home — no badge needed ── */}
      <Tab.Screen
        name="Dashboard"
        component={DashboardScreen}
        options={{
          tabBarLabel: "Home",
          tabBarIcon: ({ focused }) => (
            <TabIcon emoji="🏠" focused={focused} badgeCount={0}/>
          ),
        }}
      />

      {/* ── Request — badge = number of pending requests ── */}
      <Tab.Screen
        name="CounselingRequest"
        component={CounselingRequestScreen}
        options={{
          tabBarLabel: "Request",
          tabBarIcon: ({ focused }) => (
            <TabIcon emoji="📋" focused={focused} badgeCount={badges.pending}/>
          ),
        }}
      />

      {/* ── History — badge = recently approved/rejected (last 24h) ── */}
      <Tab.Screen
        name="History"
        component={CounselingHistoryScreen}
        options={{
          tabBarLabel: "History",
          tabBarIcon: ({ focused }) => (
            <TabIcon emoji="🕐" focused={focused} badgeCount={badges.history}/>
          ),
        }}
      />

      {/* ── Messages — badge = unread message count ── */}
      <Tab.Screen
        name="Messages"
        component={MessagesScreen}
        options={{
          tabBarLabel: "Messages",
          tabBarIcon: ({ focused }) => (
            <TabIcon emoji="💬" focused={focused} badgeCount={badges.messages}/>
          ),
        }}
      />

      {/* ── Records — badge = new records (extend API if needed) ── */}
      <Tab.Screen
        name="Records"
        component={CounselingRecordsScreen}
        options={{
          tabBarLabel: "Records",
          tabBarIcon: ({ focused }) => (
            <TabIcon emoji="📁" focused={focused} badgeCount={badges.records}/>
          ),
        }}
      />

      {/* ── Profile — no badge ── */}
      <Tab.Screen
        name="Profile"
        component={ProfileScreen}
        options={{
          tabBarLabel: "Profile",
          tabBarIcon: ({ focused }) => (
            <TabIcon emoji="👤" focused={focused} badgeCount={0}/>
          ),
        }}
      />
    </Tab.Navigator>
  );
}

// ── Main app (tabs only) ──────────────────────────────────────
function MainStack() {
  return <MainTabs/>;
}

// ── Root Navigator ────────────────────────────────────────────
export default function AppNavigator() {
  const [isLoggedIn, setIsLoggedIn] = useState(null);

  useEffect(() => {
    const checkToken = async () => {
      try {
        const token = await getToken();
        setIsLoggedIn(!!token && token !== "null" && token !== "undefined");
      } catch {
        setIsLoggedIn(false);
      }
    };
    checkToken();
  }, []);

  if (isLoggedIn === null) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#0f172a" }}>
        <Text style={{ fontSize: 48, marginBottom: 16 }}>🧠</Text>
        <ActivityIndicator color="#2563eb" size="large"/>
      </View>
    );
  }

  return (
    <NavigationContainer>
      <Stack.Navigator
        screenOptions={{ headerShown: false }}
        initialRouteName={isLoggedIn ? "Main" : "Login"}
      >
        <Stack.Screen name="Login"          component={LoginScreen}/>
        <Stack.Screen name="Register"       component={RegisterScreen}/>
        <Stack.Screen name="ForgotPassword" component={ForgotPasswordScreen}/>
        <Stack.Screen name="SetupProfile"   component={SetupProfileScreen}/>
        <Stack.Screen name="Main"           component={MainStack}/>
      </Stack.Navigator>
    </NavigationContainer>
  );
}